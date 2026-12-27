create or replace function public.approve_order_atomic(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.orders%rowtype;
  v_receipt_number text;
  v_lines jsonb;
  v_agreement_count integer := 0;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing','approved','auto_approved','paid') then
    raise exception 'This order is not eligible for approval';
  end if;
  if v_order.status <> 'paid' then
    update public.orders
    set status = 'paid',
        payment_method = coalesce(payment_method, 'manual_offline'),
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = p_order_id
    returning * into v_order;
    select * into v_order from public.orders where id = p_order_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'title', oi.title, 'license_name', oi.license_name,
    'price_cents', oi.price_cents, 'terms_version', oi.terms_version
  ) order by oi.created_at, oi.id),'[]'::jsonb)
  into v_lines
  from public.order_items oi where oi.order_id = p_order_id;
  if jsonb_array_length(v_lines) = 0 then
    raise exception 'Order has no line items; no receipt or licence can be issued';
  end if;
  v_receipt_number := public.generate_sequence_code('RCP');
  insert into public.receipts (
    order_id, user_id, receipt_number, order_code, amount_cents,
    currency, payment_method, status, buyer_name, receipt_snapshot
  )
  values (
    v_order.id, v_order.user_id, v_receipt_number, v_order.order_code,
    v_order.total_cents, v_order.currency,
    coalesce(v_order.payment_method, 'manual_offline'),
    case when v_order.total_cents = 0 then 'free_non_profit_approved' else 'paid_approved' end,
    v_order.buyer_name,
    jsonb_build_object(
      'order_id', v_order.id, 'order_code', v_order.order_code,
      'buyer_name', v_order.buyer_name,
      'buyer_signature_name', v_order.buyer_signature_name,
      'amount_cents', v_order.total_cents, 'currency', v_order.currency,
      'payment_method', coalesce(v_order.payment_method, 'manual_offline'),
      'paid_at', v_order.paid_at, 'items', v_lines
    )
  )
  on conflict (order_id) do nothing;
  insert into public.license_agreements (
    order_id, order_item_id, user_id, beat_id, license_tier_code,
    agreement_number, terms_version, terms_snapshot, terms_sha256, buyer_name, status
  )
  select
    ld.order_id, ld.order_item_id, ld.user_id,
    case when exists (select 1 from public.beats b where b.id = oi.beat_id) then oi.beat_id else null end,
    case
      when lower(ld.license_name) like '%free%' then 'free_non_profit'
      when lower(ld.license_name) like '%exclusive%' then 'exclusive'
      when lower(ld.license_name) like '%unlimited%' then 'unlimited'
      when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
      else 'basic_mp3'
    end,
    public.generate_sequence_code('LIC'),
    ld.terms_version, ld.terms_snapshot,
    encode(extensions.digest(convert_to(ld.terms_snapshot, 'UTF8'), 'sha256'), 'hex'),
    ld.buyer_name, 'approved'
  from public.license_documents ld
  join public.order_items oi on oi.id = ld.order_item_id
  where ld.order_id = p_order_id
  on conflict (order_item_id) do nothing;
  get diagnostics v_agreement_count = row_count;
  update public.beats b
  set status = 'sold_exclusive', exclusive_sold_at = now(),
      is_featured = false, updated_at = now()
  where b.id in (
    select oi.beat_id from public.order_items oi
    where oi.order_id = p_order_id
      and lower(oi.license_name) like '%exclusive%'
      and oi.beat_id is not null
  ) and b.status <> 'sold_exclusive';
  insert into public.notifications(user_id, title, body, kind)
  values (v_order.user_id, 'Your order has been approved',
    'Your WEMABEATZ receipt and licence documents are available in your account.', 'order');
  insert into public.audit_logs(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'order.approved', 'order', p_order_id::text,
    jsonb_build_object('order_code', v_order.order_code, 'receipt_issued', true, 'agreements_created', v_agreement_count));
  return jsonb_build_object(
    'order_id', p_order_id, 'status', 'paid',
    'receipt_number', (select r.receipt_number from public.receipts r where r.order_id = p_order_id),
    'agreements_created', v_agreement_count
  );
end;
$function$;
revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;
