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
  provider text not null check (provider in ('paynow','ecocash_manual','paypal_manual','western_union_manual')),
  status text not null default 'pending' check (status in ('pending','created','sent','awaiting_delivery','paid','failed','cancelled','disputed','refunded','manual_review')),
  amount_cents integer not null check (amount_cents >= 0),
  merchant_reference text not null unique,
  provider_reference text,
  poll_url text,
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

create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()) or (select private.has_role('admin')));
create policy profiles_update_own on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_admin_all on public.profiles for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy roles_select_own on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or (select private.has_role('admin')));
create policy roles_admin_manage on public.user_roles for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy license_templates_public_read on public.license_templates for select to anon, authenticated using (is_active = true or (select private.has_role('admin')));
create policy license_templates_admin_manage on public.license_templates for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy beats_public_read on public.beats for select to anon, authenticated using (status = 'published' or (select private.has_role('admin')));
create policy beats_admin_manage on public.beats for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy beat_licenses_public_read on public.beat_licenses for select to anon, authenticated using (is_active = true and exists (select 1 from public.beats b where b.id=beat_id and b.status='published') or (select private.has_role('admin')));
create policy beat_licenses_admin_manage on public.beat_licenses for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy youtube_imports_public_read on public.youtube_imports for select to anon, authenticated using (privacy_status='public');
create policy youtube_imports_admin_manage on public.youtube_imports for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy youtube_snapshots_admin_read on public.youtube_view_snapshots for select to authenticated using ((select private.has_role('admin')));
create policy bulk_packages_public_read on public.bulk_packages for select to anon, authenticated using (is_active=true);
create policy bulk_packages_admin_manage on public.bulk_packages for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy orders_select_own_or_admin on public.orders for select to authenticated using (user_id=(select auth.uid()) or (select private.has_role('admin')));
create policy order_items_select_owner_or_admin on public.order_items for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and (o.user_id=(select auth.uid()) or (select private.has_role('admin')))));
create policy payments_select_owner_or_admin on public.payments for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and (o.user_id=(select auth.uid()) or (select private.has_role('admin')))));
create policy license_documents_select_owner_or_admin on public.license_documents for select to authenticated using (user_id=(select auth.uid()) or (select private.has_role('admin')));
create policy favourites_own_all on public.beat_favourites for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy likes_own_all on public.beat_likes for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy collaborations_public_insert on public.collaboration_requests for insert to anon, authenticated with check (char_length(name) between 2 and 100 and char_length(details) between 20 and 4000);
create policy collaborations_admin_read on public.collaboration_requests for select to authenticated using ((select private.has_role('admin')));
create policy collaborations_admin_update on public.collaboration_requests for update to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
create policy notifications_own_all on public.notifications for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy site_content_public_read on public.site_content for select to anon, authenticated using (is_published=true or (select private.has_role('admin')));
create policy site_content_admin_manage on public.site_content for all to authenticated using ((select private.has_role('admin'))) with check ((select private.has_role('admin')));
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
create policy public_read_covers on storage.objects for select to anon, authenticated using (bucket_id='beat-covers');
create policy public_read_previews on storage.objects for select to anon, authenticated using (bucket_id='beat-previews');
create policy admin_upload_covers on storage.objects for insert to authenticated with check (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
create policy admin_update_media on storage.objects for update to authenticated using (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin'))) with check (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
create policy admin_delete_media on storage.objects for delete to authenticated using (bucket_id in ('beat-covers','beat-previews','beat-masters') and (select private.has_role('admin')));
create policy customer_upload_payment_proof on storage.objects for insert to authenticated with check (bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy customer_read_own_payment_proof on storage.objects for select to authenticated using (bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy admin_read_payment_proofs on storage.objects for select to authenticated using (bucket_id='payment-proofs' and (select private.has_role('admin')));
create policy owner_avatar_read on storage.objects for select to authenticated using (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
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
    update public.orders set status='paid', payment_method=v_payment.provider,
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


-- Apply a server-verified Paynow status atomically. Only service_role may call this RPC.
-- An Awaiting Delivery result is a confirmed customer payment, but Paynow may hold the
-- funds in suspense until delivery acknowledgement/settlement rules are satisfied.
create or replace function public.apply_paynow_status(
  p_payment_id uuid,
  p_reference text,
  p_amount_cents integer,
  p_status text,
  p_provider_reference text default null,
  p_payment_channel text default null,
  p_raw_status text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_payment_status text;
  v_order_status text;
  v_was_paid boolean;
begin
  select * into v_payment from public.payments where id=p_payment_id for update;
  if not found then raise exception 'Paynow payment record not found'; end if;
  if v_payment.provider <> 'paynow' then raise exception 'Payment provider mismatch'; end if;
  if v_payment.merchant_reference <> p_reference then raise exception 'Merchant reference mismatch'; end if;
  if v_payment.amount_cents <> p_amount_cents then raise exception 'Payment amount mismatch'; end if;
  select * into v_order from public.orders where id=v_payment.order_id for update;
  if not found then raise exception 'Order record not found'; end if;

  v_payment_status := case lower(trim(coalesce(p_status,'')))
    when 'paid' then 'paid'
    when 'delivered' then 'paid'
    when 'awaiting delivery' then 'awaiting_delivery'
    when 'awaiting_delivery' then 'awaiting_delivery'
    when 'created' then 'created'
    when 'sent' then 'sent'
    when 'cancelled' then 'cancelled'
    when 'failed' then 'failed'
    when 'disputed' then 'disputed'
    when 'refunded' then 'refunded'
    else 'pending'
  end;
  v_was_paid := v_order.status='paid';

  -- Ignore a stale non-final update after a verified payment, but allow dispute/refund events.
  if v_payment.status in ('paid','awaiting_delivery') and v_payment_status in ('created','sent','pending','cancelled','failed') then
    v_payment_status := v_payment.status;
  end if;

  update public.payments set
    status=v_payment_status,
    provider_reference=coalesce(nullif(p_provider_reference,''),provider_reference),
    payment_channel=coalesce(nullif(p_payment_channel,''),payment_channel),
    raw_status=left(coalesce(p_raw_status,p_status,''),120),
    updated_at=now()
  where id=p_payment_id;

  if v_payment_status in ('paid','awaiting_delivery') then
    if v_order.status not in ('refunded','disputed') then
      update public.orders set status='paid', payment_method='paynow', payment_reference=p_reference,
        paid_at=coalesce(paid_at,now()), updated_at=now()
      where id=v_order.id and status <> 'paid';
      if not v_was_paid then
        insert into public.notifications(user_id,title,body,kind)
        values(v_order.user_id,'Payment confirmed',
          'Your Paynow payment has been independently verified. Your WEMABEATZ ticket and licence documents are ready in My Account.',
          'payment');
      end if;
    end if;
  elsif v_payment_status in ('failed','cancelled','disputed','refunded') then
    v_order_status := case v_payment_status when 'failed' then 'failed' when 'cancelled' then 'cancelled' when 'disputed' then 'disputed' else 'refunded' end;
    if v_order.status <> 'paid' or v_payment_status in ('disputed','refunded') then
      update public.orders set status=v_order_status, updated_at=now() where id=v_order.id;
    end if;
  elsif v_order.status in ('pending','awaiting_customer_payment') then
    update public.orders set status='processing', updated_at=now() where id=v_order.id;
  end if;

  select * into v_order from public.orders where id=v_order.id;
  return jsonb_build_object('payment_status',v_payment_status,'order_status',v_order.status,
    'ticket_code',v_order.ticket_code,'ticket_issued',v_order.ticket_code is not null);
end;
$$;
revoke all on function public.apply_paynow_status(uuid,text,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.apply_paynow_status(uuid,text,integer,text,text,text,text) to service_role;
