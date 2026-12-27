-- WEMABEATZ263 additive production schema upgrade.
-- This migration extends the deployed schema and preserves existing auth users,
-- user_roles, beats, orders, order documents, YouTube imports and storage objects.
-- It intentionally does not remove Paynow here; provider retirement is a later
-- application/database release after manual checkout is integrated and tested.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Identity and administrator role source
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists email text,
  add column if not exists role text not null default 'user',
  add column if not exists username text,
  add column if not exists artist_name text,
  add column if not exists member_code text,
  add column if not exists avatar_url text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists is_suspended boolean not null default false,
  add column if not exists preferences jsonb not null default '{}'::jsonb;

update public.profiles p
set email = coalesce(p.email, u.email),
    full_name = case
      when btrim(coalesce(p.full_name, '')) = ''
        then coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
                      nullif(btrim(u.raw_user_meta_data->>'name'), ''),
                      split_part(coalesce(u.email, ''), '@', 1))
      else p.full_name
    end,
    avatar_url = coalesce(
      p.avatar_url,
      nullif(u.raw_user_meta_data->>'avatar_url', ''),
      nullif(u.raw_user_meta_data->>'picture', '')
    ),
    is_verified = p.is_verified or
      u.email_confirmed_at is not null or
      coalesce(u.raw_app_meta_data->>'provider', '') = 'google',
    role = case
      when p.role = 'super_admin' then 'super_admin'
      when exists (
        select 1 from public.user_roles r
        where r.user_id = p.id and r.role = 'admin'
      ) then 'admin'
      else 'user'
    end
from auth.users u
where u.id = p.id;

update public.profiles
set member_code = 'WBZ-' || upper(substr(replace(id::text, '-', ''), 1, 10))
where member_code is null or btrim(member_code) = '';

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_role_allowed_check'
  ) then
    alter table public.profiles
      add constraint profiles_role_allowed_check
      check (role in ('user', 'admin', 'super_admin'));
  end if;
end
$migration$;

create unique index if not exists profiles_email_lower_uidx
  on public.profiles (lower(email))
  where email is not null;
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username))
  where username is not null;
create unique index if not exists profiles_member_code_uidx
  on public.profiles (member_code)
  where member_code is not null;
create index if not exists profiles_role_active_idx
  on public.profiles (role, is_suspended);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin', 'super_admin')
      and p.is_suspended = false
  );
$function$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Compatibility layer: current application RPCs and RLS policies call
-- private.has_role('admin'). Keep that contract while moving authority to profiles.
create or replace function private.has_role(required_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when required_role = 'admin' then coalesce((select public.is_admin()), false)
    else exists (
      select 1
      from public.user_roles r
      where r.user_id = (select auth.uid())
        and r.role = required_role
    )
  end;
$function$;

revoke all on function private.has_role(text) from public, anon;
grant execute on function private.has_role(text) to authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

create or replace function public.protect_immutable_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if coalesce((select public.is_admin()), false) then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.full_name is distinct from old.full_name
     or new.email is distinct from old.email
     or (old.phone is not null and new.phone is distinct from old.phone)
     or (old.username is not null and new.username is distinct from old.username)
     or (old.artist_name is not null and new.artist_name is distinct from old.artist_name)
     or new.role is distinct from old.role
     or new.member_code is distinct from old.member_code
     or new.is_verified is distinct from old.is_verified
     or new.is_suspended is distinct from old.is_suspended
     or new.created_at is distinct from old.created_at then
    raise exception 'Immutable profile field cannot be modified without admin authorization.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

revoke all on function public.protect_immutable_profile_fields() from public, anon, authenticated;

drop trigger if exists profiles_protect_immutable_fields on public.profiles;
create trigger profiles_protect_immutable_fields
before update on public.profiles
for each row execute function public.protect_immutable_profile_fields();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- New registrations receive the default user role. Existing administrator roles
-- are never overwritten by subsequent login/provider metadata refreshes.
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
    new.id,
    new.email,
    coalesce(v_full_name, ''),
    nullif(new.raw_user_meta_data->>'country', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    null,
    v_avatar,
    'user',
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

-- The original AFTER INSERT trigger remains attached to auth.users and now calls
-- this replacement implementation. Recreate it idempotently for drifted projects.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. Profile identity change requests
-- ---------------------------------------------------------------------------

create table if not exists public.profile_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_fields text[] not null,
  old_values jsonb not null default '{}'::jsonb,
  proposed_values jsonb not null,
  reason text not null,
  status text not null default 'pending',
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_change_requests_fields_check
    check (
      cardinality(requested_fields) between 1 and 5
      and requested_fields <@ array['full_name','email','phone','username','artist_name']::text[]
    ),
  constraint profile_change_requests_values_check
    check (jsonb_typeof(proposed_values) = 'object'),
  constraint profile_change_requests_reason_check
    check (char_length(btrim(reason)) between 10 and 2000),
  constraint profile_change_requests_status_check
    check (status in ('pending','approved','rejected','cancelled'))
);

create index if not exists profile_change_requests_user_created_idx
  on public.profile_change_requests (user_id, created_at desc);
create index if not exists profile_change_requests_pending_idx
  on public.profile_change_requests (created_at desc)
  where status = 'pending';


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
        if v_value is null or v_value !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}
alter table public.profile_change_requests enable row level security;

drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
create policy profile_change_requests_owner_read
on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
create policy profile_change_requests_owner_insert
on public.profile_change_requests
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
);

drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;
create policy profile_change_requests_admin_manage
on public.profile_change_requests
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop trigger if exists profile_change_requests_set_updated_at on public.profile_change_requests;
create trigger profile_change_requests_set_updated_at
before update on public.profile_change_requests
for each row execute function public.set_updated_at();

grant select, insert on public.profile_change_requests to authenticated;

