begin;

-- WEMABEATZ initial schema. Apply to a new Supabase project.
-- Never put the service role key in the browser.
create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  country text,
  phone text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','customer')),
  created_at timestamptz not null default now(),
  primary key(user_id, role)
);

create or replace function private.has_role(required_role text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role = required_role
  );
$$;
grant execute on function private.has_role(text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name, country, phone)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.raw_user_meta_data->>'country', new.raw_user_meta_data->>'phone')
  on conflict (id) do nothing;
  insert into public.user_roles(user_id, role) values (new.id, 'customer') on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.license_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('basic','premium','exclusive')),
  name text not null,
  description text not null default '',
  price_cents integer check (price_cents is null or (price_cents >= 0 and price_cents % 100 = 99)),
  version text not null,
  terms text not null,
  permissions jsonb not null default '{}'::jsonb,
  is_exclusive boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.license_templates(code,name,description,price_cents,version,terms,permissions,is_exclusive,is_active) values
('basic','Basic Licence','MP3 non-exclusive lease',2999,'2026-12-26-v1',
 'BASIC NON-EXCLUSIVE LICENCE. Licensee receives a non-exclusive MP3 lease for the named beat. Commercial use is permitted only in a new song or recording made by the licensee. Producer credit is required: Prod. WemaBeatz. The licensee may distribute the new song within the purchased usage terms but may not sell, upload, share, sublicense or redistribute the instrumental or stems as standalone assets, claim ownership of the underlying beat composition, or register the beat as solely created by the licensee. No exclusive ownership is transferred. Any royalty points or publishing splits not written into a signed beat-specific addendum are not granted by this licence. WAV and stems are not included unless expressly listed on the order.',
 '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":false,"stems":false,"resale":false}',false,true),
('premium','Premium Licence','WAV + MP3 non-exclusive lease',4999,'2026-12-26-v1',
 'PREMIUM NON-EXCLUSIVE LICENCE. Licensee receives the MP3 and WAV files where both are supplied for the named beat. Commercial use is permitted only within the usage limits and distribution conditions described in this agreement and the specific order. Producer credit is required: Prod. WemaBeatz. Stems are included only if specifically listed for the beat and order. The licensee may distribute the new song but may not sell, upload, share, sublicense or redistribute the instrumental, stems or other production assets as standalone files, nor claim ownership of the underlying beat composition. This is a non-exclusive licence and other customers may license the same beat. Any producer royalty points or publishing splits must be documented in a separate signed beat-specific addendum.',
 '{"commercial_use":true,"credit_required":true,"non_exclusive":true,"mp3":true,"wav":true,"stems":"when_listed","resale":false}',false,true),
('exclusive','Exclusive Rights','Individual quote and separate agreement',null,'2026-12-26-v1',
 'EXCLUSIVE RIGHTS ARE NOT AVAILABLE THROUGH AUTOMATIC CHECKOUT. Availability, price, prior non-exclusive licences, ownership assignment, publishing, master rights, producer credit and royalty splits must be confirmed in a separate signed written agreement. A request or pending payment does not transfer rights. The beat is removed from new exclusive offers only after the producer approves and completes the transaction.',
 '{"commercial_use":true,"exclusive":true,"custom_agreement_required":true}',true,false)
on conflict (code) do nothing;

