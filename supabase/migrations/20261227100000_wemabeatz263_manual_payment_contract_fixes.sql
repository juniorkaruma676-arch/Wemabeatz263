begin;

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
        payment_method=v_payment.provider,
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
commit;