create or replace function public.approve_profile_change_atomic(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.profile_change_requests%rowtype;
  v_profile public.profiles%rowtype;
  v_value text;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_request
  from public.profile_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Profile change request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Only pending profile change requests can be reviewed';
  end if;

  select * into v_profile from public.profiles where id = v_request.user_id for update;
  if not found then
    raise exception 'Customer profile not found';
  end if;

  if p_approve then
    -- Email changes must still pass Supabase Auth's verified email-change flow.
    -- This RPC intentionally refuses to mutate auth.users or silently desynchronise
    -- an OAuth identity from the account's login email.
    if 'email' = any(v_request.requested_fields) then
      raise exception 'Email changes require the verified Supabase Auth email-change flow; approve other requested fields separately.';
    end if;

    update public.profiles
    set full_name = case when 'full_name' = any(v_request.requested_fields)
                         then coalesce(nullif(btrim(v_request.proposed_values->>'full_name'), ''), full_name)
                         else full_name end,
        phone = case when 'phone' = any(v_request.requested_fields)
                     then nullif(btrim(v_request.proposed_values->>'phone'), '')
                     else phone end,
        username = case when 'username' = any(v_request.requested_fields)
                        then nullif(lower(btrim(v_request.proposed_values->>'username')), '')
                        else username end,
        artist_name = case when 'artist_name' = any(v_request.requested_fields)
                           then nullif(btrim(v_request.proposed_values->>'artist_name'), '')
                           else artist_name end,
        updated_at = now()
    where id = v_request.user_id;

    update public.profile_change_requests
    set status = 'approved',
        review_note = left(coalesce(p_note, ''), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.approved',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'reason', v_request.reason)
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile details updated',
      'Your approved WEMABEATZ profile change has been applied.',
      'account'
    );
  else
    update public.profile_change_requests
    set status = 'rejected',
        review_note = left(coalesce(p_note, 'The request was not approved.'), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.rejected',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'note', left(coalesce(p_note, ''), 2000))
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile change request reviewed',
      'Your WEMABEATZ profile change request was not approved. Contact support if you need assistance.',
      'account'
    );
  end if;

  return jsonb_build_object('request_id', p_request_id, 'status', case when p_approve then 'approved' else 'rejected' end);
end;
$function$;

revoke all on function public.approve_profile_change_atomic(uuid, boolean, text) from public, anon;
grant execute on function public.approve_profile_change_atomic(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Current order_items schema reconciliation
-- ---------------------------------------------------------------------------

-- The deployed order_items table had legacy foreign keys to legacy_orders and
-- legacy_beats and did not contain the columns used by public.create_order().
-- It is empty in the production database at migration authoring time. Refuse to
-- rewire it if legacy purchase rows appear before this migration is applied.
do $migration$
begin
  if exists (select 1 from public.order_items) then
    raise exception 'Cannot reconcile order_items: legacy rows exist. Export and map those rows before applying this migration.';
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_order_id_fkey;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_beat_id_fkey;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_order_id_current_fkey
      foreign key (order_id) references public.orders(id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_beat_id_current_fkey
      foreign key (beat_id) references public.beats(id) on delete restrict;
  end if;
end
$migration$;

alter table public.order_items
  add column if not exists slug text,
  add column if not exists license_code text,
  add column if not exists price_cents integer,
  add column if not exists terms_version text,
  add column if not exists terms_snapshot text,
  add column if not exists created_at timestamptz not null default now();

alter table public.order_items
  alter column price_usd set default 0;

create or replace function public.sync_order_item_price_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.price_cents is not null then
    new.price_usd := new.price_cents::numeric / 100;
  elsif new.price_usd is not null then
    new.price_cents := round(new.price_usd * 100)::integer;
  end if;
  if new.license_code is null and new.license_id is not null then
    select lt.code into new.license_code
    from public.licenses l
    join public.license_templates lt
      on lower(lt.name) = lower(l.name)
    where l.id = new.license_id
    limit 1;
  end if;
  return new;
end;
$function$;

revoke all on function public.sync_order_item_price_fields() from public, anon, authenticated;
drop trigger if exists order_items_sync_price_fields on public.order_items;
create trigger order_items_sync_price_fields
before insert or update on public.order_items
for each row execute function public.sync_order_item_price_fields();

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_price_cents_nonnegative_check'
  ) then
    alter table public.order_items
      add constraint order_items_price_cents_nonnegative_check
      check (price_cents is null or price_cents >= 0);
  end if;
end
$migration$;

create index if not exists order_items_order_current_idx
  on public.order_items (order_id, created_at);
create index if not exists order_items_beat_current_idx
  on public.order_items (beat_id);

-- Extend valid order statuses without removing historic values. Phase 5 will
-- switch the UI and payment lifecycle to the approved manual/free states.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in (
    'pending', 'pending_payment_review', 'awaiting_customer_payment',
    'processing', 'approved', 'auto_approved', 'paid', 'failed',
    'cancelled', 'rejected', 'refunded', 'disputed'
  ));

-- Extend payment provider enum-like constraint but keep Paynow during transition.
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments
  add constraint payments_provider_check
  check (provider in ('paynow','manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual'));

-- ---------------------------------------------------------------------------
-- 4. Configurable licence tiers, accepted agreements and receipts
-- ---------------------------------------------------------------------------

create table if not exists public.license_tiers (
  code text primary key,
  name text not null,
  description text not null default '',
  price_cents integer,
  currency text not null default 'USD',
  auto_approve boolean not null default false,
  is_exclusive boolean not null default false,
  is_active boolean not null default true,
  rights jsonb not null default '{}'::jsonb,
  terms text not null default '',
  version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint license_tiers_price_check
    check (price_cents is null or price_cents >= 0),
  constraint license_tiers_currency_check
    check (currency in ('USD','ZWG')),
  constraint license_tiers_code_check
    check (code in ('free_non_profit','basic_mp3','wav_lease','unlimited','exclusive'))
);

insert into public.license_tiers (
  code, name, description, price_cents, currency, auto_approve,
  is_exclusive, is_active, rights, terms, version
)
values
(
  'free_non_profit',
  'Free Non-Profit',
  'Tagged MP3 or official YouTube promotional use only; non-commercial use and producer credit required.',
  0, 'USD', true, false, true,
  '{"commercial_use":false,"monetization":false,"credit_required":true,"tagged_preview_only":true,"resale":false}'::jsonb,
  'FREE NON-PROFIT LICENCE. Use is limited to non-commercial promotion with the supplied tagged preview or public YouTube preview. Monetisation, standalone file redistribution and Content ID registration are prohibited. Credit Prod.Wemabeatz is required.',
  '2026-12-27-v1'
),
(
  'basic_mp3',
  'Basic MP3 Lease',
  'Non-exclusive commercial MP3 lease based on the current WEMABEATZ Basic licence terms.',
  2999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":false,"stems":false,"resale":false}'::jsonb,
  'BASIC NON-EXCLUSIVE LICENCE. Licensee receives the MP3 file for the named beat, subject to the usage terms accepted at checkout. Producer credit is required: Prod.Wemabeatz. The beat composition and master remain the producer property. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'wav_lease',
  'WAV Lease',
  'Non-exclusive WAV and MP3 lease; pricing is seeded from the current WEMABEATZ Premium template.',
  4999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":true,"stems":false,"resale":false}'::jsonb,
  'WAV NON-EXCLUSIVE LICENCE. Licensee receives the WAV and MP3 where both are supplied for the named beat. The usage limits and permissions recorded in the accepted licence snapshot apply. Producer credit is required: Prod.Wemabeatz. Stems are not included unless specifically listed. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'unlimited',
  'Unlimited Lease',
  'Configurable quote tier; no unapproved price or usage cap is assumed.',
  null, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"stems":true,"usage_limits":"written_agreement_required"}'::jsonb,
  'UNLIMITED LEASE. Availability, price, deliverables, usage limits, stems and permitted exploitation must be specified in a beat-specific written agreement accepted by both parties before payment or delivery.',
  '2026-12-27-v1'
),
(
  'exclusive',
  'Exclusive Rights',
  'Quote on request; requires administrator approval and a separate written rights agreement.',
  null, 'USD', false, true, true,
  '{"exclusive":true,"stems":true,"ownership_assignment":"written_agreement_required","prior_licences_review_required":true}'::jsonb,
  'EXCLUSIVE RIGHTS. Price, rights assignment, prior non-exclusive licences, publishing, master ownership, Content ID, royalty splits and deliverables require an individual written agreement. A request or pending payment does not reserve or transfer the beat.',
  '2026-12-27-v1'
)
on conflict (code) do nothing;

drop trigger if exists license_tiers_set_updated_at on public.license_tiers;
create trigger license_tiers_set_updated_at
before update on public.license_tiers
for each row execute function public.set_updated_at();

alter table public.license_tiers enable row level security;

drop policy if exists license_tiers_public_read on public.license_tiers;
create policy license_tiers_public_read
on public.license_tiers
for select to anon, authenticated
using (is_active = true);

drop policy if exists license_tiers_admin_manage on public.license_tiers;
create policy license_tiers_admin_manage
on public.license_tiers
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.license_tiers to anon, authenticated;
grant insert, update, delete on public.license_tiers to authenticated;

create table if not exists public.license_agreements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  beat_id uuid references public.beats(id) on delete set null,
  license_tier_code text not null references public.license_tiers(code),
  agreement_number text not null unique,
  terms_version text not null,
  terms_snapshot text not null,
  terms_sha256 text not null,
  buyer_name text not null,
  accepted_at timestamptz not null default now(),
  status text not null default 'approved',
  created_at timestamptz not null default now(),
  constraint license_agreements_status_check
    check (status in ('pending','approved','revoked','superseded'))
);

create unique index if not exists license_agreements_order_item_uidx
  on public.license_agreements (order_item_id);
create index if not exists license_agreements_user_created_idx
  on public.license_agreements (user_id, created_at desc);
create index if not exists license_agreements_beat_idx
  on public.license_agreements (beat_id);

alter table public.license_agreements enable row level security;

drop policy if exists license_agreements_owner_read on public.license_agreements;
create policy license_agreements_owner_read
on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists license_agreements_admin_read on public.license_agreements;
create policy license_agreements_admin_read
on public.license_agreements
for select to authenticated
using ((select public.is_admin()));

grant select on public.license_agreements to authenticated;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  receipt_number text not null unique,
  order_code text not null,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency in ('USD','ZWG')),
  payment_method text not null,
  status text not null,
  buyer_name text not null,
  receipt_snapshot jsonb not null,
  document_path text,
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint receipts_status_check
    check (status in ('paid_approved','free_non_profit_approved','refunded','void'))
);

create index if not exists receipts_user_issued_idx
  on public.receipts (user_id, issued_at desc);

alter table public.receipts enable row level security;

drop policy if exists receipts_owner_read on public.receipts;
create policy receipts_owner_read
on public.receipts
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists receipts_admin_read on public.receipts;
create policy receipts_admin_read
on public.receipts
for select to authenticated
using ((select public.is_admin()));