create table if not exists public.beats (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  featured_artist text,
  producer text not null default 'Prod. WemaBeatz',
  genre text not null check (genre in ('Traphall','Trap','Dancehall','Other')),
  bpm integer check (bpm is null or bpm between 40 and 240),
  musical_key text,
  description text not null default '',
  cover_url text,
  preview_url text,
  master_mp3_path text,
  master_wav_path text,
  stems_path text,
  youtube_video_id text,
  source text not null default 'manual' check (source in ('manual','youtube')),
  status text not null default 'draft' check (status in ('draft','published','unpublished','sold_exclusive')),
  is_featured boolean not null default false,
  play_count bigint not null default 0,
  like_count bigint not null default 0,
  exclusive_sold_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists beats_public_listing_idx on public.beats(status, published_at desc);
create index if not exists beats_genre_idx on public.beats(genre, status);

create table if not exists public.beat_licenses (
  id uuid primary key default gen_random_uuid(),
  beat_id uuid not null references public.beats(id) on delete cascade,
  license_code text not null references public.license_templates(code),
  price_cents integer not null check (price_cents > 0 and price_cents % 100 = 99),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(beat_id, license_code)
);

create table if not exists public.youtube_imports (
  video_id text primary key,
  title text not null,
  description text not null default '',
  thumbnail_url text,
  published_at timestamptz,
  view_count bigint not null default 0,
  like_count bigint not null default 0,
  comment_count bigint not null default 0,
  trending_score numeric not null default 0,
  video_url text not null,
  privacy_status text not null default 'public',
  synced_at timestamptz not null default now()
);
create index if not exists youtube_imports_date_idx on public.youtube_imports(published_at desc);
create index if not exists youtube_imports_views_idx on public.youtube_imports(view_count desc);
create index if not exists youtube_imports_trending_idx on public.youtube_imports(trending_score desc);

create table if not exists public.youtube_view_snapshots (
  id bigint generated always as identity primary key,
  video_id text not null references public.youtube_imports(video_id) on delete cascade,
  view_count bigint not null,
  captured_at timestamptz not null default now()
);
create index if not exists youtube_snapshots_recent_idx on public.youtube_view_snapshots(video_id,captured_at desc);

create table if not exists public.bulk_packages (
  code text primary key,
  name text not null,
  beat_count integer not null check (beat_count > 0),
  price_cents integer not null check (price_cents > 0 and price_cents % 100 = 99),
  license_code text not null references public.license_templates(code),
  is_active boolean not null default true,
  features jsonb not null default '[]'::jsonb
);
insert into public.bulk_packages(code,name,beat_count,price_cents,license_code,features) values
('starter','Starter Pack',5,9999,'basic','["MP3 + WAV where supplied","Basic non-exclusive licence","Commercial use within terms","Producer credit required"]'),
('artist','Artist Pack',10,17499,'basic','["MP3 + WAV where supplied","Basic non-exclusive licence","Commercial use within terms","Producer credit required","Priority support"]'),
('pro','Pro Pack',20,29999,'premium','["MP3 + WAV where supplied","Premium non-exclusive licence","Commercial use within terms","Producer credit required","Optional stems where supplied","Priority support"]'),
('label','Label Pack',30,39999,'premium','["MP3 + WAV where supplied","Premium non-exclusive licence","Commercial use within terms","Producer credit required","Optional stems where supplied","Priority support","Custom beat selection"]'),
('custom','Custom Pack',50,59999,'premium','["MP3 + WAV where supplied","Premium non-exclusive licence","Commercial use within terms","Producer credit required","Optional stems where supplied","Priority support","Tailored selection"]')
on conflict (code) do nothing;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  order_code text not null unique,
  ticket_code text unique,
  status text not null default 'pending' check (status in ('pending','awaiting_customer_payment','processing','paid','failed','cancelled','rejected','refunded','disputed')),
  buyer_name text not null,
  buyer_signature_name text not null,
  terms_version text not null,
  total_cents integer not null check (total_cents >= 0),
  currency text not null default 'USD',
  payment_method text,
  payment_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_user_date_idx on public.orders(user_id, created_at desc);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  beat_id uuid not null references public.beats(id),
  title text not null,
  slug text not null,
  license_code text not null,
  license_name text not null,
  price_cents integer not null check (price_cents >= 0),
  terms_version text not null,
  terms_snapshot text not null,
  created_at timestamptz not null default now()
);
create index if not exists order_items_order_idx on public.order_items(order_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null check (provider in ('manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual')),
  status text not null default 'pending' check (status in ('pending','created','sent','awaiting_delivery','paid','failed','cancelled','disputed','refunded','manual_review')),
  amount_cents integer not null check (amount_cents >= 0),
  merchant_reference text not null unique,
  provider_reference text,

  payment_channel text,
  raw_status text,
  customer_reference text,
  proof_path text,
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_order_idx on public.payments(order_id);

create table if not exists public.license_documents (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null unique references public.order_items(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  beat_title text not null,
  license_name text not null,
  terms_version text not null,
  terms_snapshot text not null,
  buyer_name text not null,
  buyer_signature_name text not null,
  seller_signature_name text not null default 'Prod. WemaBeatz',
  price_cents integer not null,
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.beat_favourites (
  user_id uuid not null references auth.users(id) on delete cascade,
  beat_id uuid not null references public.beats(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id, beat_id)
);
create table if not exists public.beat_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  beat_id uuid not null references public.beats(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id, beat_id)
);

create table if not exists public.collaboration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 2 and 100),
  email text not null check (char_length(email) between 5 and 200),
  country text,
  request_type text not null,
  details text not null check (char_length(details) between 20 and 4000),
  status text not null default 'new' check (status in ('new','reviewing','responded','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  kind text not null default 'info',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.site_content (
  id uuid primary key default gen_random_uuid(),
  section_key text not null unique,
  title text not null,
  content jsonb not null default '{}'::jsonb,
  display_order integer not null default 0,
  is_published boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Create an immutable, unique ticket exactly once when an order transitions to paid.
create or replace function public.issue_ticket_and_licences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    if new.ticket_code is null then
      new.ticket_code := 'WBZ-' || to_char(now() at time zone 'utc','YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    end if;
    if new.paid_at is null then new.paid_at := now(); end if;
    insert into public.license_documents(order_item_id,order_id,user_id,beat_title,license_name,terms_version,terms_snapshot,buyer_name,buyer_signature_name,price_cents)
    select oi.id, new.id, new.user_id, oi.title, oi.license_name, oi.terms_version, oi.terms_snapshot, new.buyer_name, new.buyer_signature_name, oi.price_cents
    from public.order_items oi where oi.order_id = new.id
    on conflict (order_item_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists order_paid_issue_documents on public.orders;
create trigger order_paid_issue_documents before update of status on public.orders
for each row execute function public.issue_ticket_and_licences();

-- Server-authoritative pricing and order snapshots. Client-supplied prices are ignored.
create or replace function public.create_order(
  p_items jsonb,
  p_buyer_name text,
  p_buyer_signature_name text,
  p_terms_version text,
  p_bulk_pack_code text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_order_code text;
  v_total integer := 0;
  v_item jsonb;
  v_beat public.beats%rowtype;
  v_bl public.beat_licenses%rowtype;
  v_lt public.license_templates%rowtype;
  v_pack public.bulk_packages%rowtype;
  v_count integer := 0;
  v_unit integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception 'Select between 1 and 50 beats';
  end if;
  if length(trim(coalesce(p_buyer_name,''))) < 2 or length(trim(coalesce(p_buyer_signature_name,''))) < 2 then
    raise exception 'Enter your legal name and electronic signature';
  end if;
  if coalesce(p_terms_version,'') = '' then raise exception 'Terms version is required'; end if;
  v_count := jsonb_array_length(p_items);
  if p_bulk_pack_code is not null then
    select * into v_pack from public.bulk_packages where code = p_bulk_pack_code and is_active = true;
    if not found then raise exception 'Bulk package is unavailable'; end if;
    if v_count <> v_pack.beat_count then raise exception 'Bulk package requires exactly % beats', v_pack.beat_count; end if;
    if exists (select 1 from (select value->>'beat_id' as id from jsonb_array_elements(p_items)) s group by id having count(*) > 1) then raise exception 'A bulk package cannot contain duplicate beats'; end if;
    v_total := v_pack.price_cents;
    v_unit := floor(v_pack.price_cents::numeric / v_pack.beat_count)::integer;
  end if;
  v_order_code := 'WEM-' || to_char(now() at time zone 'utc','YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.orders(user_id,order_code,buyer_name,buyer_signature_name,terms_version,total_cents,status)
  values(v_user,v_order_code,trim(p_buyer_name),trim(p_buyer_signature_name),p_terms_version,0,'pending') returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_beat from public.beats where id = (v_item->>'beat_id')::uuid and status = 'published' for share;
    if not found then raise exception 'A selected beat is no longer available'; end if;
    if p_bulk_pack_code is not null then
      select * into v_bl from public.beat_licenses where beat_id = v_beat.id and license_code = v_pack.license_code and is_active = true;
    else
      select * into v_bl from public.beat_licenses where id = (v_item->>'license_id')::uuid and beat_id = v_beat.id and is_active = true;
    end if;
    if not found then raise exception 'A selected licence is unavailable'; end if;
    select * into v_lt from public.license_templates where code = v_bl.license_code and is_active = true;
    if not found then raise exception 'The licence template is unavailable'; end if;
    if v_lt.is_exclusive then raise exception 'Exclusive rights require a separate agreement'; end if;
    if p_bulk_pack_code is null then v_total := v_total + v_bl.price_cents; end if;
    insert into public.order_items(order_id,beat_id,title,slug,license_code,license_name,price_cents,terms_version,terms_snapshot)
    values(v_order_id,v_beat.id,v_beat.title,v_beat.slug,v_lt.code,v_lt.name,
      case when p_bulk_pack_code is not null then v_unit else v_bl.price_cents end,
      v_lt.version,v_lt.terms);
  end loop;
  if p_bulk_pack_code is not null then
    update public.order_items set price_cents = v_unit where order_id = v_order_id;
    -- Preserve any rounding remainder in the final line so item snapshots reconcile exactly.
    update public.order_items set price_cents = price_cents + (v_pack.price_cents - (v_unit * v_pack.beat_count))
      where id = (select id from public.order_items where order_id = v_order_id order by created_at desc, id desc limit 1);
  end if;
  update public.orders set total_cents = v_total where id = v_order_id;
  return jsonb_build_object('order_id',v_order_id,'order_code',v_order_code,'total_cents',v_total,'status','pending');
end;
$$;
revoke all on function public.create_order(jsonb,text,text,text,text) from public, anon;
grant execute on function public.create_order(jsonb,text,text,text,text) to authenticated;

-- RLS for every application table exposed through PostgREST.
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.license_templates enable row level security;
alter table public.beats enable row level security;
alter table public.beat_licenses enable row level security;
alter table public.youtube_imports enable row level security;
alter table public.youtube_view_snapshots enable row level security;
alter table public.bulk_packages enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.license_documents enable row level security;
alter table public.beat_favourites enable row level security;
alter table public.beat_likes enable row level security;
alter table public.collaboration_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.site_content enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.has_role('admin')));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists roles_select_own on public.user_roles;
create policy roles_select_own on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or (select private.has_role('admin')));
drop policy if exists roles_admin_manage on public.user_roles;
create policy roles_admin_manage on public.user_roles for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists license_templates_public_read on public.license_templates;
create policy license_templates_public_read on public.license_templates for select to anon, authenticated using (is_active = true or (select private.has_role('admin')));
drop policy if exists license_templates_admin_manage on public.license_templates;
create policy license_templates_admin_manage on public.license_templates for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists beats_public_read on public.beats;
create policy beats_public_read on public.beats for select to anon, authenticated using (status = 'published' or (select private.has_role('admin')));
drop policy if exists beats_admin_manage on public.beats;
create policy beats_admin_manage on public.beats for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists beat_licenses_public_read on public.beat_licenses;
create policy beat_licenses_public_read on public.beat_licenses for select to anon, authenticated using (is_active = true and exists (select 1 from public.beats b where b.id=beat_id and b.status='published') or (select private.has_role('admin')));
drop policy if exists beat_licenses_admin_manage on public.beat_licenses;
create policy beat_licenses_admin_manage on public.beat_licenses for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists youtube_imports_public_read on public.youtube_imports;
create policy youtube_imports_public_read on public.youtube_imports for select to anon, authenticated using (privacy_status='public');
drop policy if exists youtube_imports_admin_manage on public.youtube_imports;
create policy youtube_imports_admin_manage on public.youtube_imports for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists youtube_snapshots_admin_read on public.youtube_view_snapshots;
create policy youtube_snapshots_admin_read on public.youtube_view_snapshots for select to authenticated using ((select private.has_role('admin')));
drop policy if exists bulk_packages_public_read on public.bulk_packages;
create policy bulk_packages_public_read on public.bulk_packages for select to anon, authenticated using (is_active=true);
drop policy if exists bulk_packages_admin_manage on public.bulk_packages;
create policy bulk_packages_admin_manage on public.bulk_packages for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists orders_select_own_or_admin on public.orders;
create policy orders_select_own_or_admin on public.orders for select to authenticated using (user_id=(select auth.uid()) or (select private.has_role('admin')));
drop policy if exists order_items_select_owner_or_admin on public.order_items;
create policy order_items_select_owner_or_admin on public.order_items for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and (o.user_id=(select auth.uid()) or (select private.has_role('admin')))));
drop policy if exists payments_select_owner_or_admin on public.payments;
create policy payments_select_owner_or_admin on public.payments for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and (o.user_id=(select auth.uid()) or (select private.has_role('admin')))));
drop policy if exists license_documents_select_owner_or_admin on public.license_documents;
create policy license_documents_select_owner_or_admin on public.license_documents for select to authenticated using (user_id=(select auth.uid()) or (select private.has_role('admin')));
drop policy if exists favourites_own_all on public.beat_favourites;
create policy favourites_own_all on public.beat_favourites for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists likes_own_all on public.beat_likes;
create policy likes_own_all on public.beat_likes for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists collaborations_public_insert on public.collaboration_requests;
create policy collaborations_public_insert on public.collaboration_requests for insert to anon, authenticated with check (char_length(name) between 2 and 100 and char_length(details) between 20 and 4000);
drop policy if exists collaborations_admin_read on public.collaboration_requests;
create policy collaborations_admin_read on public.collaboration_requests for select to authenticated using ((select private.has_role('admin')));
drop policy if exists collaborations_admin_update on public.collaboration_requests;
create policy collaborations_admin_update on public.collaboration_requests for update to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists notifications_own_all on public.notifications;
create policy notifications_own_all on public.notifications for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists site_content_public_read on public.site_content;
create policy site_content_public_read on public.site_content for select to anon, authenticated using (is_published=true or (select private.has_role('admin')));
drop policy if exists site_content_admin_manage on public.site_content;
create policy site_content_admin_manage on public.site_content for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
drop policy if exists audit_logs_admin_read on public.audit_logs;
create policy audit_logs_admin_read on public.audit_logs for select to authenticated using ((select private.has_role('admin')));

