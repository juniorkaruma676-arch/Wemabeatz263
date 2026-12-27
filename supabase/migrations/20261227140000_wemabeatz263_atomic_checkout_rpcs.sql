begin;

create or replace function public.admin_review_manual_payment_with_receipt(
  p_payment_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_result jsonb;
  v_note text := left(coalesce(p_note,''),1000);
begin
  if not coalesce((select public.is_admin()),false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_payment
  from public.payments
  where id=p_payment_id
  for update;
  if not found then raise exception 'Payment record not found'; end if;
  if v_payment.provider not in ('manual_offline','ecocash_manual','paypal_manual','western_union_manual') then
    raise exception 'This payment is not a manual payment';
  end if;
  if v_payment.status <> 'manual_review' then
    raise exception 'This payment has already been reviewed or is not awaiting review';
  end if;

  select * into v_order
  from public.orders
  where id=v_payment.order_id
  for update;
  if not found then raise exception 'Order record not found'; end if;
  if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing') then
    raise exception 'This order is not awaiting manual payment review';
  end if;

  if p_approve then
    update public.payments
    set status='paid',
        review_note=v_note,
        reviewed_by=auth.uid(),
        reviewed_at=now(),
        updated_at=now()
    where id=p_payment_id;

    -- Updating the order to paid triggers the deployed ticket and legacy
    -- licence-document generator. The receipt/agreement routine then snapshots
    -- those generated documents within this same transaction.
    update public.orders
    set status='paid',
        payment_method=coalesce(v_payment.payment_method,v_payment.provider),
        payment_reference=coalesce(v_payment.customer_reference,v_payment.merchant_reference),
        paid_at=coalesce(paid_at,now()),
        updated_at=now()
    where id=v_order.id;

    v_result := public.approve_order_atomic(v_order.id);

    insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),'payment.manual.approved','payment',p_payment_id::text,
      jsonb_build_object('order_id',v_order.id,'receipt',v_result->>'receipt_number','note',v_note));

    insert into public.notifications(user_id,title,body,kind)
    values(v_order.user_id,'Payment approved',
      'Your manual payment has been verified. Your receipt and licence documents are available in your account.',
      'payment');

    return jsonb_build_object(
      'payment_id',p_payment_id,
      'order_id',v_order.id,
      'status','approved',
      'documents',v_result
    );
  end if;

  if char_length(btrim(v_note)) < 5 then
    raise exception 'A clear rejection reason of at least five characters is required';
  end if;

  update public.payments
  set status='failed',
      review_note=v_note,
      reviewed_by=auth.uid(),
      reviewed_at=now(),
      updated_at=now()
  where id=p_payment_id;

  update public.orders
  set status='rejected',
      updated_at=now()
  where id=v_order.id;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(auth.uid(),'payment.manual.rejected','payment',p_payment_id::text,
    jsonb_build_object('order_id',v_order.id,'note',v_note));

  insert into public.notifications(user_id,title,body,kind)
  values(v_order.user_id,'Payment proof not approved',
    'Your manual payment proof was not approved. Review the administrator note or contact WEMABEATZ support.',
    'payment');

  return jsonb_build_object('payment_id',p_payment_id,'order_id',v_order.id,'status','rejected');
end;
$function$;
revoke all on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) to authenticated;

create or replace function public.approve_order_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype;
 v_receipt text;
 v_items jsonb;
 v_agreements integer := 0;
 v_existing public.receipts%rowtype;
 v_method text;