grant select on public.receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Business settings and unique document/order codes
-- ---------------------------------------------------------------------------

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.site_settings (key, value, is_public)
values
  ('business_email', to_jsonb('wemabeatz263@gmail.com'::text), true),
  ('producer_name', to_jsonb('Prod.Wemabeatz'::text), true),
  ('website_url', to_jsonb('https://wemabeatz263.pages.dev'::text), true),
  ('youtube_channel_url', to_jsonb('https://www.youtube.com/@Prod.Wemabeatz263'::text), true),
  ('youtube_channel_handle', to_jsonb('@Prod.Wemabeatz263'::text), true),
  ('instagram_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('tiktok_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('whatsapp_number', to_jsonb('+263713057303'::text), true),
  ('business_phone', to_jsonb('+263784762920'::text), true),
  ('ecocash_number', to_jsonb('0784762920'::text), true),
  ('manual_payment_instructions', '{}'::jsonb, false),
  ('terms_version', to_jsonb('2026-12-27-v1'::text), true)
on conflict (key) do nothing;

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
before update on public.site_settings
for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read
on public.site_settings
for select to anon, authenticated
using (is_public = true);

drop policy if exists site_settings_admin_manage on public.site_settings;
create policy site_settings_admin_manage
on public.site_settings
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

create table if not exists public.document_sequences (
  prefix text not null,
  sequence_year integer not null,
  last_value bigint not null default 0,
  primary key (prefix, sequence_year),
  constraint document_sequences_prefix_check
    check (prefix in ('WMZ','RCP','LIC')),
  constraint document_sequences_value_check
    check (last_value >= 0)
);

alter table public.document_sequences enable row level security;
revoke all on public.document_sequences from public, anon, authenticated;

create or replace function public.generate_sequence_code(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_year integer := extract(year from timezone('utc', now()))::integer;
  v_next bigint;
begin
  if p_prefix not in ('WMZ','RCP','LIC') then
    raise exception 'Unsupported document sequence prefix';
  end if;

  insert into public.document_sequences(prefix, sequence_year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, sequence_year)
  do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_next;

  return p_prefix || '-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$function$;

revoke all on function public.generate_sequence_code(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Real, debounced beat telemetry
-- ---------------------------------------------------------------------------

create table if not exists public.beat_events (
  id uuid primary key default gen_random_uuid(),
  beat_id uuid not null references public.beats(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  visitor_id uuid not null,
  event_type text not null,
  event_bucket timestamptz not null,
  created_at timestamptz not null default now(),
  constraint beat_events_type_check
    check (event_type in ('play','stream','download','favorite','share'))
);

create unique index if not exists beat_events_debounce_uidx
  on public.beat_events (beat_id, visitor_id, event_type, event_bucket);
create index if not exists beat_events_beat_type_created_idx
  on public.beat_events (beat_id, event_type, created_at desc);
create index if not exists beat_events_user_created_idx
  on public.beat_events (user_id, created_at desc)
  where user_id is not null;

alter table public.beat_events enable row level security;
revoke all on public.beat_events from public, anon, authenticated;

drop policy if exists beat_events_admin_read on public.beat_events;
create policy beat_events_admin_read
on public.beat_events
for select to authenticated
using ((select public.is_admin()));

grant select on public.beat_events to authenticated;

create or replace function public.record_beat_event(
  p_beat_id uuid,
  p_event_type text,
  p_visitor_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz;
  v_inserted integer;
begin
  if p_event_type not in ('play','stream','download','favorite','share') then
    raise exception 'Unsupported beat event type';
  end if;
  if p_visitor_id is null then
    raise exception 'A visitor token is required';
  end if;
  if not exists (
    select 1 from public.beats
    where id = p_beat_id and status = 'published'
  ) then
    raise exception 'Beat is unavailable';
  end if;

  v_bucket := to_timestamp(floor(extract(epoch from now()) / 10) * 10);

  insert into public.beat_events (beat_id, user_id, visitor_id, event_type, event_bucket)
  values (p_beat_id, (select auth.uid()), p_visitor_id, p_event_type, v_bucket)
  on conflict (beat_id, visitor_id, event_type, event_bucket) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 1 and p_event_type = 'play' then
    update public.beats set play_count = play_count + 1 where id = p_beat_id;
  end if;

  return v_inserted = 1;
end;
$function$;

revoke all on function public.record_beat_event(uuid, text, uuid) from public;
grant execute on function public.record_beat_event(uuid, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Atomic review/approval functions
-- ---------------------------------------------------------------------------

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

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  -- Idempotent retries must not issue additional receipts, agreements,
  -- notifications or audit records.
  if v_order.status = 'paid' then
    select * into v_existing_receipt
    from public.receipts
    where order_id = p_order_id;
    if found then
      return jsonb_build_object(
        'order_id', p_order_id,
        'status', 'paid',
        'receipt_number', v_existing_receipt.receipt_number,
        'agreements_created', (
          select count(*) from public.license_agreements
          where order_id = p_order_id
        ),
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

  -- The existing paid-order trigger issues the immutable ticket and licence
  -- document snapshot. Keep that established production path intact.
  if v_order.status <> 'paid' then
    update public.orders
    set status = 'paid',
        payment_method = v_payment_method,
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = p_order_id
    returning * into v_order;

    select * into v_order from public.orders where id = p_order_id;
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object(
      'title', oi.title,
      'license_name', oi.license_name,
      'price_cents', oi.price_cents,
      'terms_version', oi.terms_version
    ) order by oi.created_at, oi.id),
    '[]'::jsonb
  )
  into v_lines
  from public.order_items oi
  where oi.order_id = p_order_id;

  if jsonb_array_length(v_lines) = 0 then
    raise exception 'Order has no line items; no receipt or licence can be issued';
  end if;

  v_receipt_number := public.generate_sequence_code('RCP');

  insert into public.receipts (
    order_id, user_id, receipt_number, order_code, amount_cents,
    currency, payment_method, status, buyer_name, receipt_snapshot
  )
  values (
    v_order.id,
    v_order.user_id,
    v_receipt_number,
    v_order.order_code,
    v_order.total_cents,
    v_order.currency,
    v_payment_method,
    case when v_order.total_cents = 0 then 'free_non_profit_approved' else 'paid_approved' end,
    v_order.buyer_name,
    jsonb_build_object(
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'buyer_name', v_order.buyer_name,
      'buyer_signature_name', v_order.buyer_signature_name,
      'amount_cents', v_order.total_cents,
      'currency', v_order.currency,
      'payment_method', v_payment_method,
      'paid_at', v_order.paid_at,
      'items', v_lines
    )
  )
  on conflict (order_id) do nothing;

  insert into public.license_agreements (
    order_id, order_item_id, user_id, beat_id, license_tier_code,
    agreement_number, terms_version, terms_snapshot, terms_sha256, buyer_name, status
  )
  select
    ld.order_id,
    ld.order_item_id,
    ld.user_id,
    case when exists (select 1 from public.beats b where b.id = oi.beat_id) then oi.beat_id else null end,
    case
      when lower(ld.license_name) like '%free%' then 'free_non_profit'
      when lower(ld.license_name) like '%exclusive%' then 'exclusive'
      when lower(ld.license_name) like '%unlimited%' then 'unlimited'
      when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
      else 'basic_mp3'
    end,
    public.generate_sequence_code('LIC'),
    ld.terms_version,
    ld.terms_snapshot,
    encode(extensions.digest(convert_to(ld.terms_snapshot, 'UTF8'), 'sha256'), 'hex'),
    ld.buyer_name,
    'approved'
  from public.license_documents ld
  join public.order_items oi on oi.id = ld.order_item_id
  where ld.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  get diagnostics v_agreement_count = row_count;

  -- Exclusive status is applied only after approval. A legacy beat id is
  -- not guessed or converted; the update applies only to current beat rows.
  update public.beats b
  set status = 'sold_exclusive',
      exclusive_sold_at = now(),
      is_featured = false,
      updated_at = now()
  where b.id in (
    select oi.beat_id
    from public.order_items oi
    where oi.order_id = p_order_id
      and lower(oi.license_name) like '%exclusive%'
      and oi.beat_id is not null
  )
  and b.status <> 'sold_exclusive';

  insert into public.notifications(user_id, title, body, kind)
  values (
    v_order.user_id,
    'Your order has been approved',
    'Your WEMABEATZ receipt and licence documents are available in your account.',
    'order'
  );

  insert into public.audit_logs(actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'order.approved',
    'order',
    p_order_id::text,
    jsonb_build_object('order_code', v_order.order_code, 'receipt_issued', true, 'agreements_created', v_agreement_count)
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'status', 'paid',
    'receipt_number', (select r.receipt_number from public.receipts r where r.order_id = p_order_id),
    'agreements_created', v_agreement_count,
    'already_approved', false
  );
end;
$function$;

revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;
-- ---------------------------------------------------------------------------
-- 8. Storage buckets and private access model
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('beat-artwork', 'beat-artwork', true, 8388608, array['image/jpeg','image/png','image/webp']),
  ('beat-stems', 'beat-stems', false, 104857600, array['application/zip','application/x-zip-compressed']),
  ('documents', 'documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

-- Do not add public SELECT policies to master, stem, payment-proof or document
-- buckets. Customers receive short-lived signed URLs from a server-side order-
-- authorization endpoint after approval.

drop policy if exists beat_artwork_public_read on storage.objects;
create policy beat_artwork_public_read
on storage.objects
for select to anon, authenticated
using (bucket_id = 'beat-artwork');

drop policy if exists beat_artwork_admin_insert on storage.objects;
create policy beat_artwork_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_update on storage.objects;
create policy beat_artwork_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()))
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_delete on storage.objects;
create policy beat_artwork_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_stems_admin_insert on storage.objects;
create policy beat_stems_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_update on storage.objects;
create policy beat_stems_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()))
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_delete on storage.objects;
create policy beat_stems_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
create policy documents_owner_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists documents_admin_read on storage.objects;
create policy documents_admin_read
on storage.objects
for select to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_insert on storage.objects;
create policy documents_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_update on storage.objects;
create policy documents_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'documents' and (select public.is_admin()))
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_delete on storage.objects;
create policy documents_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 9. Privileges and schema cache
-- ---------------------------------------------------------------------------

grant select on public.license_tiers to anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant select, insert on public.profile_change_requests to authenticated;
grant select on public.license_agreements, public.receipts, public.beat_events to authenticated;

notify pgrst, 'reload schema';

commit;
 then
          raise exception 'Enter a valid email address';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.email);
      when 'phone' then
        if v_value is not null and char_length(v_value) > 32 then
          raise exception 'Phone number must be 32 characters or fewer';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.phone);
      when 'username' then
        if v_value is not null and v_value !~ '^[A-Za-z0-9_]{3,30}