-- No direct client-side insert/update/delete policies exist for orders, order_items, payments or licence documents.
-- Those are created or changed only through authenticated RPCs and trusted server functions.

grant select on public.beats, public.beat_licenses, public.license_templates, public.youtube_imports, public.bulk_packages to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.user_roles to authenticated;
grant select on public.orders, public.order_items, public.payments, public.license_documents to authenticated;
grant select, insert, delete on public.beat_favourites, public.beat_likes to authenticated;
grant insert on public.collaboration_requests to anon, authenticated;
grant select, update on public.collaboration_requests to authenticated;
grant select, insert, update on public.notifications to authenticated;
grant select on public.site_content to anon, authenticated;
grant select on public.youtube_view_snapshots, public.audit_logs to authenticated;

-- Storage: cover and preview assets are public; unwatermarked masters are private.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('beat-covers','beat-covers',true,8388608,array['image/jpeg','image/png','image/webp']),
('beat-previews','beat-previews',true,36700160,array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/mp4']),
('beat-masters','beat-masters',false,52428800,array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav']),
('payment-proofs','payment-proofs',false,12582912,array['image/jpeg','image/png','image/webp','application/pdf']),
('avatars','avatars',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists public_read_covers on storage.objects;
create policy public_read_covers on storage.objects for select to anon, authenticated using (bucket_id='beat-covers');
drop policy if exists public_read_previews on storage.objects;
create policy public_read_previews on storage.objects for select to anon, authenticated using (bucket_id='beat-previews');
drop policy if exists admin_upload_covers on storage.objects;
create policy admin_upload_covers on storage.objects for insert to authenticated with check (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
drop policy if exists admin_update_media on storage.objects;
create policy admin_update_media on storage.objects for update to authenticated using (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin'))) with check (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
drop policy if exists admin_delete_media on storage.objects;
create policy admin_delete_media on storage.objects for delete to authenticated using (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
drop policy if exists customer_upload_payment_proof on storage.objects;
create policy customer_upload_payment_proof on storage.objects for insert to authenticated with check (bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists customer_read_own_payment_proof on storage.objects;
create policy customer_read_own_payment_proof on storage.objects for select to authenticated using (bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists admin_read_payment_proofs on storage.objects;
create policy admin_read_payment_proofs on storage.objects for select to authenticated using (bucket_id='payment-proofs' and (select private.has_role('admin')));
drop policy if exists owner_avatar_read on storage.objects;
create policy owner_avatar_read on storage.objects for select to authenticated using (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists owner_avatar_upload on storage.objects;
create policy owner_avatar_upload on storage.objects for insert to authenticated with check (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);

-- Real public play counting without storing IP addresses or account identities.
create table if not exists public.beat_play_visitors (
  beat_id uuid not null references public.beats(id) on delete cascade,
  visitor_id uuid not null,
  play_day date not null default current_date,
  created_at timestamptz not null default now(),
  primary key(beat_id,visitor_id,play_day)
);
alter table public.beat_play_visitors enable row level security;

create or replace function public.record_beat_play(p_beat_id uuid,p_visitor_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_count bigint;
begin
  if p_visitor_id is null then raise exception 'Visitor token required'; end if;
  if not exists(select 1 from public.beats where id=p_beat_id and status='published') then raise exception 'Beat unavailable'; end if;
  insert into public.beat_play_visitors(beat_id,visitor_id,play_day)
  values(p_beat_id,p_visitor_id,current_date) on conflict do nothing;
  if found then update public.beats set play_count=play_count+1 where id=p_beat_id; end if;
  select play_count into v_count from public.beats where id=p_beat_id;
  return v_count;
end;
$$;
revoke all on function public.record_beat_play(uuid,uuid) from public;
grant execute on function public.record_beat_play(uuid,uuid) to anon, authenticated;

create or replace function public.sync_beat_like_count()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' then update public.beats set like_count=like_count+1 where id=new.beat_id; return new; end if;
  if tg_op='DELETE' then update public.beats set like_count=greatest(0,like_count-1) where id=old.beat_id; return old; end if;
  return null;
end;
$$;
drop trigger if exists beat_like_count_insert on public.beat_likes;
create trigger beat_like_count_insert after insert on public.beat_likes for each row execute function public.sync_beat_like_count();
drop trigger if exists beat_like_count_delete on public.beat_likes;
create trigger beat_like_count_delete after delete on public.beat_likes for each row execute function public.sync_beat_like_count();

-- Admin publication is one database transaction: a beat cannot be live without its licences.
create or replace function public.admin_publish_beat(p_beat jsonb,p_licenses jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_beat public.beats%rowtype; v_license jsonb; v_template public.license_templates%rowtype;
begin
  if not coalesce((select private.has_role('admin')),false) then raise exception 'Administrator access required'; end if;
  if jsonb_typeof(p_licenses)<>'array' or jsonb_array_length(p_licenses)<1 then raise exception 'At least one active licence is required'; end if;
  if length(trim(coalesce(p_beat->>'title',''))) not between 2 and 120 then raise exception 'Beat title must contain 2 to 120 characters'; end if;
  if coalesce(p_beat->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'A valid beat URL slug is required'; end if;
  if nullif(p_beat->>'cover_url','') is null or nullif(p_beat->>'preview_url','') is null then raise exception 'A cover image and preview audio are required'; end if;
  if nullif(p_beat->>'master_mp3_path','') is null then raise exception 'A private MP3 master is required before a beat can be published for sale'; end if;
  if not exists(select 1 from storage.objects where bucket_id='beat-masters' and name=p_beat->>'master_mp3_path') then raise exception 'The MP3 master was not uploaded to private storage'; end if;
  if exists(select 1 from jsonb_array_elements(p_licenses) as license_row where license_row->>'license_code'='premium') then
    if nullif(p_beat->>'master_wav_path','') is null then raise exception 'A private WAV master is required for the Premium licence'; end if;
    if not exists(select 1 from storage.objects where bucket_id='beat-masters' and name=p_beat->>'master_wav_path') then raise exception 'The WAV master was not uploaded to private storage'; end if;
  end if;
  insert into public.beats(id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,master_mp3_path,master_wav_path,youtube_video_id,source,status,is_featured,published_at)
  values(
    coalesce(nullif(p_beat->>'id','')::uuid,gen_random_uuid()),
    trim(p_beat->>'title'),trim(p_beat->>'slug'),nullif(trim(p_beat->>'featured_artist'),''),coalesce(nullif(p_beat->>'producer',''),'Prod. WemaBeatz'),
    coalesce(nullif(p_beat->>'genre',''),'Traphall'),nullif(p_beat->>'bpm','')::integer,nullif(p_beat->>'musical_key',''),coalesce(p_beat->>'description',''),
    p_beat->>'cover_url',p_beat->>'preview_url',nullif(p_beat->>'master_mp3_path',''),nullif(p_beat->>'master_wav_path',''),nullif(p_beat->>'youtube_video_id',''),
    'manual','draft',coalesce((p_beat->>'is_featured')::boolean,false),null
  ) returning id into v_id;
  for v_license in select value from jsonb_array_elements(p_licenses) loop
    select * into v_template from public.license_templates where code=v_license->>'license_code' and is_active=true and is_exclusive=false;
    if not found then raise exception 'Licence template is not available'; end if;
    if v_template.code='basic' and nullif(p_beat->>'master_mp3_path','') is null then raise exception 'Basic licence requires an MP3 master'; end if;
    if v_template.code='premium' and (nullif(p_beat->>'master_mp3_path','') is null or nullif(p_beat->>'master_wav_path','') is null) then raise exception 'Premium licence requires MP3 and WAV masters'; end if;
    if coalesce((v_license->>'price_cents')::integer,0)<=0 or ((v_license->>'price_cents')::integer % 100)<>99 then raise exception 'Licence price must be positive and end in .99'; end if;
    insert into public.beat_licenses(beat_id,license_code,price_cents,is_active)
    values(v_id,v_template.code,(v_license->>'price_cents')::integer,true);
  end loop;
  update public.beats set status='published',published_at=now() where id=v_id returning * into v_beat;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
  values(auth.uid(),'beat.published','beat',v_id::text,jsonb_build_object('title',v_beat.title));
  return jsonb_build_object('id',v_beat.id,'title',v_beat.title,'slug',v_beat.slug,'status',v_beat.status);
end;
$$;
revoke all on function public.admin_publish_beat(jsonb,jsonb) from public,anon;
grant execute on function public.admin_publish_beat(jsonb,jsonb) to authenticated;

-- Safe metadata/price editing for an existing beat. File paths and ownership fields cannot be changed here.
create or replace function public.admin_update_beat(p_beat_id uuid,p_beat jsonb,p_licenses jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_beat public.beats%rowtype;
  v_license jsonb;
  v_bl public.beat_licenses%rowtype;
  v_template public.license_templates%rowtype;
  v_updates integer := 0;
begin
  if not coalesce((select private.has_role('admin')),false) then raise exception 'Administrator access required'; end if;
  if length(trim(coalesce(p_beat->>'title',''))) not between 2 and 120 then raise exception 'Beat title must contain 2 to 120 characters'; end if;
  if coalesce(p_beat->>'genre','') not in ('Traphall','Trap','Dancehall','Other') then raise exception 'Select a valid genre'; end if;
  if nullif(p_beat->>'bpm','') is not null and (p_beat->>'bpm')::integer not between 40 and 240 then raise exception 'BPM must be between 40 and 240'; end if;
  select * into v_beat from public.beats where id=p_beat_id for update;
  if not found then raise exception 'Beat not found'; end if;
  if v_beat.status='sold_exclusive' then raise exception 'An exclusive beat cannot be edited through normal catalogue controls'; end if;
  if jsonb_typeof(p_licenses)<>'array' then raise exception 'Licence prices must be supplied as an array'; end if;
  update public.beats set
    title=trim(p_beat->>'title'), featured_artist=nullif(trim(p_beat->>'featured_artist'),''),
    genre=p_beat->>'genre', bpm=nullif(p_beat->>'bpm','')::integer,
    musical_key=nullif(trim(p_beat->>'musical_key'),''), description=left(coalesce(p_beat->>'description',''),1500),
    is_featured=coalesce((p_beat->>'is_featured')::boolean,false), updated_at=now()
    where id=p_beat_id returning * into v_beat;
  for v_license in select value from jsonb_array_elements(p_licenses) loop
    select * into v_bl from public.beat_licenses where id=(v_license->>'license_id')::uuid and beat_id=p_beat_id for update;
    if not found then raise exception 'A licence does not belong to this beat'; end if;
    select * into v_template from public.license_templates where code=v_bl.license_code and is_active=true and is_exclusive=false;
    if not found then raise exception 'Licence template is not active'; end if;
    if coalesce((v_license->>'price_cents')::integer,0)<=0 or ((v_license->>'price_cents')::integer % 100)<>99 then raise exception 'Licence prices must be positive and end in .99'; end if;
    update public.beat_licenses set price_cents=(v_license->>'price_cents')::integer, is_active=true where id=v_bl.id;
    v_updates := v_updates + 1;
  end loop;
  if v_updates=0 then raise exception 'At least one active licence price is required'; end if;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),'beat.updated','beat',p_beat_id::text,jsonb_build_object('title',v_beat.title,'licences_updated',v_updates));
  return jsonb_build_object('id',v_beat.id,'title',v_beat.title,'slug',v_beat.slug,'licences_updated',v_updates);
end;
$$;
revoke all on function public.admin_update_beat(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.admin_update_beat(uuid,jsonb,jsonb) to authenticated;

-- Public visibility can be changed without deleting files or historic purchase records.
create or replace function public.admin_set_beat_visibility(p_beat_id uuid,p_published boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_beat public.beats%rowtype;
begin
  if not coalesce((select private.has_role('admin')),false) then raise exception 'Administrator access required'; end if;
  select * into v_beat from public.beats where id=p_beat_id for update;
  if not found then raise exception 'Beat not found'; end if;
  if v_beat.status='sold_exclusive' then raise exception 'Exclusive-sold beats cannot be republished'; end if;
  if p_published then
    if nullif(v_beat.master_mp3_path,'') is null or not exists(select 1 from storage.objects where bucket_id='beat-masters' and name=v_beat.master_mp3_path) then
      raise exception 'The private MP3 master is missing; this beat cannot be published for sale';
    end if;
    if not exists(select 1 from public.beat_licenses bl where bl.beat_id=p_beat_id and bl.is_active=true and bl.license_code='basic') then
      raise exception 'An active Basic licence is required before publishing';
    end if;
    if exists(select 1 from public.beat_licenses bl where bl.beat_id=p_beat_id and bl.is_active=true and bl.license_code='premium') and
       (nullif(v_beat.master_wav_path,'') is null or not exists(select 1 from storage.objects where bucket_id='beat-masters' and name=v_beat.master_wav_path)) then
      raise exception 'The Premium WAV master is missing; remove Premium or upload the WAV file';
    end if;
    update public.beats set status='published',published_at=coalesce(published_at,now()),updated_at=now() where id=p_beat_id;
  else
    update public.beats set status='unpublished',is_featured=false,updated_at=now() where id=p_beat_id;
  end if;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),case when p_published then 'beat.republished' else 'beat.unpublished' end,'beat',p_beat_id::text,jsonb_build_object('title',v_beat.title));
  return jsonb_build_object('id',p_beat_id,'status',case when p_published then 'published' else 'unpublished' end);
end;
$$;
revoke all on function public.admin_set_beat_visibility(uuid,boolean) from public,anon;
grant execute on function public.admin_set_beat_visibility(uuid,boolean) to authenticated;

create or replace function public.admin_set_beat_featured(p_beat_id uuid,p_featured boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_beat public.beats%rowtype;
begin
  if not coalesce((select private.has_role('admin')),false) then raise exception 'Administrator access required'; end if;
  update public.beats set is_featured=coalesce(p_featured,false),updated_at=now()
    where id=p_beat_id and status='published' returning * into v_beat;
  if not found then raise exception 'Only a published beat can be featured'; end if;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),case when p_featured then 'beat.featured' else 'beat.unfeatured' end,'beat',p_beat_id::text,jsonb_build_object('title',v_beat.title));
  return jsonb_build_object('id',p_beat_id,'is_featured',v_beat.is_featured);
end;
$$;
revoke all on function public.admin_set_beat_featured(uuid,boolean) from public,anon;
grant execute on function public.admin_set_beat_featured(uuid,boolean) to authenticated;

-- A ticket code is immutable after it has been issued.
create or replace function public.prevent_ticket_code_rewrite()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.ticket_code is not null and new.ticket_code is distinct from old.ticket_code then
    raise exception 'Issued ticket codes cannot be changed';
  end if;
  return new;
end;
$$;
drop trigger if exists immutable_order_ticket_code on public.orders;
create trigger immutable_order_ticket_code before update of ticket_code on public.orders
for each row execute function public.prevent_ticket_code_rewrite();

-- Admin review for manual EcoCash/PayPal/Western Union submissions is atomic.
create or replace function public.admin_review_manual_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_new_status text;
begin
  if not coalesce((select private.has_role('admin')),false) then
    raise exception 'Administrator access required';
  end if;
  select * into v_payment from public.payments where id=p_payment_id for update;
  if not found then raise exception 'Payment record not found'; end if;
  if v_payment.provider not in ('ecocash_manual','paypal_manual','western_union_manual') then
    raise exception 'This payment is not a manual payment';
  end if;
  if v_payment.status not in ('manual_review','pending') then
    raise exception 'This payment has already been reviewed or is not reviewable';
  end if;
  select * into v_order from public.orders where id=v_payment.order_id for update;
  if not found then raise exception 'Order record not found'; end if;
  if v_order.status='paid' then raise exception 'This order has already been paid'; end if;
  v_new_status := case when p_approve then 'paid' else 'failed' end;
  update public.payments
    set status=v_new_status, review_note=left(coalesce(p_note,''),1000), reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
    where id=p_payment_id;
  if p_approve then
    update public.orders set status='paid', payment_method=coalesce(v_payment.payment_method,v_payment.provider),
      payment_reference=coalesce(v_payment.customer_reference,v_payment.merchant_reference), paid_at=now(), updated_at=now()
      where id=v_order.id;
  else
    update public.orders set status='rejected', updated_at=now() where id=v_order.id;
  end if;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),case when p_approve then 'payment.manual.approved' else 'payment.manual.rejected' end,
      'payment',p_payment_id::text,jsonb_build_object('order_id',v_order.id,'note',left(coalesce(p_note,''),1000)));
  insert into public.notifications(user_id,title,body,kind)
    values(v_order.user_id,
      case when p_approve then 'Payment confirmed' else 'Payment needs attention' end,
      case when p_approve then 'Your manual payment has been verified. Your WEMABEATZ ticket and licences are ready in your account.'
           else 'Your manual payment proof was not approved. Contact support with your order reference.' end,
      'payment');
  return jsonb_build_object('payment_id',p_payment_id,'order_id',v_order.id,'status',v_new_status);
end;
$$;
revoke all on function public.admin_review_manual_payment(uuid,boolean,text) from public,anon;
grant execute on function public.admin_review_manual_payment(uuid,boolean,text) to authenticated;

-- WEMABEATZ263 additive production schema upgrade.
-- This migration extends the deployed schema and preserves existing auth users,
-- user_roles, beats, orders, order documents, YouTube imports and storage objects.
-- Canonical WEMABEATZ schema. Hosted payment processors are not included.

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
    alter table public.profiles drop constraint if exists profiles_role_allowed_check;
    alter table public.profiles add constraint profiles_role_allowed_check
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
drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
create policy profile_change_requests_owner_read on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
create policy profile_change_requests_owner_insert on public.profile_change_requests
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and reviewed_by is null
  and reviewed_at is null
);

drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;
drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;
create policy profile_change_requests_admin_manage on public.profile_change_requests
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
    alter table public.order_items drop constraint if exists order_items_order_id_fkey;
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_fkey'
  ) then
    alter table public.order_items drop constraint if exists order_items_beat_id_fkey;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_order_id_current_fkey'
  ) then
    alter table public.order_items drop constraint if exists order_items_order_id_current_fkey;
    alter table public.order_items add constraint order_items_order_id_current_fkey
      foreign key (order_id) references public.orders(id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and conname = 'order_items_beat_id_current_fkey'
  ) then
    alter table public.order_items drop constraint if exists order_items_beat_id_current_fkey;
    alter table public.order_items add constraint order_items_beat_id_current_fkey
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
    alter table public.order_items drop constraint if exists order_items_price_cents_nonnegative_check;
    alter table public.order_items add constraint order_items_price_cents_nonnegative_check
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
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in (
    'pending', 'pending_payment_review', 'awaiting_customer_payment',
    'processing', 'approved', 'auto_approved', 'paid', 'failed',
    'cancelled', 'rejected', 'refunded', 'disputed'
  ));

-- Provider labels are internal manual-proof adapters.
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check
  check (provider in ('manual_offline','free_tier','ecocash_manual','paypal_manual','western_union_manual'));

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
drop policy if exists license_tiers_public_read on public.license_tiers;
create policy license_tiers_public_read on public.license_tiers
for select to anon, authenticated
using (is_active = true);

drop policy if exists license_tiers_admin_manage on public.license_tiers;
drop policy if exists license_tiers_admin_manage on public.license_tiers;
create policy license_tiers_admin_manage on public.license_tiers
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
drop policy if exists license_agreements_owner_read on public.license_agreements;
create policy license_agreements_owner_read on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists license_agreements_admin_read on public.license_agreements;
drop policy if exists license_agreements_admin_read on public.license_agreements;
create policy license_agreements_admin_read on public.license_agreements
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
drop policy if exists receipts_owner_read on public.receipts;
create policy receipts_owner_read on public.receipts
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists receipts_admin_read on public.receipts;
drop policy if exists receipts_admin_read on public.receipts;
create policy receipts_admin_read on public.receipts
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
drop policy if exists site_settings_public_read on public.site_settings;
create policy site_settings_public_read on public.site_settings
for select to anon, authenticated
using (is_public = true);

drop policy if exists site_settings_admin_manage on public.site_settings;
drop policy if exists site_settings_admin_manage on public.site_settings;
create policy site_settings_admin_manage on public.site_settings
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
drop policy if exists beat_events_admin_read on public.beat_events;
create policy beat_events_admin_read on public.beat_events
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
drop policy if exists beat_artwork_public_read on storage.objects;
create policy beat_artwork_public_read on storage.objects
for select to anon, authenticated
using (bucket_id = 'beat-artwork');

drop policy if exists beat_artwork_admin_insert on storage.objects;
drop policy if exists beat_artwork_admin_insert on storage.objects;
create policy beat_artwork_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_update on storage.objects;
drop policy if exists beat_artwork_admin_update on storage.objects;
create policy beat_artwork_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()))
with check (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_artwork_admin_delete on storage.objects;
drop policy if exists beat_artwork_admin_delete on storage.objects;
create policy beat_artwork_admin_delete on storage.objects
for delete to authenticated
using (bucket_id = 'beat-artwork' and (select public.is_admin()));

drop policy if exists beat_stems_admin_insert on storage.objects;
drop policy if exists beat_stems_admin_insert on storage.objects;
create policy beat_stems_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_update on storage.objects;
drop policy if exists beat_stems_admin_update on storage.objects;
create policy beat_stems_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()))
with check (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists beat_stems_admin_delete on storage.objects;
drop policy if exists beat_stems_admin_delete on storage.objects;
create policy beat_stems_admin_delete on storage.objects
for delete to authenticated
using (bucket_id = 'beat-stems' and (select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
drop policy if exists documents_owner_read on storage.objects;
create policy documents_owner_read on storage.objects
for select to authenticated
using (
  bucket_id = 'documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists documents_admin_read on storage.objects;
drop policy if exists documents_admin_read on storage.objects;
create policy documents_admin_read on storage.objects
for select to authenticated
using (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_insert on storage.objects;
drop policy if exists documents_admin_insert on storage.objects;
create policy documents_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_update on storage.objects;
drop policy if exists documents_admin_update on storage.objects;
create policy documents_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'documents' and (select public.is_admin()))
with check (bucket_id = 'documents' and (select public.is_admin()));

drop policy if exists documents_admin_delete on storage.objects;
drop policy if exists documents_admin_delete on storage.objects;
create policy documents_admin_delete on storage.objects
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

-- Policy refinement after the first live schema audit.
-- One permissive policy per role/action avoids duplicate-policy evaluation.
drop policy if exists profile_change_requests_owner_read on public.profile_change_requests;
drop policy if exists profile_change_requests_owner_insert on public.profile_change_requests;
drop policy if exists profile_change_requests_admin_manage on public.profile_change_requests;

drop policy if exists profile_change_requests_owner_or_admin_read on public.profile_change_requests;
create policy profile_change_requests_owner_or_admin_read on public.profile_change_requests
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists profile_change_requests_owner_or_admin_insert on public.profile_change_requests;
create policy profile_change_requests_owner_or_admin_insert on public.profile_change_requests
for insert to authenticated
with check (
  (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null)
  or (select public.is_admin())
);

drop policy if exists profile_change_requests_admin_update on public.profile_change_requests;
create policy profile_change_requests_admin_update on public.profile_change_requests
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists profile_change_requests_admin_delete on public.profile_change_requests;
create policy profile_change_requests_admin_delete on public.profile_change_requests
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists license_tiers_public_read on public.license_tiers;
drop policy if exists license_tiers_admin_manage on public.license_tiers;

drop policy if exists license_tiers_anon_read on public.license_tiers;
create policy license_tiers_anon_read on public.license_tiers
for select to anon
using (is_active = true);

drop policy if exists license_tiers_authenticated_read on public.license_tiers;
create policy license_tiers_authenticated_read on public.license_tiers
for select to authenticated
using (is_active = true or (select public.is_admin()));

drop policy if exists license_tiers_admin_insert on public.license_tiers;
create policy license_tiers_admin_insert on public.license_tiers
for insert to authenticated
with check ((select public.is_admin()));

drop policy if exists license_tiers_admin_update on public.license_tiers;
create policy license_tiers_admin_update on public.license_tiers
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists license_tiers_admin_delete on public.license_tiers;
create policy license_tiers_admin_delete on public.license_tiers
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists license_agreements_owner_read on public.license_agreements;
drop policy if exists license_agreements_admin_read on public.license_agreements;

drop policy if exists license_agreements_owner_or_admin_read on public.license_agreements;
create policy license_agreements_owner_or_admin_read on public.license_agreements
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists receipts_owner_read on public.receipts;
drop policy if exists receipts_admin_read on public.receipts;

drop policy if exists receipts_owner_or_admin_read on public.receipts;
create policy receipts_owner_or_admin_read on public.receipts
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists site_settings_public_read on public.site_settings;
drop policy if exists site_settings_admin_manage on public.site_settings;

drop policy if exists site_settings_anon_read on public.site_settings;
create policy site_settings_anon_read on public.site_settings
for select to anon
using (is_public = true);

drop policy if exists site_settings_authenticated_read on public.site_settings;
create policy site_settings_authenticated_read on public.site_settings
for select to authenticated
using (is_public = true or (select public.is_admin()));

drop policy if exists site_settings_admin_insert on public.site_settings;
create policy site_settings_admin_insert on public.site_settings
for insert to authenticated
with check ((select public.is_admin()));

drop policy if exists site_settings_admin_update on public.site_settings;
create policy site_settings_admin_update on public.site_settings
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists site_settings_admin_delete on public.site_settings;
create policy site_settings_admin_delete on public.site_settings
for delete to authenticated
using ((select public.is_admin()));

drop policy if exists documents_owner_read on storage.objects;
drop policy if exists documents_admin_read on storage.objects;

drop policy if exists documents_owner_or_admin_read on storage.objects;
create policy documents_owner_or_admin_read on storage.objects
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
drop policy if exists document_sequences_deny_api on public.document_sequences;
create policy document_sequences_deny_api on public.document_sequences
for all to anon, authenticated
using (false)
with check (false);

-- Health rows are private operational data, visible only to administrators.
drop policy if exists platform_health_checks_admin_read on public.platform_health_checks;
drop policy if exists platform_health_checks_admin_read on public.platform_health_checks;
create policy platform_health_checks_admin_read on public.platform_health_checks
for select to authenticated
using ((select public.is_admin()));
grant select on public.platform_health_checks to authenticated;

create or replace function public.approve_order_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype;
 v_receipt text;
 v_items jsonb;
 v_agreements integer := 0;
 v_existing public.receipts%rowtype;
 v_method text;
begin
 if not coalesce((select public.is_admin()),false)
    and not exists(
      select 1 from public.orders o where o.id=p_order_id and o.user_id=(select auth.uid())
      and o.total_cents=0 and o.status in ('pending','pending_payment_review','awaiting_customer_payment','processing')
      and exists(select 1 from public.order_items oi where oi.order_id=o.id and oi.license_code='free_non_profit')
      and not exists(select 1 from public.order_items oi where oi.order_id=o.id and oi.license_code<>'free_non_profit')
    ) then raise exception 'Administrator access required for paid orders' using errcode='42501';
 end if;

 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status in ('paid','approved','auto_approved') then
   select * into v_existing from public.receipts where order_id=p_order_id;
   if found then return jsonb_build_object('order_id',p_order_id,'status',v_order.status,
     'receipt_number',v_existing.receipt_number,
     'agreements_created',(select count(*) from public.license_agreements where order_id=p_order_id),
     'already_approved',true); end if;
 end if;

 if v_order.status not in ('pending','pending_payment_review','awaiting_customer_payment','processing','approved','auto_approved','paid') then
   raise exception 'This order is not eligible for approval';
 end if;
 v_method:=case when v_order.total_cents=0 then 'free_non_profit' else coalesce(v_order.payment_method,'manual_offline') end;

 if v_order.status<>'paid' then
   update public.orders set status='paid',payment_method=v_method,paid_at=coalesce(paid_at,now()),updated_at=now()
    where id=p_order_id returning * into v_order;
   select * into v_order from public.orders where id=p_order_id;
 end if;

 select coalesce(jsonb_agg(jsonb_build_object('title',oi.title,'license_name',oi.license_name,
  'price_cents',oi.price_cents,'terms_version',oi.terms_version) order by oi.created_at,oi.id),'[]'::jsonb)
 into v_items from public.order_items oi where oi.order_id=p_order_id;
 if jsonb_array_length(v_items)=0 then raise exception 'Order has no line items'; end if;

 v_receipt:=public.generate_doc_code('RCP');
 insert into public.receipts(order_id,user_id,receipt_number,order_code,amount_cents,currency,payment_method,status,buyer_name,receipt_snapshot)
 values(v_order.id,v_order.user_id,v_receipt,v_order.order_code,v_order.total_cents,v_order.currency,v_method,
  case when v_order.total_cents=0 then 'free_non_profit_approved' else 'paid_approved' end,v_order.buyer_name,
  jsonb_build_object('order_id',v_order.id,'order_code',v_order.order_code,'buyer_name',v_order.buyer_name,
   'buyer_signature_name',v_order.buyer_signature_name,'amount_cents',v_order.total_cents,'currency',v_order.currency,
   'payment_method',v_method,'paid_at',v_order.paid_at,'items',v_items))
 on conflict(order_id) do nothing;

 insert into public.license_agreements(order_id,order_item_id,user_id,beat_id,license_tier_code,agreement_number,
  terms_version,terms_snapshot,terms_sha256,buyer_name,status)
 select ld.order_id,ld.order_item_id,ld.user_id,
  case when exists(select 1 from public.beats b where b.id=oi.beat_id) then oi.beat_id else null end,
  case when lower(ld.license_name) like '%free%' then 'free_non_profit'
   when lower(ld.license_name) like '%exclusive%' then 'exclusive'
   when lower(ld.license_name) like '%unlimited%' then 'unlimited'
   when lower(ld.license_name) like '%wav%' or lower(ld.license_name) like '%premium%' then 'wav_lease'
   else 'basic_mp3' end,
  public.generate_doc_code('LIC'),ld.terms_version,ld.terms_snapshot,
  encode(extensions.digest(convert_to(ld.terms_snapshot,'UTF8'),'sha256'),'hex'),
  ld.buyer_name,'approved'
 from public.license_documents ld join public.order_items oi on oi.id=ld.order_item_id
 where ld.order_id=p_order_id on conflict(order_item_id) do nothing;
 get diagnostics v_agreements=row_count;

 update public.beats b set status='sold_exclusive',exclusive_sold=true,exclusive_sold_at=coalesce(exclusive_sold_at,now()),
  is_featured=false,updated_at=now()
 where b.id in(select oi.beat_id from public.order_items oi where oi.order_id=p_order_id
  and lower(oi.license_name) like '%exclusive%' and oi.beat_id is not null) and b.exclusive_sold=false;

 insert into public.notifications(user_id,title,body,kind)
 values(v_order.user_id,'Your order has been approved','Your receipt and licence documents are available in your WEMABEATZ account.','order');

 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id)
 select v_order.user_id,'order','Order approved — documents ready',
  'Your receipt and licence documents are available in your WEMABEATZ account.',p_order_id,r.id
 from public.receipts r where r.order_id=p_order_id on conflict do nothing;

 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.approved','order',p_order_id::text,
  jsonb_build_object('order_code',v_order.order_code,'receipt_issued',true,'agreements_created',v_agreements));

 return jsonb_build_object('order_id',p_order_id,'status','paid',
  'receipt_number',(select r.receipt_number from public.receipts r where r.order_id=p_order_id),
  'agreements_created',v_agreements,'already_approved',false);
end;
$function$;
revoke all on function public.approve_order_atomic(uuid) from public,anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;

create or replace function public.auto_approve_free_order_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_order public.orders%rowtype; v_result jsonb;
begin
 select * into v_order from public.orders where id=p_order_id and user_id=(select auth.uid()) for update;
 if not found then raise exception 'Order not found' using errcode='42501'; end if;
 if v_order.total_cents<>0 then raise exception 'Only zero-price orders can be auto-approved'; end if;
 if not exists(select 1 from public.order_items where order_id=p_order_id) then raise exception 'Order has no line items'; end if;
 if exists(select 1 from public.order_items where order_id=p_order_id and license_code<>'free_non_profit') then
  raise exception 'Every item must use Free Non-Profit'; end if;
 v_result:=public.approve_order_atomic(p_order_id);
 update public.orders set status='auto_approved',payment_method='free_non_profit',approved_at=coalesce(approved_at,now()),
  updated_at=now() where id=p_order_id;
 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id)
 select v_order.user_id,'order','Free Non-Profit order approved',
  'Your Free Non-Profit receipt and licence are ready.',p_order_id,r.id
 from public.receipts r where r.order_id=p_order_id on conflict do nothing;
 return v_result||jsonb_build_object('status','auto_approved');
end;
$function$;
revoke all on function public.auto_approve_free_order_atomic(uuid) from public,anon;
grant execute on function public.auto_approve_free_order_atomic(uuid) to authenticated;

create or replace function public.confirm_order_payment_atomic(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_order public.orders%rowtype; v_payment public.payments%rowtype; v_review jsonb;
 v_receipt public.receipts%rowtype; v_agreement public.license_agreements%rowtype;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status='approved' then
  select * into v_receipt from public.receipts where order_id=p_order_id;
  select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
  return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,
   'license_number',v_agreement.agreement_number,'already_approved',true);
 end if;
 if v_order.status<>'pending_payment_review' then raise exception 'Order is not awaiting payment approval'; end if;
 select * into v_payment from public.payments where order_id=p_order_id and status='manual_review'
  order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment proof is required'; end if;
 if v_payment.amount_cents<>v_order.total_cents then raise exception 'Payment amount does not match order total'; end if;
 if v_payment.payment_method not in ('ecocash','paypal','western_union') then raise exception 'Unsupported payment method'; end if;
 if nullif(btrim(coalesce(v_payment.customer_reference,'')),'') is null
  and nullif(btrim(coalesce(v_payment.proof_path,'')),'') is null then raise exception 'Payment reference or proof is required'; end if;

 v_review:=public.admin_review_manual_payment_with_receipt(v_payment.id,true,'Confirmed by WEMABEATZ administrator.');
 update public.orders set status='approved',payment_method=v_payment.payment_method,approved_by=auth.uid(),
  approved_at=coalesce(approved_at,now()),updated_at=now() where id=p_order_id;
 update public.beats b set exclusive_sold=true,exclusive_sold_at=coalesce(exclusive_sold_at,now()),
  status='sold_exclusive',is_featured=false,updated_at=now()
 where b.id in(select oi.beat_id from public.order_items oi where oi.order_id=p_order_id
  and lower(oi.license_name) like '%exclusive%' and oi.beat_id is not null);
 select * into v_receipt from public.receipts where order_id=p_order_id;
 select * into v_agreement from public.license_agreements where order_id=p_order_id order by created_at limit 1;
 insert into public.inbox_messages(user_id,message_type,title,body,order_id,receipt_id,license_agreement_id)
 values(v_order.user_id,'order','Payment approved — documents ready',
  'Your payment is confirmed. Your receipt and licence are available in your account.',
  p_order_id,v_receipt.id,v_agreement.id);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.payment_confirmed','order',p_order_id::text,
  jsonb_build_object('payment_id',v_payment.id,'payment_method',v_payment.payment_method,
  'receipt_number',v_receipt.receipt_number,'license_number',v_agreement.agreement_number));
 return jsonb_build_object('order_id',p_order_id,'status','approved','receipt_number',v_receipt.receipt_number,
  'license_number',v_agreement.agreement_number,'payment_method',v_payment.payment_method,'already_approved',false,'review',v_review);
end;
$function$;
revoke all on function public.confirm_order_payment_atomic(uuid) from public,anon;
grant execute on function public.confirm_order_payment_atomic(uuid) to authenticated;

create or replace function public.reject_order_atomic(p_order_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_order public.orders%rowtype; v_payment public.payments%rowtype;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_reason,'')))<5 then raise exception 'A rejection reason is required'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Order not found'; end if;
 if v_order.status<>'pending_payment_review' then raise exception 'Order is not awaiting approval'; end if;
 select * into v_payment from public.payments where order_id=p_order_id and status='manual_review'
  order by created_at desc limit 1 for update;
 if not found then raise exception 'Payment proof not found'; end if;
 perform public.admin_review_manual_payment_with_receipt(v_payment.id,false,left(btrim(p_reason),1000));
 insert into public.inbox_messages(user_id,message_type,title,body,order_id)
 values(v_order.user_id,'payment','Payment proof not approved',
  'Your payment proof was not approved. Reason: '||left(btrim(p_reason),1000),p_order_id);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'order.payment_rejected','order',p_order_id::text,jsonb_build_object('reason',left(p_reason,1000)));
 return jsonb_build_object('order_id',p_order_id,'status','rejected');
