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
        payment_method=v_payment.provider,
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