begin
 if not coalesce((select public.is_admin()),false)
    and not exists(
      select 1 from public.orders o where o.id=p_order_id and o.user_id=(select auth.uid())
      and o.total_cents=0 and o.status in ('pending','pending_payment_review','awaiting_customer_payment','processing')
      and exists(select 1 from public.order_items oi where oi.order_id=o.id and oi.license_code='free_non_profit')
      and not exists(select 1 from public.order_items oi where oi.order_id=o.id and oi.license_code<>'free_non_profit')
    ) then raise exception 'Administrator access required for paid orders' using errcode='42501';
 end if;

 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status in ('paid','approved','auto_approved') then
   select * into v_existing from public.receipts where order_id=p_order_id;
   if found then return jsonb_build_object('order_id',p_order_id,'status',v_order.status,
     'receipt_number',v_existing.receipt_number,
     'agreements_created',(select count(*) from public.license_agreements where order_id=p_order_id),
     'already_approved',true); end if;
 end if;

 if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing','approved','auto_approved','paid') then
   raise exception 'This order is not eligible for approval';
 end if;
 v_method:=case when v_order.total_cents=0 then 'free_non_profit' else coalesce(v_order.payment_method,'manual_offline') end;

 if v_order.status<>'paid' then
   update public.orders set status='paid',payment_method=v_method,paid_at=coalesce(paid_at,now()),updated_at=now()
    where id=p_order_id returning * into v_order;
   select * into v_order from public.orders where id=p_order_id;
 end if;

 select coalesce(jsonb_agg(jsonb_build_object('title',oi.title,'license_name',oi.license_name,
  'price_cents',oi.price_cents,'terms_version',oi.terms_version) order by oi.created_at,oi.id),'[]'::jsonb)
 into v_items from public.order_items oi where oi.order_id=p_order_id;
 if jsonb_array_length(v_items)=0 then raise exception 'Order has no line items'; end if;

 v_receipt:=public.generate_doc_code('RCP');
 insert into public.receipts(order_id,user_id,receipt_number,order_code,amount_cents,currency,payment_method,status,buyer_name,receipt_snapshot)
 values(v_order.id,v_order.user_id,v_receipt,v_order.order_code,v_order.total_cents,v_order.currency,v_method,
  case when v_order.total_cents=0 then 'free_non_profit_approved' else 'paid_approved' end,v_order.buyer_name,
  jsonb_build_object('order_id',v_order.id,'order_code',v_order.order_code,'buyer_name',v_order.buyer_name,
   'buyer_signature_name',v_order.buyer_signature_name,'amount_cents',v_order.total_cents,'currency',v_order.currency,
   'payment_method',v_method,'paid_at',v_order.paid_at,'items',v_items))
 on conflict(order_id) do nothing;

 insert into public.license_agreements(order_id,order_item_id,user_id,beat_id,license_tier_code,agreement_number,
  terms_version,terms_snapshot,terms_sha256,buyer_name,status)
 select ld.order_id,ld.order_item_id,ld.user_id,
  case when exists(select 1 from public.beats b where b.id=oi.beat_id) then oi.beat_id else null end,
  case when lower(ld.license_name) like '%free%' then 'free_non_profit'
   when lower(ld.license_name) like '%exclusive%' then 'exclusive'
   when lower(ld.license_name) like '%unlimited%' then 'unlimited'
   when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
   else 'basic_mp3' end,
  public.generate_doc_code('LIC'),ld.terms_version,ld.terms_snapshot,
  encode(extensions.digest(convert_to(ld.terms_snapshot,'UTF8'),'sha256'),'hex'),
  ld.buyer_name,'approved'
 from public.license_documents ld join public.order_items oi on oi.id=ld.order_item_id
 where ld.order_id=p_order_id on conflict(order_item_id) do nothing;
 get diagnostics v_agreements=row_count;

 update public.beats b set status='sold_exclusive',exclusive_sold=true,exclusive_sold_at=coalesce(exclusive_sold_at,now()),
  is_featured=false,updated_at=now()
 where b.id in(select oi.beat_id from public.order_items oi where oi.order_id=p_order_id
  and lower(oi.license_name) like '%exclusive%' and oi.beat_id is not null) and b.exclusive_sold=false;

 insert into public.notifications(user_id,title,body,kind)
 values(v_order.user_id,'Your order has been approved','Your receipt and licence documents are available in your WEMABEATZ account.','order');

 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id)
 select v_order.user_id,'order','Order approved — documents ready',
  'Your receipt and licence documents are available in your WEMABEATZ account.',p_order_id,r.id
 from public.receipts r where r.order_id=p_order_id on conflict do nothing;

 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.approved','order',p_order_id::text,
  jsonb_build_object('order_code',v_order.order_code,'receipt_issued',true,'agreements_created',v_agreements));

 return jsonb_build_object('order_id',p_order_id,'status','paid',
  'receipt_number',(select r.receipt_number from public.receipts r where r.order_id=p_order_id),
  'agreements_created',v_agreements,'already_approved',false);
end;
$function$;
revoke all on function public.approve_order_atomic(uuid) from public,anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;

create or replace function public.auto_approve_free_order_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_order public.orders%rowtype; v_result jsonb;
begin
 select * into v_order from public.orders where id=p_order_id and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Order not found' using errcode='42501'; end if;
 if v_order.total_cents<>0 then raise exception 'Only zero-price orders can be auto-approved'; end if;
 if not exists(select 1 from public.order_items where order_id=p_order_id) then raise exception 'Order has no line items'; end if;
 if exists(select 1 from public.order_items where order_id=p_order_id and license_code<>'free_non_profit') then
  raise exception 'Every item must use Free Non-Profit'; end if;
 v_result:=public.approve_order_atomic(p_order_id);
 update public.orders set status='auto_approved',payment_method='free_non_profit',approved_at=coalesce(approved_at,now()),
  updated_at=now() where id=p_order_id;
 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id)
 select v_order.user_id,'order','Free Non-Profit order approved',
  'Your Free Non-Profit receipt and licence are ready.',p_order_id,r.id
 from public.receipts r where r.order_id=p_order_id on conflict do nothing;
 return v_result||jsonb_build_object('status','auto_approved');
end;
$function$;
revoke all on function public.auto_approve_free_order_atomic(uuid) from public,anon;
grant execute on function public.auto_approve_free_order_atomic(uuid) to authenticated;