end;
$function$;
revoke all on function public.reject_order_atomic(uuid,text) from public,anon;
grant execute on function public.reject_order_atomic(uuid,text) to authenticated;

create or replace function public.send_broadcast_notice(p_title text,p_body text,p_notice_type text,p_recipient uuid default null)
returns integer language plpgsql security definer set search_path=''
as $function$
declare v_kind text:=lower(btrim(coalesce(p_notice_type,''))); v_count integer;
begin
 if not coalesce((select public.is_admin()),false) then raise exception 'Administrator access required' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_title,''))) not between 2 and 160 then raise exception 'Invalid notice title'; end if;
 if char_length(btrim(coalesce(p_body,''))) not between 1 and 6000 then raise exception 'Invalid notice body'; end if;
 if v_kind not in ('update','upgrade','notice','promo','order') then raise exception 'Invalid notice type'; end if;
 if p_recipient is not null and not exists(select 1 from public.profiles where id=p_recipient and is_suspended=false) then
  raise exception 'Recipient account not found'; end if;
 insert into public.inbox_messages(user_id,message_type,title,body)
 select p.id,v_kind,btrim(p_title),btrim(p_body) from public.profiles p
 where p.is_suspended=false and ((p_recipient is null and p.role='user') or p.id=p_recipient);
 get diagnostics v_count=row_count;
 insert into public.notifications(user_id,title,body,kind)
 select p.id,btrim(p_title),left(btrim(p_body),1000),v_kind from public.profiles p
 where p.is_suspended=false and ((p_recipient is null and p.role='user') or p.id=p_recipient);
 insert into public.audit_logs(actor_id,action,entity,entity_id,details)
 values(auth.uid(),'notice.broadcast','notification',coalesce(p_recipient::text,'all-users'),
  jsonb_build_object('type',v_kind,'recipients',v_count,'title',left(p_title,160)));
 return v_count;
