begin;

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
    execute format('alter table public.payments drop constraint %I', v_constraint.conname);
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
commit;