alter table public.profile_change_requests enable row level security;

drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
create policy profile_change_requests_owner_read
on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
create policy profile_change_requests_owner_insert
on public.profile_change_requests
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
);

drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;
create policy profile_change_requests_admin_manage
on public.profile_change_requests
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop trigger if exists profile_change_requests_set_updated_at on public.profile_change_requests;
create trigger profile_change_requests_set_updated_at
before update on public.profile_change_requests
for each row execute function public.set_updated_at();

grant select, insert on public.profile_change_requests to authenticated;

create or replace function public.approve_profile_change_atomic(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.profile_change_requests%rowtype;
  v_profile public.profiles%rowtype;
  v_value text;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_request
  from public.profile_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Profile change request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Only pending profile change requests can be reviewed';
  end if;

  select * into v_profile from public.profiles where id = v_request.user_id for update;
  if not found then
    raise exception 'Customer profile not found';
  end if;

  if p_approve then
    -- Email changes must still pass Supabase Auth's verified email-change flow.
    -- This RPC intentionally refuses to mutate auth.users or silently desynchronise
    -- an OAuth identity from the account's login email.
    if 'email' = any(v_request.requested_fields) then
      raise exception 'Email changes require the verified Supabase Auth email-change flow; approve other requested fields separately.';
    end if;

    update public.profiles
    set full_name = case when 'full_name' = any(v_request.requested_fields)
                         then coalesce(nullif(btrim(v_request.proposed_values->>'full_name'), ''), full_name)
                         else full_name end,
        phone = case when 'phone' = any(v_request.requested_fields)
                     then nullif(btrim(v_request.proposed_values->>'phone'), '')
                     else phone end,
        username = case when 'username' = any(v_request.requested_fields)
                        then nullif(lower(btrim(v_request.proposed_values->>'username')), '')
                        else username end,
        artist_name = case when 'artist_name' = any(v_request.requested_fields)
                           then nullif(btrim(v_request.proposed_values->>'artist_name'), '')
                           else artist_name end,
        updated_at = now()
    where id = v_request.user_id;

    update public.profile_change_requests
    set status = 'approved',
        review_note = left(coalesce(p_note, ''), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.approved',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'reason', v_request.reason)
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile details updated',
      'Your approved WEMABEATZ profile change has been applied.',
      'account'
    );
  else
    update public.profile_change_requests
    set status = 'rejected',
        review_note = left(coalesce(p_note, 'The request was not approved.'), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.rejected',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'note', left(coalesce(p_note, ''), 2000))
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile change request reviewed',
      'Your WEMABEATZ profile change request was not approved. Contact support if you need assistance.',
      'account'
    );
  end if;

  return jsonb_build_object('request_id', p_request_id, 'status', case when p_approve then 'approved' else 'rejected' end);
end;
$function$;

revoke all on function public.approve_profile_change_atomic(uuid, boolean, text) from public, anon;
grant execute on function public.approve_profile_change_atomic(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Current order_items schema reconciliation
-- ---------------------------------------------------------------------------

-- The deployed order_items table had legacy foreign keys to legacy_orders and
-- legacy_beats and did not contain the columns used by public.create_order().
-- It is empty in the production database at migration authoring time. Refuse to
-- rewire it if legacy purchase rows appear before this migration is applied.
do $migration$
begin
  if exists (select 1 from public.order_items) then
    raise exception 'Cannot reconcile order_items: legacy rows exist. Export and map those rows before applying this migration.';
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_order_id_fkey;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_beat_id_fkey;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_order_id_current_fkey
      foreign key (order_id) references public.orders(id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_beat_id_current_fkey
      foreign key (beat_id) references public.beats(id) on delete restrict;
  end if;
end
$migration$;

alter table public.order_items
  add column if not exists slug text,
  add column if not exists license_code text,
  add column if not exists price_cents integer,
  add column if not exists terms_version text,
  add column if not exists terms_snapshot text,
  add column if not exists created_at timestamptz not null default now();

alter table public.order_items
  alter column price_usd set default 0;

create or replace function public.sync_order_item_price_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.price_cents is not null then
    new.price_usd := new.price_cents::numeric / 100;
  elsif new.price_usd is not null then
    new.price_cents := round(new.price_usd * 100)::integer;
  end if;
  if new.license_code is null and new.license_id is not null then
    select lt.code into new.license_code
    from public.licenses l
    join public.license_templates lt
      on lower(lt.name) = lower(l.name)
    where l.id = new.license_id
    limit 1;
  end if;
  return new;
end;
$function$;

revoke all on function public.sync_order_item_price_fields() from public, anon, authenticated;
drop trigger if exists order_items_sync_price_fields on public.order_items;
create trigger order_items_sync_price_fields
before insert or update on public.order_items
for each row execute function public.sync_order_item_price_fields();

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_price_cents_nonnegative_check'
  ) then
    alter table public.order_items
      add constraint order_items_price_cents_nonnegative_check
      check (price_cents is null or price_cents >= 0);
  end if;
end
$migration$;

create index if not exists order_items_order_current_idx
  on public.order_items (order_id, created_at);
create index if not exists order_items_beat_current_idx
  on public.order_items (beat_id);

-- Extend valid order statuses without removing historic values. Phase 5 will
-- switch the UI and payment lifecycle to the approved manual/free states.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in (
    'pending', 'pending_payment_review', 'awaiting_customer_payment',
    'processing', 'approved', 'auto_approved', 'paid', 'failed',
    'cancelled', 'rejected', 'refunded', 'disputed'
  ));

-- Extend payment provider enum-like constraint but keep Paynow during transition.
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments
  add constraint payments_provider_check
  check (provider in ('paynow','manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual'));

-- ---------------------------------------------------------------------------
-- 4. Configurable licence tiers, accepted agreements and receipts
-- ---------------------------------------------------------------------------

create table if not exists public.license_tiers (
  code text primary key,
  name text not null,
  description text not null default '',
  price_cents integer,
  currency text not null default 'USD',
  auto_approve boolean not null default false,
  is_exclusive boolean not null default false,
  is_active boolean not null default true,
  rights jsonb not null default '{}'::jsonb,
  terms text not null default '',
  version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint license_tiers_price_check
    check (price_cents is null or price_cents >= 0),
  constraint license_tiers_currency_check
    check (currency in ('USD','ZWG')),
  constraint license_tiers_code_check
    check (code in ('free_non_profit','basic_mp3','wav_lease','unlimited','exclusive'))
);

insert into public.license_tiers (
  code, name, description, price_cents, currency, auto_approve,
  is_exclusive, is_active, rights, terms, version
)
values
(
  'free_non_profit',
  'Free Non-Profit',
  'Tagged MP3 or official YouTube promotional use only; non-commercial use and producer credit required.',
  0, 'USD', true, false, true,
  '{"commercial_use":false,"monetization":false,"credit_required":true,"tagged_preview_only":true,"resale":false}'::jsonb,
  'FREE NON-PROFIT LICENCE. Use is limited to non-commercial promotion with the supplied tagged preview or public YouTube preview. Monetisation, standalone file redistribution and Content ID registration are prohibited. Credit Prod.Wemabeatz is required.',
  '2026-12-27-v1'
),
(
  'basic_mp3',
  'Basic MP3 Lease',
  'Non-exclusive commercial MP3 lease based on the current WEMABEATZ Basic licence terms.',
  2999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":false,"stems":false,"resale":false}'::jsonb,
  'BASIC NON-EXCLUSIVE LICENCE. Licensee receives the MP3 file for the named beat, subject to the usage terms accepted at checkout. Producer credit is required: Prod.Wemabeatz. The beat composition and master remain the producer property. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'wav_lease',
  'WAV Lease',
  'Non-exclusive WAV and MP3 lease; pricing is seeded from the current WEMABEATZ Premium template.',
  4999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":true,"stems":false,"resale":false}'::jsonb,
  'WAV NON-EXCLUSIVE LICENCE. Licensee receives the WAV and MP3 where both are supplied for the named beat. The usage limits and permissions recorded in the accepted licence snapshot apply. Producer credit is required: Prod.Wemabeatz. Stems are not included unless specifically listed. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'unlimited',
  'Unlimited Lease',
  'Configurable quote tier; no unapproved price or usage cap is assumed.',
  null, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"stems":true,"usage_limits":"written_agreement_required"}'::jsonb,
  'UNLIMITED LEASE. Availability, price, deliverables, usage limits, stems and permitted exploitation must be specified in a beat-specific written agreement accepted by both parties before payment or delivery.',
  '2026-12-27-v1'
),
(
  'exclusive',
  'Exclusive Rights',
  'Quote on request; requires administrator approval and a separate written rights agreement.',
  null, 'USD', false, true, true,
  '{"exclusive":true,"stems":true,"ownership_assignment":"written_agreement_required","prior_licences_review_required":true}'::jsonb,
  'EXCLUSIVE RIGHTS. Price, rights assignment, prior non-exclusive licences, publishing, master ownership, Content ID, royalty splits and deliverables require an individual written agreement. A request or pending payment does not reserve or transfer the beat.',
  '2026-12-27-v1'
)
on conflict (code) do nothing;