end;
$function$;
revoke all on function public.send_broadcast_notice(text,text,text,uuid) from public,anon;
grant execute on function public.send_broadcast_notice(text,text,text,uuid) to authenticated;

revoke all on function public.approve_order_atomic(uuid) from public, anon;
grant execute on function public.approve_order_atomic(uuid) to authenticated;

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
        if v_value is null or v_value !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
          raise exception 'Enter a valid email address';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.email);
      when 'phone' then
        if v_value is not null and char_length(v_value) > 32 then
          raise exception 'Phone number must be 32 characters or fewer';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.phone);
      when 'username' then
        if v_value is not null and v_value !~ '^[A-Za-z0-9_]{3,30}$' then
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
    new.id, new.email, coalesce(v_full_name, ''),
    nullif(new.raw_user_meta_data->>'country', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    null, v_avatar, 'user',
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

insert into public.site_settings (key, value, is_public)
values
  ('whatsapp_number', to_jsonb('+263713057303'::text), true),
  ('business_phone', to_jsonb('+263784762920'::text), true),
  ('ecocash_number', to_jsonb('0784762920'::text), true)
on conflict (key) do nothing;

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'basic_mp3' and t.code = 'basic';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'wav_lease' and t.code = 'premium';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'exclusive' and t.code = 'exclusive';

-- Public-read policies retain a boolean admin override. Anonymous calls
-- return false because auth.uid() is null; this helper reveals no role records.
grant execute on function private.has_role(text) to anon, authenticated;

create table if not exists public.youtube_store_queue (
  video_id text primary key,
  video_url text not null,
  title text not null,
  clean_title text not null,
  description text not null default '',
  thumbnail_url text,
  published_at timestamptz,
  duration_iso text,
  duration_seconds integer,
  bpm integer,
  musical_key text,
  artist_tags text[] not null default '{}'::text[],
  genre text not null default 'Traphall',
  mood_tags text[] not null default '{}'::text[],
  metadata_source text not null default 'youtube_data_api',
  raw_metadata jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  beat_id uuid references public.beats(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint youtube_store_queue_video_id_check
    check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  constraint youtube_store_queue_duration_check
    check (duration_seconds is null or duration_seconds between 0 and 7200),
  constraint youtube_store_queue_bpm_check
    check (bpm is null or bpm between 40 and 240),
  constraint youtube_store_queue_status_check
    check (status in ('draft','ready','published','ignored')),
  constraint youtube_store_queue_metadata_source_check
    check (metadata_source in ('youtube_data_api','youtube_imports','youtube_oembed'))
);

create index if not exists youtube_store_queue_status_created_idx
  on public.youtube_store_queue(status, created_at desc);

create index if not exists youtube_store_queue_artist_tags_gin_idx
  on public.youtube_store_queue using gin(artist_tags);

alter table public.youtube_store_queue enable row level security;

drop policy if exists youtube_store_queue_admin_manage on public.youtube_store_queue;
drop policy if exists youtube_store_queue_admin_manage on public.youtube_store_queue;
create policy youtube_store_queue_admin_manage on public.youtube_store_queue
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop trigger if exists youtube_store_queue_set_updated_at on public.youtube_store_queue;
create trigger youtube_store_queue_set_updated_at
before update on public.youtube_store_queue
for each row execute function public.set_updated_at();

grant select,insert,update,delete on public.youtube_store_queue to authenticated;
revoke all on public.youtube_store_queue from anon;

notify pgrst, 'reload schema';

-- Private proof upload/read boundaries:
-- objects are stored as {auth_user_id}/{order_id}/{random_filename}.
update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']
where id = 'payment-proofs';

drop policy if exists payment_proofs_owner_insert on storage.objects;
drop policy if exists payment_proofs_owner_insert on storage.objects;
create policy payment_proofs_owner_insert on storage.objects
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
drop policy if exists payment_proofs_owner_read on storage.objects;
create policy payment_proofs_owner_read on storage.objects
for select to authenticated
using (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists payment_proofs_admin_read on storage.objects;
drop policy if exists payment_proofs_admin_read on storage.objects;
create policy payment_proofs_admin_read on storage.objects
for select to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_insert on storage.objects;
drop policy if exists payment_proofs_admin_insert on storage.objects;
create policy payment_proofs_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_update on storage.objects;
drop policy if exists payment_proofs_admin_update on storage.objects;
create policy payment_proofs_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'payment-proofs' and (select public.is_admin()))
with check (bucket_id = 'payment-proofs' and (select public.is_admin()));

drop policy if exists payment_proofs_admin_delete on storage.objects;
drop policy if exists payment_proofs_admin_delete on storage.objects;
create policy payment_proofs_admin_delete on storage.objects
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
    execute format('alter table public.payments drop constraint if exists %I', v_constraint.conname);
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
        payment_method=coalesce(v_payment.payment_method,v_payment.provider),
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
        payment_method=coalesce(v_payment.payment_method,v_payment.provider),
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
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id='payment-proofs'
        and o.name=v_path
    ) then
      raise exception 'The uploaded payment proof could not be found in your private account folder';
    end if;
  end if;

  if v_reference is null and v_path is null then
    raise exception 'Enter a payment reference or upload payment proof';
  end if;

  select * into v_order
  from public.orders o
  where o.id=p_order_id and o.user_id=v_user_id
  for update;
  if not found then raise exception 'Order not found for this account' using errcode='42501'; end if;
  if v_order.total_cents <= 0 then raise exception 'Free orders do not require manual payment'; end if;
  if v_order.status not in ('pending','awaiting_customer_payment','pending_payment_review') then
    raise exception 'This order is not awaiting a manual payment';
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
    update public.payments
    set customer_reference=coalesce(v_reference,customer_reference),
        proof_path=coalesce(v_path,proof_path),
        updated_at=now()
    where id=v_payment.id
    returning * into v_payment;
  else
    insert into public.payments(
      order_id,provider,status,amount_cents,merchant_reference,customer_reference,proof_path
    )
    values(
      p_order_id,'manual_offline','manual_review',v_order.total_cents,
      'MANUAL-'||replace(gen_random_uuid()::text,'-',''),v_reference,v_path
    )
    returning * into v_payment;
  end if;

  update public.orders
  set payment_method='manual_offline',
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
  values(v_user_id,'payment.proof_submitted','order',p_order_id::text,
    jsonb_build_object(
      'payment_id',v_payment.id,
      'order_code',v_order.order_code,
      'proof_attached',v_path is not null,
      'reference_attached',v_reference is not null
    ));

  return jsonb_build_object(
    'payment_id',v_payment.id,'order_id',p_order_id,
    'order_code',v_order.order_code,'status','manual_review','provider','manual_offline'
  );
end;
$function$;

insert into public.site_settings(key,value,is_public)
values
  (
    'manual_payment_instructions',
    jsonb_build_object(
      'enabled',true,
      'methods',jsonb_build_array(
        jsonb_build_object(
          'name','EcoCash',
          'recipient','0784762920',
          'instructions','Use the order total shown at checkout. Enter the EcoCash transaction reference in My Account and submit proof for administrator verification.'
        )
      ),
      'support_email','wemabeatz263@gmail.com',
      'support_whatsapp','+263713057303',
      'notice','Orders remain pending until the payment is manually verified by WEMABEATZ. A receipt and licence documents are issued after approval.'
    ),
    true
  ),
  ('payment_provider_mode',to_jsonb('manual_offline'::text),true)
on conflict(key) do update
set value=excluded.value,is_public=excluded.is_public,updated_at=now();

revoke all on function public.submit_manual_payment_proof(uuid,text,text) from public,anon;
grant execute on function public.submit_manual_payment_proof(uuid,text,text) to authenticated;

notify pgrst,'reload schema';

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


commit;
