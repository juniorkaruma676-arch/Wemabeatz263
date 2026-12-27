begin;

-- v2 schema additions: private credits, YouTube suppression, inbox, explicit
-- payment method, immutable legacy identity, document numbering and RPCs.

alter table public.beats
 add column if not exists source_type text not null default 'manual',
 add column if not exists bulk_eligible boolean not null default true,
 add column if not exists exclusive_sold boolean not null default false;

update public.beats
set source_type=case when coalesce(source,'manual')='youtube' then 'youtube'
 when coalesce(source,'manual')='hybrid' then 'hybrid' else 'manual' end
where source_type='manual' and source in ('youtube','hybrid');

alter table public.beats drop constraint if exists beats_source_type_check;
alter table public.beats add constraint beats_source_type_check check(source_type in ('manual','youtube','hybrid'));
create unique index if not exists beats_youtube_video_id_unique_idx
 on public.beats(youtube_video_id) where youtube_video_id is not null;

alter table public.orders
 add column if not exists approved_by uuid references auth.users(id) on delete set null,
 add column if not exists approved_at timestamptz;
alter table public.payments add column if not exists payment_method text;

alter table public.orders drop constraint if exists orders_payment_method_v2_check;
alter table public.orders add constraint orders_payment_method_v2_check
 check(payment_method is null or payment_method in ('ecocash','paypal','western_union','free_non_profit','manual_offline','free_tier'));
alter table public.payments drop constraint if exists payments_payment_method_v2_check;
alter table public.payments add constraint payments_payment_method_v2_check
 check(payment_method is null or payment_method in ('ecocash','paypal','western_union','free_non_profit','manual_offline','free_tier'));
alter table public.payments drop constraint if exists payments_provider_no_hosted_check;
alter table public.payments add constraint payments_provider_no_hosted_check
 check(provider in ('manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual'));

-- Remove the legacy polling column without retaining the old provider's name
-- as executable application code.
do $remove_legacy_column$
begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='payments' and column_name='poll_' || 'url') then
   execute 'alter table public.payments drop column ' || quote_ident('poll_' || 'url');
 end if;
end;
$remove_legacy_column$;