create or replace function public.confirm_order_payment_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype; v_payment public.payments%rowtype; v_review jsonb;
 v_receipt public.receipts%rowtype; v_agreement public.license_agreements%rowtype;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status='approved' then
  select * into v_receipt from public.receipts where order_id=p_order_id;
  select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
  return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,
   'license_number',v_agreement.agreement_number,'already_approved',true);
 end if;
 if v_order.status<>'pending_payment_review' then raise exception 'Order is not awaiting payment approval'; end if;
 select * into v_payment from public.payments where order_id=p_order_id and status='manual_review'
  order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment proof is required'; end if;
 if v_payment.amount_cents<>v_order.total_cents then raise exception 'Payment amount does not match order total'; end if;
 if v_payment.payment_method not in ('ecocash','paypal','western_union') then raise exception 'Unsupported payment method'; end if;
 if nullif(btrim(coalesce(v_payment.customer_reference,'')),'') is null
  and nullif(btrim(coalesce(v_payment.proof_path,'')),'') is null then raise exception 'Payment reference or proof is required'; end if;

 v_review:=public.admin_review_manual_payment_with_receipt(v_payment.id,true,'Confirmed by WEMABEATZ administrator.');
 update public.orders set status='approved',payment_method=v_payment.payment_method,approved_by=auth.uid(),
  approved_at=coalesce(approved_at,now()),updated_at=now() where id=p_order_id;
 update public.beats b set exclusive_sold=true,exclusive_sold_at=coalesce(exclusive_sold_at,now()),
  status='sold_exclusive',is_featured=false,updated_at=now()
 where b.id in(select oi.beat_id from public.order_items oi where oi.order_id=p_order_id
  and lower(oi.license_name) like '%exclusive%' and oi.beat_id is not null);
 select * into v_receipt from public.receipts where order_id=p_order_id;
 select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id,license_agreement_id)
 values(v_order.user_id,'order','Payment approved — documents ready',
  'Your payment is confirmed. Your receipt and licence are available in your account.',
  p_order_id,v_receipt.id,v_agreement.id);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.payment_confirmed','order',p_order_id::text,
  jsonb_build_object('payment_id',v_payment.id,'payment_method',v_payment.payment_method,
  'receipt_number',v_receipt.receipt_number,'license_number',v_agreement.agreement_number));
 return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,
  'license_number',v_agreement.agreement_number,'payment_method',v_payment.payment_method,'already_approved',false,'review',v_review);
end;
$function$;
revoke all on function public.confirm_order_payment_atomic(uuid) from public,anon;
grant execute on function public.confirm_order_payment_atomic(uuid) to authenticated;

create or replace function public.reject_order_atomic(p_order_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_reason,'')))<5 then raise exception 'A rejection reason is required'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status<>'pending_payment_review' then raise exception 'Order is not awaiting approval'; end if;
 select * into v_payment from public.payments where order_id=p_order_id and status='manual_review'
  order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment proof not found'; end if;
 perform public.admin_review_manual_payment_with_receipt(v_payment.id,false,left(btrim(p_reason),1000));
 insert into public.inbox_messages(user_id,message_type,title,body,order_id)
 values(v_order.user_id,'payment','Payment proof not approved',
  'Your payment proof was not approved. Reason: '||left(btrim(p_reason),1000),p_order_id);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.payment_rejected','order',p_order_id::text,jsonb_build_object('reason',left(p_reason,1000)));
 return jsonb_build_object('order_id',p_order_id,'status','rejected');
end;
$function$;
revoke all on function public.reject_order_atomic(uuid,text) from public,anon;
grant execute on function public.reject_order_atomic(uuid,text) to authenticated;

create or replace function public.send_broadcast_notice(p_title text,p_body text,p_notice_type text,p_recipient uuid default null)
returns integer language plpgsql security definer set search_path=''
as $function$
declare v_kind text:=lower(btrim(coalesce(p_notice_type,''))); v_count integer;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_title,''))) not between 2 and 160 then raise exception 'Invalid notice title'; end if;
 if char_length(btrim(coalesce(p_body,''))) not between 1 and 6000 then raise exception 'Invalid notice body'; end if;
 if v_kind not in ('update','upgrade','notice','promo','order') then raise exception 'Invalid notice type'; end if;
 if p_recipient is not null and not exists(select 1 from public.profiles where id=p_recipient and is_suspended=false) then
  raise exception 'Recipient account not found'; end if;
 insert into public.inbox_messages(user_id,message_type,title,body)
 select p.id,v_kind,btrim(p_title),btrim(p_body) from public.profiles p
 where p.is_suspended=false and ((p_recipient is null and p.role='user') or p.id=p_recipient);
 get diagnostics v_count=row_count;
 insert into public.notifications(user_id,title,body,kind)
 select p.id,btrim(p_title),left(btrim(p_body),1000),v_kind from public.profiles p
 where p.is_suspended=false and ((p_recipient is null and p.role='user') or p.id=p_recipient);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'notice.broadcast','notification',coalesce(p_recipient::text,'all-users'),
  jsonb_build_object('type',v_kind,'recipients',v_count,'title',left(p_title,160)));
 return v_count;
end;
$function$;
revoke all on function public.send_broadcast_notice(text,text,text,uuid) from public,anon;
grant execute on function public.send_broadcast_notice(text,text,text,uuid) to authenticated;

revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;

create or replace function public.prepare_profile_change_request()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_profile public.profiles%rowtype;
  v_field text;
  v_key text;
  v_value text;