drop trigger if exists license_tiers_set_updated_at on public.license_tiers;
create trigger license_tiers_set_updated_at
before update on public.license_tiers
for each row execute function public.set_updated_at();

alter table public.license_tiers enable row level security;

drop policy if exists license_tiers_public_read on public.license_tiers;
create policy license_tiers_public_read
on public.license_tiers
for select to anon, authenticated
using (is_active = true);

drop policy if exists license_tiers_admin_manage on public.license_tiers;
create policy license_tiers_admin_manage
on public.license_tiers
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.license_tiers to anon, authenticated;
grant insert, update, delete on public.license_tiers to authenticated;

create table if not exists public.license_agreements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  beat_id uuid references public.beats(id) on delete set null,
  license_tier_code text not null references public.license_tiers(code),
  agreement_number text not null unique,
  terms_version text not null,
  terms_snapshot text not null,
  terms_sha256 text not null,
  buyer_name text not null,
  accepted_at timestamptz not null default now(),
  status text not null default 'approved',
  created_at timestamptz not null default now(),
  constraint license_agreements_status_check
    check (status in ('pending','approved','revoked','superseded'))
);

create unique index if not exists license_agreements_order_item_uidx
  on public.license_agreements (order_item_id);
create index if not exists license_agreements_user_created_idx
  on public.license_agreements (user_id, created_at desc);
create index if not exists license_agreements_beat_idx
  on public.license_agreements (beat_id);

alter table public.license_agreements enable row level security;

drop policy if exists license_agreements_owner_read on public.license_agreements;
create policy license_agreements_owner_read
on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists license_agreements_admin_read on public.license_agreements;
create policy license_agreements_admin_read
on public.license_agreements
for select to authenticated
using ((select public.is_admin()));

grant select on public.license_agreements to authenticated;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  receipt_number text not null unique,
  order_code text not null,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency in ('USD','ZWG')),
  payment_method text not null,
  status text not null,
  buyer_name text not null,
  receipt_snapshot jsonb not null,
  document_path text,
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint receipts_status_check
    check (status in ('paid_approved','free_non_profit_approved','refunded','void'))
);

create index if not exists receipts_user_issued_idx
  on public.receipts (user_id, issued_at desc);

alter table public.receipts enable row level security;

drop policy if exists receipts_owner_read on public.receipts;
create policy receipts_owner_read
on public.receipts
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists receipts_admin_read on public.receipts;
create policy receipts_admin_read
on public.receipts
for select to authenticated
using ((select public.is_admin()));

grant select on public.receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Business settings and unique document/order codes
-- ---------------------------------------------------------------------------

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.site_settings (key, value, is_public)
values
  ('business_email', to_jsonb('wemabeatz263@gmail.com'::text), true),
  ('producer_name', to_jsonb('Prod.Wemabeatz'::text), true),
  ('website_url', to_jsonb('https://wemabeatz263.pages.dev'::text), true),
  ('youtube_channel_url', to_jsonb('https://www.youtube.com/@Prod.Wemabeatz263'::text), true),
  ('youtube_channel_handle', to_jsonb('@Prod.Wemabeatz263'::text), true),
  ('instagram_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('tiktok_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('manual_payment_instructions', '{}'::jsonb, false),
  ('terms_version', to_jsonb('2026-12-27-v1'::text), true)
on conflict (key) do nothing;

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
before update on public.site_settings
for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read
on public.site_settings
for select to anon, authenticated
using (is_public = true);

drop policy if exists site_settings_admin_manage on public.site_settings;
create policy site_settings_admin_manage
on public.site_settings
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

create table if not exists public.document_sequences (
  prefix text not null,
  sequence_year integer not null,
  last_value bigint not null default 0,
  primary key (prefix, sequence_year),
  constraint document_sequences_prefix_check
    check (prefix in ('WMZ','RCP','LIC')),
  constraint document_sequences_value_check
    check (last_value >= 0)
);

alter table public.document_sequences enable row level security;
revoke all on public.document_sequences from public, anon, authenticated;

create or replace function public.generate_sequence_code(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_year integer := extract(year from timezone('utc', now()))::integer;
  v_next bigint;
begin
  if p_prefix not in ('WMZ','RCP','LIC') then
    raise exception 'Unsupported document sequence prefix';
  end if;

  insert into public.document_sequences(prefix, sequence_year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, sequence_year)
  do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_next;

  return p_prefix || '-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$function$;

revoke all on function public.generate_sequence_code(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Real, debounced beat telemetry
-- ---------------------------------------------------------------------------

create table if not exists public.beat_events (
  id uuid primary key default gen_random_uuid(),
  beat_id uuid not null references public.beats(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  visitor_id uuid not null,
  event_type text not null,
  event_bucket timestamptz not null,
  created_at timestamptz not null default now(),
  constraint beat_events_type_check
    check (event_type in ('play','stream','download','favorite','share'))
);

create unique index if not exists beat_events_debounce_uidx
  on public.beat_events (beat_id, visitor_id, event_type, event_bucket);
create index if not exists beat_events_beat_type_created_idx
  on public.beat_events (beat_id, event_type, created_at desc);
create index if not exists beat_events_user_created_idx
  on public.beat_events (user_id, created_at desc)
  where user_id is not null;

alter table public.beat_events enable row level security;
revoke all on public.beat_events from public, anon, authenticated;

drop policy if exists beat_events_admin_read on public.beat_events;
create policy beat_events_admin_read
on public.beat_events
for select to authenticated
using ((select public.is_admin()));

grant select on public.beat_events to authenticated;

create or replace function public.record_beat_event(
  p_beat_id uuid,
  p_event_type text,
  p_visitor_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz;
  v_inserted integer;
begin
  if p_event_type not in ('play','stream','download','favorite','share') then
    raise exception 'Unsupported beat event type';
  end if;
  if p_visitor_id is null then
    raise exception 'A visitor token is required';
  end if;
  if not exists (
    select 1 from public.beats
    where id = p_beat_id and status = 'published'
  ) then
    raise exception 'Beat is unavailable';
  end if;

  v_bucket := to_timestamp(floor(extract(epoch from now()) / 10) * 10);

  insert into public.beat_events (beat_id, user_id, visitor_id, event_type, event_bucket)
  values (p_beat_id, (select auth.uid()), p_visitor_id, p_event_type, v_bucket)
  on conflict (beat_id, visitor_id, event_type, event_bucket) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 1 and p_event_type = 'play' then
    update public.beats set play_count = play_count + 1 where id = p_beat_id;
  end if;

  return v_inserted = 1;
end;
$function$;

revoke all on function public.record_beat_event(uuid, text, uuid) from public;
grant execute on function public.record_beat_event(uuid, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Atomic review/approval functions
-- ---------------------------------------------------------------------------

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

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  -- Idempotent retries must not issue additional receipts, agreements,
  -- notifications or audit records.
  if v_order.status = 'paid' then
    select * into v_existing_receipt
    from public.receipts
    where order_id = p_order_id;
    if found then
      return jsonb_build_object(
        'order_id', p_order_id,
        'status', 'paid',
        'receipt_number', v_existing_receipt.receipt_number,
        'agreements_created', (
          select count(*) from public.license_agreements
          where order_id = p_order_id
        ),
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

  -- The existing paid-order trigger issues the immutable ticket and licence
  -- document snapshot. Keep that established production path intact.
  if v_order.status <> 'paid' then
    update public.orders
    set status = 'paid',
        payment_method = v_payment_method,
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = p_order_id
    returning * into v_order;

    select * into v_order from public.orders where id = p_order_id;
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object(
      'title', oi.title,
      'license_name', oi.license_name,
      'price_cents', oi.price_cents,
      'terms_version', oi.terms_version
    ) order by oi.created_at, oi.id),
    '[]'::jsonb
  )
  into v_lines
  from public.order_items oi
  where oi.order_id = p_order_id;

  if jsonb_array_length(v_lines) = 0 then
    raise exception 'Order has no line items; no receipt or licence can be issued';
  end if;

  v_receipt_number := public.generate_sequence_code('RCP');

  insert into public.receipts (
    order_id, user_id, receipt_number, order_code, amount_cents,
    currency, payment_method, status, buyer_name, receipt_snapshot
  )
  values (
    v_order.id,
    v_order.user_id,
    v_receipt_number,
    v_order.order_code,
    v_order.total_cents,
    v_order.currency,
    v_payment_method,
    case when v_order.total_cents = 0 then 'free_non_profit_approved' else 'paid_approved' end,
    v_order.buyer_name,
    jsonb_build_object(
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'buyer_name', v_order.buyer_name,
      'buyer_signature_name', v_order.buyer_signature_name,
      'amount_cents', v_order.total_cents,
      'currency', v_order.currency,
      'payment_method', v_payment_method,
      'paid_at', v_order.paid_at,
      'items', v_lines
    )
  )
  on conflict (order_id) do nothing;

  insert into public.license_agreements (
    order_id, order_item_id, user_id, beat_id, license_tier_code,
    agreement_number, terms_version, terms_snapshot, terms_sha256, buyer_name, status
  )
  select
    ld.order_id,
    ld.order_item_id,
    ld.user_id,
    case when exists (select 1 from public.beats b where b.id = oi.beat_id) then oi.beat_id else null end,
    case
      when lower(ld.license_name) like '%free%' then 'free_non_profit'
      when lower(ld.license_name) like '%exclusive%' then 'exclusive'
      when lower(ld.license_name) like '%unlimited%' then 'unlimited'
      when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
      else 'basic_mp3'
    end,
    public.generate_sequence_code('LIC'),
    ld.terms_version,
    ld.terms_snapshot,
    encode(extensions.digest(convert_to(ld.terms_snapshot, 'UTF8'), 'sha256'), 'hex'),
    ld.buyer_name,
    'approved'
  from public.license_documents ld
  join public.order_items oi on oi.id = ld.order_item_id
  where ld.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  get diagnostics v_agreement_count = row_count;

  -- Exclusive status is applied only after approval. A legacy beat id is
  -- not guessed or converted; the update applies only to current beat rows.
  update public.beats b
  set status = 'sold_exclusive',
      exclusive_sold_at = now(),
      is_featured = false,
      updated_at = now()
  where b.id in (
    select oi.beat_id
    from public.order_items oi
    where oi.order_id = p_order_id
      and lower(oi.license_name) like '%exclusive%'
      and oi.beat_id is not null
  )
  and b.status <> 'sold_exclusive';

  insert into public.notifications(user_id, title, body, kind)
  values (
    v_order.user_id,
    'Your order has been approved',
    'Your WEMABEATZ receipt and licence documents are available in your account.',
    'order'
  );

  insert into public.audit_logs(actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'order.approved',
    'order',
    p_order_id::text,
    jsonb_build_object('order_code', v_order.order_code, 'receipt_issued', true, 'agreements_created', v_agreement_count)
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'status', 'paid',
    'receipt_number', (select r.receipt_number from public.receipts r where r.order_id = p_order_id),
    'agreements_created', v_agreement_count,
    'already_approved', false
  );
end;
$function$;

revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;
-- ---------------------------------------------------------------------------
-- 8. Storage buckets and private access model
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('beat-artwork', 'beat-artwork', true, 8388608, array['image/jpeg','image/png','image/webp']),
  ('beat-stems', 'beat-stems', false, 104857600, array['application/zip','application/x-zip-compressed']),
  ('documents', 'documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

-- Do not add public SELECT policies to master, stem, payment-proof or document
-- buckets. Customers receive short-lived signed URLs from a server-side order-
-- authorization endpoint after approval.

drop policy if exists beat_artwork_public_read on storage.objects;
create policy beat_artwork_public_read
on storage.objects
for select to anon, authenticated
using (bucket_id = 'beat-artwork');

drop policy if exists beat_artwork_admin_insert on storage.objects;
create policy beat_artwork_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_update on storage.objects;
create policy beat_artwork_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()))
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_delete on storage.objects;
create policy beat_artwork_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_stems_admin_insert on storage.objects;
create policy beat_stems_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_update on storage.objects;
create policy beat_stems_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()))
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_delete on storage.objects;
create policy beat_stems_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
create policy documents_owner_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists documents_admin_read on storage.objects;
create policy documents_admin_read
on storage.objects
for select to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_insert on storage.objects;
create policy documents_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_update on storage.objects;
create policy documents_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'documents' and (select public.is_admin()))
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_delete on storage.objects;
create policy documents_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 9. Privileges and schema cache
-- ---------------------------------------------------------------------------

grant select on public.license_tiers to anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant select, insert on public.profile_change_requests to authenticated;
grant select on public.license_agreements, public.receipts, public.beat_events to authenticated;

notify pgrst, 'reload schema';

commit;
 then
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

alter table public.profile_change_requests enable row level security;

drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
create policy profile_change_requests_owner_read
on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
create policy profile_change_requests_owner_insert
on public.profile_change_requests
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
);

drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;
create policy profile_change_requests_admin_manage
on public.profile_change_requests
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop trigger if exists profile_change_requests_set_updated_at on public.profile_change_requests;
create trigger profile_change_requests_set_updated_at
before update on public.profile_change_requests
for each row execute function public.set_updated_at();

grant select, insert on public.profile_change_requests to authenticated;

create or replace function public.approve_profile_change_atomic(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.profile_change_requests%rowtype;
  v_profile public.profiles%rowtype;
  v_value text;
begin
  if not coalesce((select public.is_admin()), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_request
  from public.profile_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Profile change request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Only pending profile change requests can be reviewed';
  end if;

  select * into v_profile from public.profiles where id = v_request.user_id for update;
  if not found then
    raise exception 'Customer profile not found';
  end if;

  if p_approve then
    -- Email changes must still pass Supabase Auth's verified email-change flow.
    -- This RPC intentionally refuses to mutate auth.users or silently desynchronise
    -- an OAuth identity from the account's login email.
    if 'email' = any(v_request.requested_fields) then
      raise exception 'Email changes require the verified Supabase Auth email-change flow; approve other requested fields separately.';
    end if;

    update public.profiles
    set full_name = case when 'full_name' = any(v_request.requested_fields)
                         then coalesce(nullif(btrim(v_request.proposed_values->>'full_name'), ''), full_name)
                         else full_name end,
        phone = case when 'phone' = any(v_request.requested_fields)
                     then nullif(btrim(v_request.proposed_values->>'phone'), '')
                     else phone end,
        username = case when 'username' = any(v_request.requested_fields)
                        then nullif(lower(btrim(v_request.proposed_values->>'username')), '')
                        else username end,
        artist_name = case when 'artist_name' = any(v_request.requested_fields)
                           then nullif(btrim(v_request.proposed_values->>'artist_name'), '')
                           else artist_name end,
        updated_at = now()
    where id = v_request.user_id;

    update public.profile_change_requests
    set status = 'approved',
        review_note = left(coalesce(p_note, ''), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.approved',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'reason', v_request.reason)
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile details updated',
      'Your approved WEMABEATZ profile change has been applied.',
      'account'
    );
  else
    update public.profile_change_requests
    set status = 'rejected',
        review_note = left(coalesce(p_note, 'The request was not approved.'), 2000),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_request_id;

    insert into public.audit_logs(actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'profile.change.rejected',
      'profile',
      v_request.user_id::text,
      jsonb_build_object('request_id', p_request_id, 'fields', v_request.requested_fields, 'note', left(coalesce(p_note, ''), 2000))
    );

    insert into public.notifications(user_id, title, body, kind)
    values (
      v_request.user_id,
      'Profile change request reviewed',
      'Your WEMABEATZ profile change request was not approved. Contact support if you need assistance.',
      'account'
    );
  end if;

  return jsonb_build_object('request_id', p_request_id, 'status', case when p_approve then 'approved' else 'rejected' end);
end;
$function$;

revoke all on function public.approve_profile_change_atomic(uuid, boolean, text) from public, anon;
grant execute on function public.approve_profile_change_atomic(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Current order_items schema reconciliation
-- ---------------------------------------------------------------------------

-- The deployed order_items table had legacy foreign keys to legacy_orders and
-- legacy_beats and did not contain the columns used by public.create_order().
-- It is empty in the production database at migration authoring time. Refuse to
-- rewire it if legacy purchase rows appear before this migration is applied.
do $migration$
begin
  if exists (select 1 from public.order_items) then
    raise exception 'Cannot reconcile order_items: legacy rows exist. Export and map those rows before applying this migration.';
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_order_id_fkey;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_fkey'
  ) then
    alter table public.order_items drop constraint order_items_beat_id_fkey;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_order_id_current_fkey
      foreign key (order_id) references public.orders(id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_current_fkey'
  ) then
    alter table public.order_items
      add constraint order_items_beat_id_current_fkey
      foreign key (beat_id) references public.beats(id) on delete restrict;
  end if;
end
$migration$;

alter table public.order_items
  add column if not exists slug text,
  add column if not exists license_code text,
  add column if not exists price_cents integer,
  add column if not exists terms_version text,
  add column if not exists terms_snapshot text,
  add column if not exists created_at timestamptz not null default now();

alter table public.order_items
  alter column price_usd set default 0;

create or replace function public.sync_order_item_price_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.price_cents is not null then
    new.price_usd := new.price_cents::numeric / 100;
  elsif new.price_usd is not null then
    new.price_cents := round(new.price_usd * 100)::integer;
  end if;
  if new.license_code is null and new.license_id is not null then
    select lt.code into new.license_code
    from public.licenses l
    join public.license_templates lt
      on lower(lt.name) = lower(l.name)
    where l.id = new.license_id
    limit 1;
  end if;
  return new;
end;
$function$;

revoke all on function public.sync_order_item_price_fields() from public, anon, authenticated;
drop trigger if exists order_items_sync_price_fields on public.order_items;
create trigger order_items_sync_price_fields
before insert or update on public.order_items
for each row execute function public.sync_order_item_price_fields();

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_price_cents_nonnegative_check'
  ) then
    alter table public.order_items
      add constraint order_items_price_cents_nonnegative_check
      check (price_cents is null or price_cents >= 0);
  end if;
end
$migration$;

create index if not exists order_items_order_current_idx
  on public.order_items (order_id, created_at);
create index if not exists order_items_beat_current_idx
  on public.order_items (beat_id);

-- Extend valid order statuses without removing historic values. Phase 5 will
-- switch the UI and payment lifecycle to the approved manual/free states.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in (
    'pending', 'pending_payment_review', 'awaiting_customer_payment',
    'processing', 'approved', 'auto_approved', 'paid', 'failed',
    'cancelled', 'rejected', 'refunded', 'disputed'
  ));