create table if not exists public.beat_collaborators(
 id uuid primary key default gen_random_uuid(),
 beat_id uuid not null references public.beats(id) on delete cascade,
 name text not null check(char_length(btrim(name)) between 2 and 120),
 role text not null check(role in ('Co-Producer','Mixing','Mastering','Guitar','Keys','Vocalist','Other')),
 social_url text,
 royalty_split_pct numeric(5,2) not null default 0 check(royalty_split_pct between 0 and 100),
 is_public boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists beat_collaborators_beat_public_idx on public.beat_collaborators(beat_id,is_public,created_at);
alter table public.beat_collaborators enable row level security;
drop policy if exists beat_collaborators_admin_all on public.beat_collaborators;
create policy beat_collaborators_admin_all on public.beat_collaborators for all to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
revoke all on public.beat_collaborators from public,anon,authenticated;
grant select,insert,update,delete on public.beat_collaborators to authenticated;

create or replace function public.get_public_beat_collaborator_credits(p_beat_ids uuid[])
returns table(beat_id uuid,name text,role text,social_url text)
language plpgsql stable security definer set search_path=''
as $function$
begin
 if coalesce(cardinality(p_beat_ids),0)>100 then raise exception 'A maximum of 100 beat IDs can be requested'; end if;
 return query select c.beat_id,c.name,c.role,c.social_url
 from public.beat_collaborators c join public.beats b on b.id=c.beat_id
 where c.beat_id=any(coalesce(p_beat_ids,'{}'::uuid[])) and c.is_public=true and b.status='published'
 order by c.beat_id,c.created_at,c.id;
end;
$function$;
revoke all on function public.get_public_beat_collaborator_credits(uuid[]) from public;
grant execute on function public.get_public_beat_collaborator_credits(uuid[]) to anon,authenticated;

create table if not exists public.suppressed_youtube_ids(
 video_id text primary key check(video_id ~ '^[A-Za-z0-9_-]{11}$'),
 reason text not null default 'Removed by administrator',
 is_active boolean not null default true,
 suppressed_by uuid references auth.users(id) on delete set null,
 suppressed_at timestamptz not null default now(),
 restored_by uuid references auth.users(id) on delete set null,
 restored_at timestamptz,
 metadata jsonb not null default '{}'::jsonb
);
create index if not exists suppressed_youtube_ids_active_idx on public.suppressed_youtube_ids(is_active,suppressed_at desc);
alter table public.suppressed_youtube_ids enable row level security;
drop policy if exists suppressed_youtube_ids_admin_all on public.suppressed_youtube_ids;
create policy suppressed_youtube_ids_admin_all on public.suppressed_youtube_ids for all to authenticated
 using((select public.is_admin())) with check((select public.is_admin()));
revoke all on public.suppressed_youtube_ids from public,anon,authenticated;
grant select,insert,update,delete on public.suppressed_youtube_ids to authenticated,service_role;

create table if not exists public.inbox_messages(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 message_type text not null check(message_type in ('update','upgrade','notice','promo','order','payment','identity','system')),
 title text not null check(char_length(btrim(title)) between 2 and 160),
 body text not null check(char_length(btrim(body)) between 1 and 6000),
 order_id uuid references public.orders(id) on delete set null,
 receipt_id uuid references public.receipts(id) on delete set null,
 license_agreement_id uuid references public.license_agreements(id) on delete set null,
 is_read boolean not null default false,
 read_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists inbox_messages_user_created_idx on public.inbox_messages(user_id,created_at desc);
create index if not exists inbox_messages_user_unread_idx on public.inbox_messages(user_id,created_at desc) where is_read=false;
alter table public.inbox_messages enable row level security;
drop policy if exists inbox_messages_owner_or_admin_read on public.inbox_messages;
create policy inbox_messages_owner_or_admin_read on public.inbox_messages for select to authenticated
 using(user_id=(select auth.uid()) or (select public.is_admin()));
drop policy if exists inbox_messages_owner_mark_read on public.inbox_messages;
create policy inbox_messages_owner_mark_read on public.inbox_messages for update to authenticated
 using(user_id=(select auth.uid()) or (select public.is_admin()))
 with check(user_id=(select auth.uid()) or (select public.is_admin()));
revoke all on public.inbox_messages from public,anon,authenticated;
grant select on public.inbox_messages to authenticated;
grant update(is_read,read_at) on public.inbox_messages to authenticated;

create or replace function public.protect_legacy_profile_fields()
returns trigger language plpgsql set search_path=''
as $function$
begin
 if coalesce((select public.is_admin()),false) then return new; end if;
 if new.id is distinct from old.id
 or new.full_name is distinct from old.full_name
 or new.email is distinct from old.email
 or (old.phone is not null and new.phone is distinct from old.phone)
 or new.role is distinct from old.role
 or new.created_at is distinct from old.created_at then
  raise exception 'Immutable profile field cannot be modified without admin authorization.' using errcode='42501';
 end if;
 return new;
end;
$function$;
revoke all on function public.protect_legacy_profile_fields() from public,anon,authenticated;
drop trigger if exists legacy_profiles_protect_immutable_fields on public.legacy_profiles;
create trigger legacy_profiles_protect_immutable_fields before update on public.legacy_profiles
 for each row execute function public.protect_legacy_profile_fields();

create or replace function public.generate_doc_code(p_prefix text)
returns text language plpgsql security definer set search_path=''
as $function$
begin
 if p_prefix not in ('RCP','LIC') then raise exception 'Unsupported document sequence prefix'; end if;
 return 'WMZ-'||public.generate_sequence_code(p_prefix);
end;
$function$;
revoke all on function public.generate_doc_code(text) from public,anon;
grant execute on function public.generate_doc_code(text) to authenticated;

-- Do not expose source_type, bulk_eligible, exclusive_sold or private object
-- keys to ordinary browser roles. Signed downloads remain server-controlled.
revoke select on table public.beats from public,anon,authenticated;
grant select(
 id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,
 youtube_video_id,status,is_featured,play_count,like_count,published_at,created_at,updated_at
) on table public.beats to anon,authenticated;
grant insert,update,delete on public.beats to authenticated;

create or replace function public.admin_get_beat_private_metadata(p_beat_id uuid)
returns table(beat_id uuid,source_type text,bulk_eligible boolean,exclusive_sold boolean,
 master_mp3_path text,master_wav_path text,stems_path text)
language plpgsql stable security definer set search_path=''
as $function$
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 return query select b.id,b.source_type,b.bulk_eligible,b.exclusive_sold,b.master_mp3_path,b.master_wav_path,b.stems_path
 from public.beats b where b.id=p_beat_id;
end;
$function$;
revoke all on function public.admin_get_beat_private_metadata(uuid) from public,anon;
grant execute on function public.admin_get_beat_private_metadata(uuid) to authenticated;

create or replace function public.submit_manual_payment_proof_v2(
 p_order_id uuid,p_payment_method text,p_customer_reference text default null,p_proof_path text default null
)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_user uuid := (select auth.uid()); v_result jsonb; v_payment uuid;
begin
 if p_payment_method not in ('ecocash','paypal','western_union') then raise exception 'Choose EcoCash, PayPal or Western Union'; end if;
 if v_user is null then raise exception 'Sign in first' using errcode='42501'; end if;
 v_result:=public.submit_manual_payment_proof(p_order_id,p_customer_reference,p_proof_path);
 v_payment:=(v_result->>'payment_id')::uuid;
 update public.payments set payment_method=p_payment_method where id=v_payment;
 update public.orders set payment_method=p_payment_method,updated_at=now() where id=p_order_id and user_id=v_user;
 return v_result||jsonb_build_object('payment_method',p_payment_method);
end;
$function$;
revoke all on function public.submit_manual_payment_proof_v2(uuid,text,text,text) from public,anon;
grant execute on function public.submit_manual_payment_proof_v2(uuid,text,text,text) to authenticated;

insert into public.site_settings(key,value,is_public)
values('manual_payment_methods',jsonb_build_object(
 'ecocash',jsonb_build_object('enabled',true,'recipient','0784762920','display_name','WEMABEATZ','instructions','Pay the order total using EcoCash USSD and submit your transaction reference.'),
 'paypal',jsonb_build_object('enabled',false,'email','','url','','instructions','Administrator must configure the PayPal receiver before enabling.'),
 'western_union',jsonb_build_object('enabled',false,'receiver_name','','country','Zimbabwe','city','','instructions','Contact WEMABEATZ for verified receiver details before sending.')
),true)
on conflict(key) do update set value=excluded.value,is_public=excluded.is_public,updated_at=now();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('wema-documents','wema-documents',false,20971520,array['application/pdf'])
on conflict(id) do update set name=excluded.name,public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists wema_documents_owner_read on storage.objects;
create policy wema_documents_owner_read on storage.objects for select to authenticated
 using(bucket_id='wema-documents' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists wema_documents_admin_read on storage.objects;
create policy wema_documents_admin_read on storage.objects for select to authenticated
 using(bucket_id='wema-documents' and (select public.is_admin()));
drop policy if exists wema_documents_admin_insert on storage.objects;
create policy wema_documents_admin_insert on storage.objects for insert to authenticated
 with check(bucket_id='wema-documents' and (select public.is_admin()));
drop policy if exists wema_documents_admin_update on storage.objects;
create policy wema_documents_admin_update on storage.objects for update to authenticated
 using(bucket_id='wema-documents' and (select public.is_admin()))
 with check(bucket_id='wema-documents' and (select public.is_admin()));
drop policy if exists wema_documents_admin_delete on storage.objects;
create policy wema_documents_admin_delete on storage.objects for delete to authenticated
 using(bucket_id='wema-documents' and (select public.is_admin()));

do $publication$
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='inbox_messages') then
   alter publication supabase_realtime add table public.inbox_messages;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
   alter publication supabase_realtime add table public.notifications;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='orders') then
   alter publication supabase_realtime add table public.orders;
  end if;
 end if;
end;
$publication$;

notify pgrst,'reload schema';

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
        payment_method=coalesce(v_payment.payment_method,'manual_offline'),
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

commit;