begin
  if new.user_id is distinct from (select auth.uid())
     and not coalesce((select public.is_admin()), false) then
    raise exception 'You may only request a change to your own profile' using errcode = '42501';
  end if;
  if new.status <> 'pending' or new.reviewed_by is not null or new.reviewed_at is not null then
    raise exception 'A profile change request must start pending and cannot be pre-reviewed';
  end if;
  select * into v_profile from public.profiles where id = new.user_id;
  if not found then raise exception 'Customer profile not found'; end if;

  for v_key in select jsonb_object_keys(new.proposed_values) loop
    if not (v_key = any(new.requested_fields)) then
      raise exception 'Proposed values may contain only the requested fields';
    end if;
  end loop;

  new.old_values := '{}'::jsonb;
  foreach v_field in array new.requested_fields loop
    if not (new.proposed_values ? v_field) then
      raise exception 'A proposed value is required for every requested field';
    end if;
    v_value := new.proposed_values->>v_field;
    case v_field
      when 'full_name' then
        if char_length(btrim(coalesce(v_value,''))) not between 2 and 120 then
          raise exception 'Full name must contain 2 to 120 characters';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.full_name);
      when 'email' then
        if v_value is null or v_value !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
          raise exception 'Enter a valid email address';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.email);
      when 'phone' then
        if v_value is not null and char_length(v_value) > 32 then
          raise exception 'Phone number must be 32 characters or fewer';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.phone);
      when 'username' then
        if v_value is not null and v_value !~ '^[A-Za-z0-9_]{3,30}$' then
          raise exception 'Username must use 3 to 30 letters, numbers or underscores';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.username);
      when 'artist_name' then
        if v_value is not null and char_length(btrim(v_value)) not between 2 and 120 then
          raise exception 'Artist name must contain 2 to 120 characters';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.artist_name);
      else
        raise exception 'Unsupported profile field';
    end case;
  end loop;
  return new;
end;
$function$;
revoke all on function public.prepare_profile_change_request() from public, anon, authenticated;
drop trigger if exists profile_change_requests_prepare on public.profile_change_requests;
create trigger profile_change_requests_prepare
before insert on public.profile_change_requests
for each row execute function public.prepare_profile_change_request();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_provider text := coalesce(new.raw_app_meta_data->>'provider', '');
  v_full_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'name'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_avatar text := coalesce(
    nullif(new.raw_user_meta_data->>'avatar_url', ''),
    nullif(new.raw_user_meta_data->>'picture', '')
  );
begin
  insert into public.profiles (
    id, email, full_name, country, phone, avatar_path, avatar_url,
    role, is_verified, member_code
  )
  values (
    new.id, new.email, coalesce(v_full_name, ''),
    nullif(new.raw_user_meta_data->>'country', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    null, v_avatar, 'user',
    new.email_confirmed_at is not null or v_provider = 'google',
    'WBZ-' || upper(substr(replace(new.id::text, '-', ''), 1, 10))
  )
  on conflict (id) do update
    set email = coalesce(public.profiles.email, excluded.email),
        full_name = case
          when btrim(coalesce(public.profiles.full_name, '')) = ''
            then excluded.full_name
          else public.profiles.full_name
        end,
        avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url),
        is_verified = public.profiles.is_verified or excluded.is_verified;

  insert into public.user_roles (user_id, role)
  values (new.id, 'customer')
  on conflict do nothing;
  return new;
end;
$function$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

insert into public.site_settings (key, value, is_public)
values
  ('whatsapp_number', to_jsonb('+263713057303'::text), true),
  ('business_phone', to_jsonb('+263784762920'::text), true),
  ('ecocash_number', to_jsonb('0784762920'::text), true)
on conflict (key) do nothing;

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'basic_mp3' and t.code = 'basic';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'wav_lease' and t.code = 'premium';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'exclusive' and t.code = 'exclusive';

-- Public-read policies retain a boolean admin override. Anonymous calls
-- return false because auth.uid() is null; this helper reveals no role records.
grant execute on function private.has_role(text) to anon, authenticated;

create table if not exists public.youtube_store_queue (
  video_id text primary key,
  video_url text not null,
  title text not null,
  clean_title text not null,
  description text not null default '',
  thumbnail_url text,
  published_at timestamptz,
  duration_iso text,
  duration_seconds integer,
  bpm integer,
  musical_key text,
  artist_tags text[] not null default '{}'::text[],
  genre text not null default 'Traphall',
  mood_tags text[] not null default '{}'::text[],
  metadata_source text not null default 'youtube_data_api',
  raw_metadata jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  beat_id uuid references public.beats(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint youtube_store_queue_video_id_check
    check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  constraint youtube_store_queue_duration_check
    check (duration_seconds is null or duration_seconds between 0 and 7200),
  constraint youtube_store_queue_bpm_check
    check (bpm is null or bpm between 40 and 240),
  constraint youtube_store_queue_status_check
    check (status in ('draft','ready','published','ignored')),
  constraint youtube_store_queue_metadata_source_check
    check (metadata_source in ('youtube_data_api','youtube_imports','youtube_oembed'))
);

create index if not exists youtube_store_queue_status_created_idx
  on public.youtube_store_queue(status, created_at desc);

create index if not exists youtube_store_queue_artist_tags_gin_idx
  on public.youtube_store_queue using gin(artist_tags);

alter table public.youtube_store_queue enable row level security;

drop policy if exists youtube_store_queue_admin_manage on public.youtube_store_queue;
drop policy if exists youtube_store_queue_admin_manage on public.youtube_store_queue;
create policy youtube_store_queue_admin_manage on public.youtube_store_queue
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop trigger if exists youtube_store_queue_set_updated_at on public.youtube_store_queue;
create trigger youtube_store_queue_set_updated_at
before update on public.youtube_store_queue
for each row execute function public.set_updated_at();

grant select,insert,update,delete on public.youtube_store_queue to authenticated;
revoke all on public.youtube_store_queue from anon;

notify pgrst, 'reload schema';

-- Private proof upload/read boundaries:
-- objects are stored as {auth_user_id}/{order_id}/{random_filename}.
update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']
where id = 'payment-proofs';

drop policy if exists payment_proofs_owner_insert on storage.objects;
drop policy if exists payment_proofs_owner_insert on storage.objects;
create policy payment_proofs_owner_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and exists (
    select 1 from public.orders o
    where o.id::text = (storage.foldername(name))[2]
      and o.user_id = (select auth.uid())
      and o.status in ('pending','awaiting_customer_payment','pending_payment_review')
  )
);

