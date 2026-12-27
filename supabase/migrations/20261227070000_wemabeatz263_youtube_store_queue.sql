begin;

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
create policy youtube_store_queue_admin_manage
on public.youtube_store_queue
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

commit;
