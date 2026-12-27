begin;

create or replace function public.clean_youtube_beat_title(
  p_title text,
  p_description text default ''
)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_source text := coalesce(p_title,'') || E'\n' || split_part(coalesce(p_description,''),E'\n',1);
  v_match text[];
  v_title text;
begin
  v_match := regexp_match(v_source,'["“]([^"”]{2,80})["”]');
  if v_match is not null then
    v_title := btrim(regexp_replace(v_match[1],'\s+',' ','g'));
  else
    v_title := btrim(coalesce(p_title,''));
    v_title := regexp_replace(v_title,'^\s*\[[^]]+\]\s*','','i');
    v_title := regexp_replace(v_title,'\s*\|\s*.*$','','');
    v_title := regexp_replace(v_title,'\s+(?:19|20)[0-9]{2}\s*$','','i');
    v_title := regexp_replace(v_title,'\s+(?:Law\s+)?Type\s*Beat.*$','','i');
    v_title := regexp_replace(v_title,'\bFREE(?:\s+FOR\s+(?:NON[- ]?PROFIT|PROFIT))?\b','','gi');
    v_title := btrim(regexp_replace(v_title,'\s+',' ','g'));
  end if;

  if length(v_title) < 2 then
    v_title := btrim(coalesce(p_title,'WEMABEATZ Production'));
  end if;
  return left(v_title,120);
end;
$function$;

create or replace function public.youtube_beat_bpm(
  p_title text,
  p_description text
)
returns integer
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_text text := coalesce(p_title,'') || E'\n' || coalesce(p_description,'');
  v_match text[];
  v_value integer;
begin
  v_match := regexp_match(v_text,'BPM[^0-9]{0,5}([0-9]{2,3})','i');
  if v_match is null then
    v_match := regexp_match(v_text,'([0-9]{2,3})\s*BPM','i');
  end if;
  if v_match is null then return null; end if;
  v_value := v_match[1]::integer;
  if v_value between 40 and 240 then return v_value; end if;
  return null;
end;
$function$;

create or replace function public.youtube_beat_key(
  p_title text,
  p_description text
)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_text text := coalesce(p_title,'') || E'\n' || coalesce(p_description,'');
  v_match text[];
begin
  v_match := regexp_match(v_text,'Key\s*[:=-]\s*([A-G](?:#|b)?\s*(?:major|minor|maj|min|m)?)','i');
  if v_match is null then
    v_match := regexp_match(v_text,'\b([A-G](?:#|b)m)\b');
  end if;
  if v_match is null then return null; end if;
  return left(btrim(v_match[1]),20);
end;
$function$;

create or replace function public.youtube_beat_artist_tag(
  p_title text,
  p_description text
)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_text text := coalesce(p_title,'') || E'\n' || split_part(coalesce(p_description,''),E'\n',1);
  v_match text[];
begin
  v_match := regexp_match(
    v_text,
    '([[:alnum:]_.-]{2,32}(?:\s*x\s*[[:alnum:]_.-]{2,32}){0,3})(?:\s+Law)?\s+Type\s*Beat',
    'i'
  );
  if v_match is null then return null; end if;
  return left(btrim(regexp_replace(v_match[1],'\s+',' ','g')),120);
end;
$function$;

with source_videos as (
  select
    y.video_id,
    public.clean_youtube_beat_title(y.title,y.description) as clean_title,
    y.title as original_title,
    left(coalesce(y.description,''),5000) as description,
    nullif(y.thumbnail_url,'') as thumbnail_url,
    y.published_at,
    public.youtube_beat_bpm(y.title,y.description) as bpm,
    public.youtube_beat_key(y.title,y.description) as musical_key,
    public.youtube_beat_artist_tag(y.title,y.description) as featured_artist,
    case
      when lower(coalesce(y.title,'') || ' ' || coalesce(y.description,'')) ~ '\bafro' then 'Afro-Dancehall'
      when lower(coalesce(y.title,'') || ' ' || coalesce(y.description,'')) ~ '\btrap' then 'Traphall'
      when lower(coalesce(y.title,'') || ' ' || coalesce(y.description,'')) ~ '\bdancehall' then 'Dancehall Riddim'
      else 'Traphall'
    end as genre
  from public.youtube_imports y
  where y.privacy_status='public'
    and y.video_id ~ '^[A-Za-z0-9_-]{11}$'
    and nullif(btrim(y.title),'') is not null
    and not exists (
      select 1
      from public.suppressed_youtube_ids s
      where s.video_id=y.video_id and s.is_active=true
    )
),
prepared as (
  select
    video_id,
    clean_title,
    description,
    thumbnail_url,
    published_at,
    bpm,
    musical_key,
    featured_artist,
    genre,
    coalesce(
      nullif(trim(both '-' from regexp_replace(lower(clean_title),'[^a-z0-9]+','-','g')),''),
      'wema-beat'
    ) || '-' || lower(video_id) as slug
  from source_videos
),
inserted_beats as (
  insert into public.beats(
    title,slug,featured_artist,producer,genre,bpm,musical_key,description,
    cover_url,preview_url,master_mp3_path,master_wav_path,stems_path,
    youtube_video_id,source,status,is_featured,play_count,like_count,published_at,
    source_type,bulk_eligible,exclusive_sold
  )
  select
    p.clean_title,
    p.slug,
    p.featured_artist,
    'Prod.Wemabeatz',
    p.genre,
    p.bpm,
    p.musical_key,
    p.description,
    p.thumbnail_url,
    null,
    null,
    null,
    null,
    p.video_id,
    'youtube',
    'published',
    false,
    0,
    0,
    p.published_at,
    'youtube',
    true,
    false
  from prepared p
  on conflict (youtube_video_id) where youtube_video_id is not null do nothing
  returning id,youtube_video_id
),
all_imported_beats as (
  select b.id,b.youtube_video_id
  from inserted_beats b
  union all
  select b.id,b.youtube_video_id
  from public.beats b
  join public.youtube_imports y on y.video_id=b.youtube_video_id
  where y.privacy_status='public'
    and b.youtube_video_id is not null
    and b.status='published'
    and not exists (select 1 from inserted_beats n where n.id=b.id)
    and not exists (
      select 1 from public.suppressed_youtube_ids s
      where s.video_id=b.youtube_video_id and s.is_active=true
    )
),
inserted_licenses as (
  insert into public.beat_licenses(beat_id,license_code,price_cents,is_active)
  select b.id,t.code,t.price_cents,true
  from all_imported_beats b
  join public.license_templates t
    on t.code in ('basic','premium')
   and t.is_active=true
   and t.price_cents is not null
  on conflict (beat_id,license_code) do nothing
  returning beat_id,license_code
)
select
  (select count(*) from inserted_beats) as canonical_beats_created,
  (select count(*) from inserted_licenses) as beat_licenses_created,
  (select count(*) from all_imported_beats) as published_youtube_beats_eligible_for_sale;

notify pgrst,'reload schema';
commit;