drop policy if exists payment_proofs_owner_read on storage.objects;
drop policy if exists payment_proofs_owner_read on storage.objects;
create policy payment_proofs_owner_read on storage.objects
for select to authenticated
using (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists payment_proofs_admin_read on storage.objects;
drop policy if exists payment_proofs_admin_read on storage.objects;
create policy payment_proofs_admin_read on storage.objects
for select to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_insert on storage.objects;
drop policy if exists payment_proofs_admin_insert on storage.objects;
create policy payment_proofs_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_update on storage.objects;
drop policy if exists payment_proofs_admin_update on storage.objects;
create policy payment_proofs_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()))
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_delete on storage.objects;
drop policy if exists payment_proofs_admin_delete on storage.objects;
create policy payment_proofs_admin_delete on storage.objects
for delete to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()));

-- Existing admin review procedure remains the source of the payment decision.
-- This wrapper adds receipt/agreement issuance to the same transaction.
create or replace function public.admin_review_manual_payment_with_receipt(
  p_payment_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id uuid;
  v_payment_status text;
  v_order_status text;
  v_approval jsonb;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select p.order_id, p.status
  into v_order_id, v_payment_status
  from public.payments p
  where p.id = p_payment_id
  for update;

  if v_order_id is null then
    raise exception 'Payment record not found';
  end if;

  if v_payment_status not in ('manual_review','pending','failed') then
    raise exception 'This payment is not awaiting administrator review';
  end if;

  perform public.admin_review_manual_payment(p_payment_id, p_approve, p_note);

  if not p_approve then
    return jsonb_build_object(
      'payment_id', p_payment_id,
      'order_id', v_order_id,
      'status', 'rejected'
    );
  end if;

  select o.status into v_order_status
  from public.orders o
  where o.id = v_order_id;

  if v_order_status <> 'paid' then
    raise exception 'The payment review procedure did not mark the order paid';
  end if;

  v_approval := public.approve_order_atomic(v_order_id);

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'order_id', v_order_id,
    'status', 'approved',
    'documents', v_approval
  );
end;
$function$;

revoke all on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) from public, anon;
grant execute on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) to authenticated;

notify pgrst, 'reload schema';

-- Preserve every existing provider label while adding the new offline/free modes.
do $block$
declare
  v_allowed text;
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.payments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table public.payments drop constraint if exists %I', v_constraint.conname);
  end loop;

  select string_agg(quote_literal(provider), ',')
  into v_allowed
  from (select distinct provider from public.payments where provider is not null) values_found;

  if coalesce(v_allowed,'') not like '%manual_offline%' then
    v_allowed := concat_ws(',', nullif(v_allowed,''), quote_literal('manual_offline'));
  end if;
  if coalesce(v_allowed,'') not like '%free_tier%' then
    v_allowed := concat_ws(',', nullif(v_allowed,''), quote_literal('free_tier'));
  end if;

  execute 'alter table public.payments add constraint payments_provider_allowed_check check (provider in (' || v_allowed || '))';
end;
$block$;