-- Extend payment provider enum-like constraint but keep Paynow during transition.
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments
  add constraint payments_provider_check
  check (provider in ('paynow','manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual'));

-- ---------------------------------------------------------------------------
-- 4. Configurable licence tiers, accepted agreements and receipts
-- ---------------------------------------------------------------------------

create table if not exists public.license_tiers (
  code text primary key,
  name text not null,
  description text not null default '',
  price_cents integer,
  currency text not null default 'USD',
  auto_approve boolean not null default false,
  is_exclusive boolean not null default false,
  is_active boolean not null default true,
  rights jsonb not null default '{}'::jsonb,
  terms text not null default '',
  version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint license_tiers_price_check
    check (price_cents is null or price_cents >= 0),
  constraint license_tiers_currency_check
    check (currency in ('USD','ZWG')),
  constraint license_tiers_code_check
    check (code in ('free_non_profit','basic_mp3','wav_lease','unlimited','exclusive'))
);

insert into public.license_tiers (
  code, name, description, price_cents, currency, auto_approve,
  is_exclusive, is_active, rights, terms, version
)
values
(
  'free_non_profit',
  'Free Non-Profit',
  'Tagged MP3 or official YouTube promotional use only; non-commercial use and producer credit required.',
  0, 'USD', true, false, true,
  '{"commercial_use":false,"monetization":false,"credit_required":true,"tagged_preview_only":true,"resale":false}'::jsonb,
  'FREE NON-PROFIT LICENCE. Use is limited to non-commercial promotion with the supplied tagged preview or public YouTube preview. Monetisation, standalone file redistribution and Content ID registration are prohibited. Credit Prod.Wemabeatz is required.',
  '2026-12-27-v1'
),
(
  'basic_mp3',
  'Basic MP3 Lease',
  'Non-exclusive commercial MP3 lease based on the current WEMABEATZ Basic licence terms.',
  2999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":false,"stems":false,"resale":false}'::jsonb,
  'BASIC NON-EXCLUSIVE LICENCE. Licensee receives the MP3 file for the named beat, subject to the usage terms accepted at checkout. Producer credit is required: Prod.Wemabeatz. The beat composition and master remain the producer property. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'wav_lease',
  'WAV Lease',
  'Non-exclusive WAV and MP3 lease; pricing is seeded from the current WEMABEATZ Premium template.',
  4999, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":true,"stems":false,"resale":false}'::jsonb,
  'WAV NON-EXCLUSIVE LICENCE. Licensee receives the WAV and MP3 where both are supplied for the named beat. The usage limits and permissions recorded in the accepted licence snapshot apply. Producer credit is required: Prod.Wemabeatz. Stems are not included unless specifically listed. No standalone redistribution, sublicensing, resale or unauthorised Content ID registration is granted.',
  '2026-12-27-v1'
),
(
  'unlimited',
  'Unlimited Lease',
  'Configurable quote tier; no unapproved price or usage cap is assumed.',
  null, 'USD', false, false, true,
  '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"stems":true,"usage_limits":"written_agreement_required"}'::jsonb,
  'UNLIMITED LEASE. Availability, price, deliverables, usage limits, stems and permitted exploitation must be specified in a beat-specific written agreement accepted by both parties before payment or delivery.',
  '2026-12-27-v1'
),
(
  'exclusive',
  'Exclusive Rights',
  'Quote on request; requires administrator approval and a separate written rights agreement.',
  null, 'USD', false, true, true,
  '{"exclusive":true,"stems":true,"ownership_assignment":"written_agreement_required","prior_licences_review_required":true}'::jsonb,
  'EXCLUSIVE RIGHTS. Price, rights assignment, prior non-exclusive licences, publishing, master ownership, Content ID, royalty splits and deliverables require an individual written agreement. A request or pending payment does not reserve or transfer the beat.',
  '2026-12-27-v1'
)
on conflict (code) do nothing;

drop trigger if exists license_tiers_set_updated_at on public.license_tiers;
create trigger license_tiers_set_updated_at
before update on public.license_tiers
for each row execute function public.set_updated_at();

alter table public.license_tiers enable row level security;

drop policy if exists license_tiers_public_read on public.license_tiers;
create policy license_tiers_public_read
on public.license_tiers
for select to anon, authenticated
using (is_active = true);

drop policy if exists license_tiers_admin_manage on public.license_tiers;
create policy license_tiers_admin_manage
on public.license_tiers
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.license_tiers to anon, authenticated;
grant insert, update, delete on public.license_tiers to authenticated;

create table if not exists public.license_agreements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  order_item_id uuid not null references public.order_items(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  beat_id uuid references public.beats(id) on delete set null,
  license_tier_code text not null references public.license_tiers(code),
  agreement_number text not null unique,
  terms_version text not null,
  terms_snapshot text not null,
  terms_sha256 text not null,
  buyer_name text not null,
  accepted_at timestamptz not null default now(),
  status text not null default 'approved',
  created_at timestamptz not null default now(),
  constraint license_agreements_status_check
    check (status in ('pending','approved','revoked','superseded'))
);

create unique index if not exists license_agreements_order_item_uidx
  on public.license_agreements (order_item_id);
create index if not exists license_agreements_user_created_idx
  on public.license_agreements (user_id, created_at desc);
create index if not exists license_agreements_beat_idx
  on public.license_agreements (beat_id);

alter table public.license_agreements enable row level security;

drop policy if exists license_agreements_owner_read on public.license_agreements;
create policy license_agreements_owner_read
on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists license_agreements_admin_read on public.license_agreements;
create policy license_agreements_admin_read
on public.license_agreements
for select to authenticated
using ((select public.is_admin()));

grant select on public.license_agreements to authenticated;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  receipt_number text not null unique,
  order_code text not null,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency in ('USD','ZWG')),
  payment_method text not null,
  status text not null,
  buyer_name text not null,
  receipt_snapshot jsonb not null,
  document_path text,
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint receipts_status_check
    check (status in ('paid_approved','free_non_profit_approved','refunded','void'))
);

create index if not exists receipts_user_issued_idx
  on public.receipts (user_id, issued_at desc);

alter table public.receipts enable row level security;

drop policy if exists receipts_owner_read on public.receipts;
create policy receipts_owner_read
on public.receipts
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists receipts_admin_read on public.receipts;
create policy receipts_admin_read
on public.receipts
for select to authenticated
using ((select public.is_admin()));

