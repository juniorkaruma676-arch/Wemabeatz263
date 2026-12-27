begin;

create or replace function public.submit_manual_payment_proof_v2(
  p_order_id uuid,
  p_payment_method text,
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
  v_method text := lower(btrim(coalesce(p_payment_method,'')));
  v_reference text := nullif(btrim(coalesce(p_customer_reference,'')),'');
  v_path text := nullif(btrim(coalesce(p_proof_path,'')),'');
  v_filename text;
  v_enabled boolean := false;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting payment details' using errcode='42501';
  end if;

  if v_method not in ('ecocash','paypal','western_union') then
    raise exception 'Choose a supported payment method';
  end if;

  select coalesce((s.value -> v_method ->> 'enabled')::boolean,false)
  into v_enabled
  from public.site_settings s
  where s.key='manual_payment_methods';

  if not coalesce(v_enabled,false) then
    raise exception 'This payment method is not currently available. Choose an enabled method or contact WEMABEATZ.';
  end if;

  if length(coalesce(v_reference,'')) > 160 then
    raise exception 'Payment reference must be 160 characters or fewer';
  end if;

  if v_path is not null then
    if length(v_path)>512 or position('..' in v_path)>0 or position(chr(92) in v_path)>0 then
      raise exception 'Payment proof path is invalid';
    end if;
    if split_part(v_path,'/',1)<>v_user_id::text
       or split_part(v_path,'/',2)<>p_order_id::text
       or array_length(string_to_array(v_path,'/'),1)<>3 then
      raise exception 'Payment proof must be stored in your own order folder';
    end if;
    v_filename:=split_part(v_path,'/',3);
    if v_filename !~* '^[a-z0-9][a-z0-9_.-]{2,120}\.(jpg|jpeg|png|webp|pdf)$' then
      raise exception 'Payment proof must be JPG, PNG, WebP or PDF';
    end if;
    if not exists(
      select 1 from storage.objects o
      where o.bucket_id='payment-proofs' and o.name=v_path
    ) then
      raise exception 'The uploaded payment proof could not be found in your private account folder';
    end if;
  end if;

  if v_reference is null and v_path is null then
    raise exception 'Enter the payment reference or upload proof of payment';
  end if;

  select * into v_order
  from public.orders o
  where o.id=p_order_id and o.user_id=v_user_id
  for update;

  if not found then
    raise exception 'Order not found for this account' using errcode='42501';
  end if;
  if v_order.total_cents<=0 then
    raise exception 'Free orders do not require manual payment';
  end if;
  if v_order.status not in ('pending','awaiting_customer_payment','pending_payment_review') then
    raise exception 'This order is not awaiting manual payment';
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
    if v_payment.payment_method is not null and v_payment.payment_method<>v_method then
      raise exception 'A payment method is already attached to this pending proof. Contact support to change it.';
    end if;
    update public.payments
    set payment_method=v_method,
        customer_reference=coalesce(v_reference,customer_reference),
        proof_path=coalesce(v_path,proof_path),
        updated_at=now()
    where id=v_payment.id
    returning * into v_payment;
  else
    insert into public.payments(
      order_id,provider,payment_method,status,amount_cents,merchant_reference,customer_reference,proof_path
    )
    values(
      p_order_id,'manual_offline',v_method,'manual_review',v_order.total_cents,
      'MANUAL-'||replace(gen_random_uuid()::text,'-',''),v_reference,v_path
    )
    returning * into v_payment;
  end if;

  update public.orders
  set payment_method=v_method,
      payment_reference=coalesce(v_reference,payment_reference),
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
  values(
    v_user_id,'payment.proof_submitted','order',p_order_id::text,
    jsonb_build_object(
      'payment_id',v_payment.id,
      'order_code',v_order.order_code,
      'payment_method',v_method,
      'proof_attached',v_path is not null,
      'reference_attached',v_reference is not null
    )
  );

  return jsonb_build_object(
    'payment_id',v_payment.id,
    'order_id',p_order_id,
    'order_code',v_order.order_code,
    'status','pending_payment_review',
    'payment_method',v_method
  );
end;
$function$;

revoke all on function public.submit_manual_payment_proof_v2(uuid,text,text,text) from public,anon;
grant execute on function public.submit_manual_payment_proof_v2(uuid,text,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