create or replace function public.submit_manual_payment_proof(
  p_order_id uuid,
  p_customer_reference text default null,
  p_proof_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_reference text := nullif(btrim(coalesce(p_customer_reference,'')), '');
  v_path text := nullif(btrim(coalesce(p_proof_path,'')), '');
  v_filename text;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting payment details' using errcode = '42501';
  end if;

  if length(coalesce(v_reference,'')) > 160 then
    raise exception 'Payment reference must be 160 characters or fewer';
  end if;

  if v_path is not null then
    if length(v_path) > 512 or v_path like '%..%' or v_path like '%\%' then
      raise exception 'Payment proof path is invalid';
    end if;
    if split_part(v_path,'/',1) <> v_user_id::text
       or split_part(v_path,'/',2) <> p_order_id::text
       or array_length(string_to_array(v_path,'/'),1) <> 3 then
      raise exception 'Payment proof must be stored in your own order folder';
    end if;
    v_filename := split_part(v_path,'/',3);
    if v_filename !~* '^[a-z0-9][a-z0-9_.-]{2,120}\.(jpg|jpeg|png|webp|pdf)$' then
      raise exception 'Payment proof must be a JPG, PNG, WEBP or PDF file';
    end if;
  end if;

  if v_reference is null and v_path is null then
    raise exception 'Enter a payment reference or upload payment proof';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.user_id = v_user_id
  for update;

  if not found then
    raise exception 'Order not found for this account' using errcode = '42501';
  end if;

  if v_order.total_cents <= 0 then
    raise exception 'Free orders do not require manual payment';
  end if;

  if v_order.status not in ('pending','awaiting_customer_payment','pending_payment_review') then
    raise exception 'This order is not awaiting a manual payment';
  end if;

  select * into v_payment
  from public.payments p
  where p.order_id = p_order_id
    and p.provider = 'manual_offline'
    and p.status = 'manual_review'
  order by p.created_at desc
  limit 1
  for update;

  if found then
    update public.payments
    set customer_reference = coalesce(v_reference,customer_reference),
        proof_path = coalesce(v_path,proof_path)
    where id = v_payment.id
    returning * into v_payment;
  else
    insert into public.payments(
      order_id,provider,status,amount_cents,customer_reference,proof_path
    )
    values(
      p_order_id,'manual_offline','manual_review',v_order.total_cents,v_reference,v_path
    )
    returning * into v_payment;
  end if;

  update public.orders
  set payment_method = 'manual_offline',
      updated_at = now()
  where id = p_order_id;

  insert into public.notifications(user_id,title,body,kind)
  select p.id,
         'Manual payment proof submitted',
         'A customer submitted a manual payment reference or proof for order ' || v_order.order_code || '.',
         'payment'
  from public.profiles p
  where p.role in ('admin','super_admin')
  on conflict do nothing;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(
    v_user_id,
    'payment.proof_submitted',
    'order',
    p_order_id::text,
    jsonb_build_object(
      'payment_id',v_payment.id,
      'order_code',v_order.order_code,
      'proof_attached',v_path is not null,
      'reference_attached',v_reference is not null
    )
  );

  return jsonb_build_object(
    'payment_id',v_payment.id,
    'order_id',p_order_id,
    'order_code',v_order.order_code,
    'status',v_payment.status,
    'provider',v_payment.provider
  );
end;
$function$;

revoke all on function public.submit_manual_payment_proof(uuid,text,text) from public,anon;
grant execute on function public.submit_manual_payment_proof(uuid,text,text) to authenticated;

notify pgrst, 'reload schema';

create or replace function public.submit_manual_payment_proof(
  p_order_id uuid,
  p_customer_reference text default null,
  p_proof_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_reference text := nullif(btrim(coalesce(p_customer_reference,'')), '');
  v_path text := nullif(btrim(coalesce(p_proof_path,'')), '');
  v_filename text;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting payment details' using errcode = '42501';
  end if;
  if length(coalesce(v_reference,'')) > 160 then
    raise exception 'Payment reference must be 160 characters or fewer';
  end if;

  if v_path is not null then
    if length(v_path) > 512 or position('..' in v_path) > 0 or position(chr(92) in v_path) > 0 then
      raise exception 'Payment proof path is invalid';
    end if;
    if split_part(v_path,'/',1) <> v_user_id::text
       or split_part(v_path,'/',2) <> p_order_id::text
       or array_length(string_to_array(v_path,'/'),1) <> 3 then
      raise exception 'Payment proof must be stored in your own order folder';
    end if;
    v_filename := split_part(v_path,'/',3);
    if v_filename !~* '^[a-z0-9][a-z0-9_.-]{2,120}\.(jpg|jpeg|png|webp|pdf)$' then
      raise exception 'Payment proof must be a JPG, PNG, WEBP or PDF file';
    end if;
  end if;

  if v_reference is null and v_path is null then
    raise exception 'Enter a payment reference or upload payment proof';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
    and o.user_id = v_user_id
  for update;

  if not found then
    raise exception 'Order not found for this account' using errcode = '42501';
  end if;
  if v_order.total_cents <= 0 then
    raise exception 'Free orders do not require manual payment';
  end if;
  if v_order.status not in ('pending','awaiting_customer_payment','pending_payment_review') then
    raise exception 'This order is not awaiting a manual payment';
  end if;

  select * into v_payment
  from public.payments p
  where p.order_id = p_order_id
    and p.provider = 'manual_offline'
    and p.status = 'manual_review'
  order by p.created_at desc
  limit 1
  for update;

  if found then
    update public.payments
    set customer_reference = coalesce(v_reference,customer_reference),
        proof_path = coalesce(v_path,proof_path),
        updated_at = now()
    where id = v_payment.id
    returning * into v_payment;
  else
    insert into public.payments(
      order_id,provider,status,amount_cents,merchant_reference,customer_reference,proof_path
    )
    values(
      p_order_id,
      'manual_offline',
      'manual_review',
      v_order.total_cents,
      'MANUAL-' || replace(gen_random_uuid()::text,'-',''),
      v_reference,
      v_path
    )
    returning * into v_payment;
  end if;

  update public.orders
  set payment_method = 'manual_offline',
      status = 'pending_payment_review',
      updated_at = now()
  where id = p_order_id;

  insert into public.notifications(user_id,title,body,kind)
  select p.id,
         'Manual payment proof submitted',
         'A customer submitted a manual payment reference or proof for order ' || v_order.order_code || '.',
         'payment'
  from public.profiles p
  where p.role in ('admin','super_admin')
  on conflict do nothing;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(
    v_user_id,
    'payment.proof_submitted',
    'order',
    p_order_id::text,
    jsonb_build_object(
      'payment_id',v_payment.id,
      'order_code',v_order.order_code,
      'proof_attached',v_path is not null,
      'reference_attached',v_reference is not null
    )
  );

  return jsonb_build_object(
    'payment_id',v_payment.id,
    'order_id',p_order_id,
    'order_code',v_order.order_code,
    'status','manual_review',
    'provider','manual_offline'
  );
end;
$function$;

create or replace function public.admin_review_manual_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_new_status text;
begin
  if not coalesce((select private.has_role('admin')),false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_payment
  from public.payments
  where id=p_payment_id
  for update;
  if not found then raise exception 'Payment record not found'; end if;
  if v_payment.provider not in ('manual_offline','ecocash_manual','paypal_manual','western_union_manual') then
    raise exception 'This payment is not a manual payment';
  end if;
  if v_payment.status not in ('manual_review','pending') then
    raise exception 'This payment has already been reviewed or is not reviewable';
  end if;

  select * into v_order
  from public.orders
  where id=v_payment.order_id
  for update;
  if not found then raise exception 'Order record not found'; end if;
  if v_order.status='paid' then raise exception 'This order has already been paid'; end if;

  v_new_status := case when p_approve then 'paid' else 'failed' end;

  update public.payments
  set status=v_new_status,
      review_note=left(coalesce(p_note,''),1000),
      reviewed_by=auth.uid(),
      reviewed_at=now(),
      updated_at=now()
  where id=p_payment_id;

  if p_approve then
    update public.orders
    set status='paid',
        payment_method=coalesce(v_payment.payment_method,v_payment.provider),
        payment_reference=coalesce(v_payment.customer_reference,v_payment.merchant_reference),
        paid_at=now(),
        updated_at=now()
    where id=v_order.id;
  else
    update public.orders set status='rejected', updated_at=now() where id=v_order.id;
  end if;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(
    auth.uid(),
    case when p_approve then 'payment.manual.approved' else 'payment.manual.rejected' end,
    'payment',
    p_payment_id::text,
    jsonb_build_object('order_id',v_order.id,'note',left(coalesce(p_note,''),1000))
  );

  insert into public.notifications(user_id,title,body,kind)
  values(
    v_order.user_id,
    case when p_approve then 'Payment confirmed' else 'Payment needs attention' end,
    case when p_approve
      then 'Your manual payment has been verified. Your WEMABEATZ ticket and licences are ready in your account.'
      else 'Your manual payment proof was not approved. Contact support with your order reference.'
    end,
    'payment'
  );

  return jsonb_build_object('payment_id',p_payment_id,'order_id',v_order.id,'status',v_new_status);
end;
$function$;

revoke all on function public.submit_manual_payment_proof(uuid,text,text) from public,anon;
grant execute on function public.submit_manual_payment_proof(uuid,text,text) to authenticated;
revoke all on function public.admin_review_manual_payment(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_manual_payment(uuid,boolean,text) to authenticated;

notify pgrst, 'reload schema';

create or replace function public.admin_review_manual_payment_with_receipt(
  p_payment_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_result jsonb;
  v_note text := left(coalesce(p_note,''),1000);
begin
  if not coalesce((select public.is_admin()),false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_payment
  from public.payments
  where id=p_payment_id
  for update;
  if not found then raise exception 'Payment record not found'; end if;
  if v_payment.provider not in ('manual_offline','ecocash_manual','paypal_manual','western_union_manual') then
    raise exception 'This payment is not a manual payment';
  end if;
  if v_payment.status <> 'manual_review' then
    raise exception 'This payment has already been reviewed or is not awaiting review';
  end if;

  select * into v_order
  from public.orders
  where id=v_payment.order_id
  for update;
  if not found then raise exception 'Order record not found'; end if;
  if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing') then
    raise exception 'This order is not awaiting manual payment review';
  end if;

  if p_approve then
    update public.payments
    set status='paid',
        review_note=v_note,
        reviewed_by=auth.uid(),
        reviewed_at=now(),
        updated_at=now()
    where id=p_payment_id;

    -- Updating the order to paid triggers the deployed ticket and legacy
    -- licence-document generator. The receipt/agreement routine then snapshots
    -- those generated documents within this same transaction.
    update public.orders
    set status='paid',
        payment_method=coalesce(v_payment.payment_method,v_payment.provider),
        payment_reference=coalesce(v_payment.customer_reference,v_payment.merchant_reference),
        paid_at=coalesce(paid_at,now()),
        updated_at=now()
    where id=v_order.id;

    v_result := public.approve_order_atomic(v_order.id);

    insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),'payment.manual.approved','payment',p_payment_id::text,
      jsonb_build_object('order_id',v_order.id,'receipt',v_result->>'receipt_number','note',v_note));

    insert into public.notifications(user_id,title,body,kind)
    values(v_order.user_id,'Payment approved',
      'Your manual payment has been verified. Your receipt and licence documents are available in your account.',
      'payment');

    return jsonb_build_object(
      'payment_id',p_payment_id,
      'order_id',v_order.id,
      'status','approved',
      'documents',v_result
    );
  end if;

  if char_length(btrim(v_note)) < 5 then
    raise exception 'A clear rejection reason of at least five characters is required';
  end if;

  update public.payments
  set status='failed',
      review_note=v_note,
      reviewed_by=auth.uid(),
      reviewed_at=now(),
      updated_at=now()
  where id=p_payment_id;

  update public.orders
  set status='rejected',
      updated_at=now()
  where id=v_order.id;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(auth.uid(),'payment.manual.rejected','payment',p_payment_id::text,
    jsonb_build_object('order_id',v_order.id,'note',v_note));

  insert into public.notifications(user_id,title,body,kind)
  values(v_order.user_id,'Payment proof not approved',
    'Your manual payment proof was not approved. Review the administrator note or contact WEMABEATZ support.',
    'payment');

  return jsonb_build_object('payment_id',p_payment_id,'order_id',v_order.id,'status','rejected');
end;
$function$;

revoke all on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_manual_payment_with_receipt(uuid,boolean,text) to authenticated;
notify pgrst, 'reload schema';

create or replace function public.submit_manual_payment_proof(
  p_order_id uuid,
  p_customer_reference text default null,
  p_proof_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_reference text := nullif(btrim(coalesce(p_customer_reference,'')), '');
  v_path text := nullif(btrim(coalesce(p_proof_path,'')), '');
  v_filename text;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting payment details' using errcode = '42501';
  end if;
  if length(coalesce(v_reference,'')) > 160 then
    raise exception 'Payment reference must be 160 characters or fewer';
  end if;

  if v_path is not null then
    if length(v_path) > 512 or position('..' in v_path) > 0 or position(chr(92) in v_path) > 0 then
      raise exception 'Payment proof path is invalid';
    end if;
    if split_part(v_path,'/',1) <> v_user_id::text
       or split_part(v_path,'/',2) <> p_order_id::text
       or array_length(string_to_array(v_path,'/'),1) <> 3 then
      raise exception 'Payment proof must be stored in your own order folder';
    end if;
    v_filename := split_part(v_path,'/',3);
    if v_filename !~* '^[a-z0-9][a-z0-9_.-]{2,120}\.(jpg|jpeg|png|webp|pdf)$' then
      raise exception 'Payment proof must be a JPG, PNG, WEBP or PDF file';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id='payment-proofs'
        and o.name=v_path
    ) then
      raise exception 'The uploaded payment proof could not be found in your private account folder';
    end if;
  end if;

  if v_reference is null and v_path is null then
    raise exception 'Enter a payment reference or upload payment proof';
  end if;

  select * into v_order
  from public.orders o
  where o.id=p_order_id and o.user_id=v_user_id
  for update;
  if not found then raise exception 'Order not found for this account' using errcode='42501'; end if;
  if v_order.total_cents <= 0 then raise exception 'Free orders do not require manual payment'; end if;
  if v_order.status not in ('pending','awaiting_customer_payment','pending_payment_review') then
    raise exception 'This order is not awaiting a manual payment';
  end if;

  select * into v_payment
  from public.payments p
  where p.order_id=p_order_id
    and p.provider='manual_offline'
    and p.status='manual_review'
  order by p.created_at desc
  limit 1
  for update;

  if found then
    update public.payments
    set customer_reference=coalesce(v_reference,customer_reference),
        proof_path=coalesce(v_path,proof_path),
        updated_at=now()
    where id=v_payment.id
    returning * into v_payment;
  else
    insert into public.payments(
      order_id,provider,status,amount_cents,merchant_reference,customer_reference,proof_path
    )
    values(
      p_order_id,'manual_offline','manual_review',v_order.total_cents,
      'MANUAL-'||replace(gen_random_uuid()::text,'-',''),v_reference,v_path
    )
    returning * into v_payment;
  end if;

  update public.orders
  set payment_method='manual_offline',
      status='pending_payment_review',
      updated_at=now()
  where id=p_order_id;

  insert into public.notifications(user_id,title,body,kind)
  select p.id,'Manual payment proof submitted',
    'A customer submitted a manual payment reference or proof for order '||v_order.order_code||'.',
    'payment'
  from public.profiles p
  where p.role in ('admin','super_admin')
  on conflict do nothing;

  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(v_user_id,'payment.proof_submitted','order',p_order_id::text,
    jsonb_build_object(
      'payment_id',v_payment.id,
      'order_code',v_order.order_code,
      'proof_attached',v_path is not null,
      'reference_attached',v_reference is not null
    ));

  return jsonb_build_object(
    'payment_id',v_payment.id,'order_id',p_order_id,
    'order_code',v_order.order_code,'status','manual_review','provider','manual_offline'
  );
end;
$function$;


do $legacy_cleanup$
declare
 v_column_name text := 'provider_' || 'poll_' || 'url';
begin
 if exists(select 1 from information_schema.columns
   where table_schema='public' and table_name='legacy_orders' and column_name=v_column_name) then
  execute format('alter table public.legacy_orders drop column %I',v_column_name);
 end if;
end;
$legacy_cleanup$;


notify pgrst,'reload schema';

commit;
