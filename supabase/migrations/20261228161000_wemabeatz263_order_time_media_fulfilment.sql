-- Allow customers to submit YouTube-linked beat orders before delivery masters are attached.
-- Admin must attach verified private masters from the Orders queue before payment can be approved.

create or replace function public.create_order(p_items jsonb,p_buyer_name text,p_buyer_signature_name text,p_terms_version text,p_bulk_pack_code text default null)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid(); v_order_id uuid; v_order_code text; v_total integer:=0; v_item jsonb;
 v_beat public.beats%rowtype; v_bl public.beat_licenses%rowtype; v_lt public.license_templates%rowtype;
 v_pack public.bulk_packages%rowtype; v_count integer:=0; v_unit integer;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>50 then raise exception 'Select between 1 and 50 beats'; end if;
 if length(trim(coalesce(p_buyer_name,'')))<2 or length(trim(coalesce(p_buyer_signature_name,'')))<2 then raise exception 'Enter your legal name and electronic signature'; end if;
 if coalesce(p_terms_version,'')='' then raise exception 'Terms version is required'; end if;
 v_count:=jsonb_array_length(p_items);
 if p_bulk_pack_code is not null then
  select * into v_pack from public.bulk_packages where code=p_bulk_pack_code and is_active=true;
  if not found then raise exception 'Bulk package is unavailable'; end if;
  if v_count<>v_pack.beat_count then raise exception 'Bulk package requires exactly % beats',v_pack.beat_count; end if;
  if exists(select 1 from (select value->>'beat_id' as id from jsonb_array_elements(p_items)) s group by id having count(*)>1) then raise exception 'A bulk package cannot contain duplicate beats'; end if;
  v_total:=v_pack.price_cents; v_unit:=floor(v_pack.price_cents::numeric/v_pack.beat_count)::integer;
 end if;
 v_order_code:='WEM-'||to_char(now() at time zone 'utc','YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
 insert into public.orders(user_id,order_code,buyer_name,buyer_signature_name,terms_version,total_cents,status)
 values(v_user,v_order_code,trim(p_buyer_name),trim(p_buyer_signature_name),p_terms_version,0,'pending') returning id into v_order_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  select * into v_beat from public.beats where id=(v_item->>'beat_id')::uuid and status='published' for share;
  if not found then raise exception 'A selected beat is no longer available'; end if;
  if p_bulk_pack_code is not null and not v_beat.bulk_eligible then raise exception 'A selected beat is not eligible for bulk purchases'; end if;
  if p_bulk_pack_code is not null then
   select * into v_bl from public.beat_licenses where beat_id=v_beat.id and license_code=v_pack.license_code and is_active=true;
  else
   select * into v_bl from public.beat_licenses where id=(v_item->>'license_id')::uuid and beat_id=v_beat.id and is_active=true;
  end if;
  if not found then raise exception 'A selected licence is unavailable'; end if;
  select * into v_lt from public.license_templates where code=v_bl.license_code and is_active=true;
  if not found then raise exception 'The licence template is unavailable'; end if;
  if v_lt.is_exclusive then raise exception 'Exclusive rights require a separate agreement'; end if;
  -- Master files are intentionally fulfilled by the producer during payment review.
  if p_bulk_pack_code is null then v_total:=v_total+v_bl.price_cents; end if;
  insert into public.order_items(order_id,beat_id,title,slug,license_code,license_name,price_cents,terms_version,terms_snapshot)
  values(v_order_id,v_beat.id,v_beat.title,v_beat.slug,v_lt.code,v_lt.name,
    case when p_bulk_pack_code is not null then v_unit else v_bl.price_cents end,v_lt.version,v_lt.terms);
 end loop;
 if p_bulk_pack_code is not null then
  update public.order_items set price_cents=v_unit where order_id=v_order_id;
  update public.order_items set price_cents=price_cents+(v_pack.price_cents-(v_unit*v_pack.beat_count))
  where id=(select id from public.order_items where order_id=v_order_id order by created_at desc,id desc limit 1);
 end if;
 update public.orders set total_cents=v_total where id=v_order_id;
 return jsonb_build_object('order_id',v_order_id,'order_code',v_order_code,'total_cents',v_total,'status','pending');
end;
$function$;
revoke all on function public.create_order(jsonb,text,text,text,text) from public;
grant execute on function public.create_order(jsonb,text,text,text,text) to authenticated;

create or replace function public.confirm_order_payment_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_order public.orders%rowtype; v_payment public.payments%rowtype; v_review jsonb;
 v_receipt public.receipts%rowtype; v_agreement public.license_agreements%rowtype; v_missing_titles text;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status='approved' then
  select * into v_receipt from public.receipts where order_id=p_order_id;
  select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
  return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,'license_number',v_agreement.agreement_number,'already_approved',true);
 end if;
 if v_order.status<>'pending_payment_review' then raise exception 'Order is not awaiting payment approval'; end if;
 select * into v_payment from public.payments where order_id=p_order_id and status='manual_review' order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment proof is required'; end if;
 if v_payment.amount_cents<>v_order.total_cents then raise exception 'Payment amount does not match order total'; end if;
 if v_payment.payment_method not in ('ecocash','paypal','western_union') then raise exception 'Unsupported payment method'; end if;
 if nullif(btrim(coalesce(v_payment.customer_reference,'')),'') is null and nullif(btrim(coalesce(v_payment.proof_path,'')),'') is null then raise exception 'Payment reference or proof is required'; end if;

 select string_agg(distinct oi.title, ', ' order by oi.title) into v_missing_titles
 from public.order_items oi join public.beats b on b.id=oi.beat_id
 where oi.order_id=p_order_id and oi.license_code in ('basic','premium')
 and (
  b.master_mp3_path is null
  or not exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path)
  or (oi.license_code='premium' and (
    b.master_wav_path is null
    or not exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_wav_path)
  ))
 );
 if v_missing_titles is not null then
  raise exception 'Payment is recorded, but delivery files are missing. Attach the required MP3/WAV master files in Admin Studio before confirming this order: %',v_missing_titles;
 end if;

 v_review:=public.admin_review_manual_payment_with_receipt(v_payment.id,true,'Confirmed by WEMABEATZ administrator.');
 update public.orders set status='approved',payment_method=v_payment.payment_method,approved_by=auth.uid(),approved_at=coalesce(approved_at,now()),updated_at=now() where id=p_order_id;
 update public.beats b set exclusive_sold=true,exclusive_sold_at=coalesce(exclusive_sold_at,now()),status='sold_exclusive',is_featured=false,updated_at=now()
 where b.id in(select oi.beat_id from public.order_items oi where oi.order_id=p_order_id and lower(oi.license_name) like '%exclusive%' and oi.beat_id is not null);
 select * into v_receipt from public.receipts where order_id=p_order_id;
 select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id,license_agreement_id)
 values(v_order.user_id,'order','Payment approved — documents ready','Your payment is confirmed. Your receipt and licence are available in your account.',p_order_id,v_receipt.id,v_agreement.id);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.payment_confirmed','order',p_order_id::text,jsonb_build_object('payment_id',v_payment.id,'payment_method',v_payment.payment_method,'receipt_number',v_receipt.receipt_number,'license_number',v_agreement.agreement_number));
 return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,'license_number',v_agreement.agreement_number,'payment_method',v_payment.payment_method,'already_approved',false,'review',v_review);
end;
$function$;
revoke all on function public.confirm_order_payment_atomic(uuid) from public,anon;
grant execute on function public.confirm_order_payment_atomic(uuid) to authenticated;
