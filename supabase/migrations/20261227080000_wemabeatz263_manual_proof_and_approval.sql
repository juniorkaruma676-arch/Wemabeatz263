begin;

-- Private proof upload/read boundaries:
-- objects are stored as {auth_user_id}/{order_id}/{random_filename}.
update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']
where id = 'payment-proofs';

drop policy if exists payment_proofs_owner_insert on storage.objects;
create policy payment_proofs_owner_insert
on storage.objects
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
create policy payment_proofs_owner_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists payment_proofs_admin_read on storage.objects;
create policy payment_proofs_admin_read
on storage.objects
for select to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_insert on storage.objects;
create policy payment_proofs_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_update on storage.objects;
create policy payment_proofs_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()))
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_delete on storage.objects;
create policy payment_proofs_admin_delete
on storage.objects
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
commit;