grant select on public.receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Business settings and unique document/order codes
-- ---------------------------------------------------------------------------

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.site_settings (key, value, is_public)
values
  ('business_email', to_jsonb('wemabeatz263@gmail.com'::text), true),
  ('producer_name', to_jsonb('Prod.Wemabeatz'::text), true),
  ('website_url', to_jsonb('https://wemabeatz263.pages.dev'::text), true),
  ('youtube_channel_url', to_jsonb('https://www.youtube.com/@Prod.Wemabeatz263'::text), true),
  ('youtube_channel_handle', to_jsonb('@Prod.Wemabeatz263'::text), true),
  ('instagram_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('tiktok_handle', to_jsonb('@prod.wemabeatz'::text), true),
  ('manual_payment_instructions', '{}'::jsonb, false),
  ('terms_version', to_jsonb('2026-12-27-v1'::text), true)
on conflict (key) do nothing;

drop trigger if exists site_settings_set_updated_at on public.site_settings;
create trigger site_settings_set_updated_at
before update on public.site_settings
for each row execute function public.set_updated_at();

alter table public.site_settings enable row level security;

drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read
on public.site_settings
for select to anon, authenticated
using (is_public = true);

drop policy if exists site_settings_admin_manage on public.site_settings;
create policy site_settings_admin_manage
on public.site_settings
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

create table if not exists public.document_sequences (
  prefix text not null,
  sequence_year integer not null,
  last_value bigint not null default 0,
  primary key (prefix, sequence_year),
  constraint document_sequences_prefix_check
    check (prefix in ('WMZ','RCP','LIC')),
  constraint document_sequences_value_check
    check (last_value >= 0)
);

alter table public.document_sequences enable row level security;
revoke all on public.document_sequences from public, anon, authenticated;

create or replace function public.generate_sequence_code(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_year integer := extract(year from timezone('utc', now()))::integer;
  v_next bigint;
begin
  if p_prefix not in ('WMZ','RCP','LIC') then
    raise exception 'Unsupported document sequence prefix';
  end if;

  insert into public.document_sequences(prefix, sequence_year, last_value)
  values (p_prefix, v_year, 1)
  on conflict (prefix, sequence_year)
  do update set last_value = public.document_sequences.last_value + 1
  returning last_value into v_next;

  return p_prefix || '-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$function$;

revoke all on function public.generate_sequence_code(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Real, debounced beat telemetry
-- ---------------------------------------------------------------------------

create table if not exists public.beat_events (
  id uuid primary key default gen_random_uuid(),
  beat_id uuid not null references public.beats(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  visitor_id uuid not null,
  event_type text not null,
  event_bucket timestamptz not null,
  created_at timestamptz not null default now(),
  constraint beat_events_type_check
    check (event_type in ('play','stream','download','favorite','share'))
);

create unique index if not exists beat_events_debounce_uidx
  on public.beat_events (beat_id, visitor_id, event_type, event_bucket);
create index if not exists beat_events_beat_type_created_idx
  on public.beat_events (beat_id, event_type, created_at desc);
create index if not exists beat_events_user_created_idx
  on public.beat_events (user_id, created_at desc)
  where user_id is not null;

alter table public.beat_events enable row level security;
revoke all on public.beat_events from public, anon, authenticated;

drop policy if exists beat_events_admin_read on public.beat_events;
create policy beat_events_admin_read
on public.beat_events
for select to authenticated
using ((select public.is_admin()));

grant select on public.beat_events to authenticated;

create or replace function public.record_beat_event(
  p_beat_id uuid,
  p_event_type text,
  p_visitor_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz;
  v_inserted integer;
begin
  if p_event_type not in ('play','stream','download','favorite','share') then
    raise exception 'Unsupported beat event type';
  end if;
  if p_visitor_id is null then
    raise exception 'A visitor token is required';
  end if;
  if not exists (
    select 1 from public.beats
    where id = p_beat_id and status = 'published'
  ) then
    raise exception 'Beat is unavailable';
  end if;

  v_bucket := to_timestamp(floor(extract(epoch from now()) / 10) * 10);

  insert into public.beat_events (beat_id, user_id, visitor_id, event_type, event_bucket)
  values (p_beat_id, (select auth.uid()), p_visitor_id, p_event_type, v_bucket)
  on conflict (beat_id, visitor_id, event_type, event_bucket) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 1 and p_event_type = 'play' then
    update public.beats set play_count = play_count + 1 where id = p_beat_id;
  end if;

  return v_inserted = 1;
end;
$function$;

revoke all on function public.record_beat_event(uuid, text, uuid) from public;
grant execute on function public.record_beat_event(uuid, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Atomic review/approval functions
-- ---------------------------------------------------------------------------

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

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  -- Idempotent retries must not issue additional receipts, agreements,
  -- notifications or audit records.
  if v_order.status = 'paid' then
    select * into v_existing_receipt
    from public.receipts
    where order_id = p_order_id;
    if found then
      return jsonb_build_object(
        'order_id', p_order_id,
        'status', 'paid',
        'receipt_number', v_existing_receipt.receipt_number,
        'agreements_created', (
          select count(*) from public.license_agreements
          where order_id = p_order_id
        ),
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

  -- The existing paid-order trigger issues the immutable ticket and licence
  -- document snapshot. Keep that established production path intact.
  if v_order.status <> 'paid' then
    update public.orders
    set status = 'paid',
        payment_method = v_payment_method,
        paid_at = coalesce(paid_at, now()),
        updated_at = now()
    where id = p_order_id
    returning * into v_order;

    select * into v_order from public.orders where id = p_order_id;
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object(
      'title', oi.title,
      'license_name', oi.license_name,
      'price_cents', oi.price_cents,
      'terms_version', oi.terms_version
    ) order by oi.created_at, oi.id),
    '[]'::jsonb
  )
  into v_lines
  from public.order_items oi
  where oi.order_id = p_order_id;

  if jsonb_array_length(v_lines) = 0 then
    raise exception 'Order has no line items; no receipt or licence can be issued';
  end if;

  v_receipt_number := public.generate_sequence_code('RCP');

  insert into public.receipts (
    order_id, user_id, receipt_number, order_code, amount_cents,
    currency, payment_method, status, buyer_name, receipt_snapshot
  )
  values (
    v_order.id,
    v_order.user_id,
    v_receipt_number,
    v_order.order_code,
    v_order.total_cents,
    v_order.currency,
    v_payment_method,
    case when v_order.total_cents = 0 then 'free_non_profit_approved' else 'paid_approved' end,
    v_order.buyer_name,
    jsonb_build_object(
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'buyer_name', v_order.buyer_name,
      'buyer_signature_name', v_order.buyer_signature_name,
      'amount_cents', v_order.total_cents,
      'currency', v_order.currency,
      'payment_method', v_payment_method,
      'paid_at', v_order.paid_at,
      'items', v_lines
    )
  )
  on conflict (order_id) do nothing;

  insert into public.license_agreements (
    order_id, order_item_id, user_id, beat_id, license_tier_code,
    agreement_number, terms_version, terms_snapshot, terms_sha256, buyer_name, status
  )
  select
    ld.order_id,
    ld.order_item_id,
    ld.user_id,
    case when exists (select 1 from public.beats b where b.id = oi.beat_id) then oi.beat_id else null end,
    case
      when lower(ld.license_name) like '%free%' then 'free_non_profit'
      when lower(ld.license_name) like '%exclusive%' then 'exclusive'
      when lower(ld.license_name) like '%unlimited%' then 'unlimited'
      when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
      else 'basic_mp3'
    end,
    public.generate_sequence_code('LIC'),
    ld.terms_version,
    ld.terms_snapshot,
    encode(extensions.digest(convert_to(ld.terms_snapshot, 'UTF8'), 'sha256'), 'hex'),
    ld.buyer_name,
    'approved'
  from public.license_documents ld
  join public.order_items oi on oi.id = ld.order_item_id
  where ld.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  get diagnostics v_agreement_count = row_count;

  -- Exclusive status is applied only after approval. A legacy beat id is
  -- not guessed or converted; the update applies only to current beat rows.
  update public.beats b
  set status = 'sold_exclusive',
      exclusive_sold_at = now(),
      is_featured = false,
      updated_at = now()
  where b.id in (
    select oi.beat_id
    from public.order_items oi
    where oi.order_id = p_order_id
      and lower(oi.license_name) like '%exclusive%'
      and oi.beat_id is not null
  )
  and b.status <> 'sold_exclusive';

  insert into public.notifications(user_id, title, body, kind)
  values (
    v_order.user_id,
    'Your order has been approved',
    'Your WEMABEATZ receipt and licence documents are available in your account.',
    'order'
  );

  insert into public.audit_logs(actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'order.approved',
    'order',
    p_order_id::text,
    jsonb_build_object('order_code', v_order.order_code, 'receipt_issued', true, 'agreements_created', v_agreement_count)
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'status', 'paid',
    'receipt_number', (select r.receipt_number from public.receipts r where r.order_id = p_order_id),
    'agreements_created', v_agreement_count,
    'already_approved', false
  );
end;
$function$;

revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;
-- ---------------------------------------------------------------------------
-- 8. Storage buckets and private access model
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('beat-artwork', 'beat-artwork', true, 8388608, array['image/jpeg','image/png','image/webp']),
  ('beat-stems', 'beat-stems', false, 104857600, array['application/zip','application/x-zip-compressed']),
  ('documents', 'documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

-- Do not add public SELECT policies to master, stem, payment-proof or document
-- buckets. Customers receive short-lived signed URLs from a server-side order-
-- authorization endpoint after approval.

drop policy if exists beat_artwork_public_read on storage.objects;
create policy beat_artwork_public_read
on storage.objects
for select to anon, authenticated
using (bucket_id = 'beat-artwork');

drop policy if exists beat_artwork_admin_insert on storage.objects;
create policy beat_artwork_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_update on storage.objects;
create policy beat_artwork_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()))
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_delete on storage.objects;
create policy beat_artwork_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_stems_admin_insert on storage.objects;
create policy beat_stems_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_update on storage.objects;
create policy beat_stems_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()))
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_delete on storage.objects;
create policy beat_stems_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
create policy documents_owner_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists documents_admin_read on storage.objects;
create policy documents_admin_read
on storage.objects
for select to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_insert on storage.objects;
create policy documents_admin_insert
on storage.objects
for insert to authenticated
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_update on storage.objects;
create policy documents_admin_update
on storage.objects
for update to authenticated
using (bucket_id = 'documents' and (select public.is_admin()))
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_delete on storage.objects;
create policy documents_admin_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 9. Privileges and schema cache
-- ---------------------------------------------------------------------------

grant select on public.license_tiers to anon, authenticated;
grant select on public.site_settings to anon, authenticated;
grant select, insert on public.profile_change_requests to authenticated;
grant select on public.license_agreements, public.receipts, public.beat_events to authenticated;

notify pgrst, 'reload schema';

commit;
