-- Policy refinement after the first live schema audit.
-- One permissive policy per role/action avoids duplicate-policy evaluation.
drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;

create policy profile_change_requests_owner_or_admin_read
on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy profile_change_requests_owner_or_admin_insert
on public.profile_change_requests
for insert to authenticated
with check (
  (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null)
  or (select public.is_admin())
);

create policy profile_change_requests_admin_update
on public.profile_change_requests
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy profile_change_requests_admin_delete
on public.profile_change_requests
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists license_tiers_public_read on public.license_tiers;
drop policy if exists license_tiers_admin_manage on public.license_tiers;

create policy license_tiers_anon_read
on public.license_tiers
for select to anon
using (is_active = true);

create policy license_tiers_authenticated_read
on public.license_tiers
for select to authenticated
using (is_active = true or (select public.is_admin()));

create policy license_tiers_admin_insert
on public.license_tiers
for insert to authenticated
with check ((select public.is_admin()));

create policy license_tiers_admin_update
on public.license_tiers
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy license_tiers_admin_delete
on public.license_tiers
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists license_agreements_owner_read on public.license_agreements;
drop policy if exists license_agreements_admin_read on public.license_agreements;

create policy license_agreements_owner_or_admin_read
on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists receipts_owner_read on public.receipts;
drop policy if exists receipts_admin_read on public.receipts;

create policy receipts_owner_or_admin_read
on public.receipts
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists site_settings_public_read on public.site_settings;
drop policy if exists site_settings_admin_manage on public.site_settings;

create policy site_settings_anon_read
on public.site_settings
for select to anon
using (is_public = true);

create policy site_settings_authenticated_read
on public.site_settings
for select to authenticated
using (is_public = true or (select public.is_admin()));

create policy site_settings_admin_insert
on public.site_settings
for insert to authenticated
with check ((select public.is_admin()));

create policy site_settings_admin_update
on public.site_settings
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy site_settings_admin_delete
on public.site_settings
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
drop policy if exists documents_admin_read on storage.objects;

create policy documents_owner_or_admin_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.is_admin())
  )
);

-- The document sequence table is intentionally inaccessible through the
-- public API. An explicit deny policy documents the boundary for the linter.
drop policy if exists document_sequences_deny_api on public.document_sequences;
create policy document_sequences_deny_api
on public.document_sequences
for all to anon, authenticated
using (false)
with check (false);

-- Health rows are private operational data, visible only to administrators.
drop policy if exists platform_health_checks_admin_read on public.platform_health_checks;
create policy platform_health_checks_admin_read
on public.platform_health_checks
for select to authenticated
using ((select public.is_admin()));
grant select on public.platform_health_checks to authenticated;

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
  v_existing_receipt public.receipts%rowtype;
  v_payment_method text;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;

  if v_order.status = 'paid' then
    select * into v_existing_receipt from public.receipts where order_id = p_order_id;
    if found then
      return jsonb_build_object(
        'order_id', p_order_id, 'status', 'paid',
        'receipt_number', v_existing_receipt.receipt_number,
        'agreements_created', (select count(*) from public.license_agreements where order_id = p_order_id),
        'already_approved', true
      );
    end if;
  end if;

  if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing','approved','auto_approved','paid') then
    raise exception 'This order is not eligible for approval';
  end if;

  if v_order.total_cents = 0 then
    v_payment_method := 'free_tier';
  else
    v_payment_method := coalesce(v_order.payment_method, 'manual_offline');
  end if;

  if v_order.status <> 'paid' then
    update public.orders
    set status = 'paid', payment_method = v_payment_method,
        paid_at = coalesce(paid_at, now()), updated_at = now()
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
    v_order.total_cents, v_order.currency, v_payment_method,
    case when v_order.total_cents = 0 then 'free_non_profit_approved' else 'paid_approved' end,
    v_order.buyer_name,
    jsonb_build_object(
      'order_id', v_order.id, 'order_code', v_order.order_code,
      'buyer_name', v_order.buyer_name,
      'buyer_signature_name', v_order.buyer_signature_name,
      'amount_cents', v_order.total_cents, 'currency', v_order.currency,
      'payment_method', v_payment_method, 'paid_at', v_order.paid_at,
      'items', v_lines
    )
  )
  on conflict (order_id) do nothing;

  insert into public.license_agreements (
    order_id, order_item_id, user_id, beat_id, license_tier_code,
    agreement_number, terms_version, terms_snapshot, terms_sha256, buyer_name, status
  )
  select ld.order_id, ld.order_item_id, ld.user_id,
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
    where oi.order_id = p_order_id and lower(oi.license_name) like '%exclusive%'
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
    'agreements_created', v_agreement_count, 'already_approved', false
  );
end;
$function$;
revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;
