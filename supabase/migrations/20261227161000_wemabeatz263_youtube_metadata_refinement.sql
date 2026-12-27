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
  v_match := regexp_match(v_source,$re$["“'‘]([^"”'’]{2,80})["”'’]$re$);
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

  if length(v_title)<2 then v_title:=btrim(coalesce(p_title,'WEMABEATZ Production')); end if;
  return left(v_title,120);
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
  v_segment text;
  v_match text[];
  v_candidate text;
begin
  if position('|' in coalesce(p_title,''))>0 then
    v_segment:=btrim(split_part(p_title,'|',2));
    v_match:=regexp_match(
      v_segment,
      '^([[:alnum:]_.-]{2,32}(?:[[:space:]]*[xX&][[:space:]]*[[:alnum:]_.-]{2,32}){0,3})(?:[[:space:]]+Law)?[[:space:]]+Type[[:space:]]*Beat',
      'i'
    );
  else
    v_match:=regexp_match(
      coalesce(p_title,''),
      $re$["“'‘][[:space:]]*([[:alnum:]_.-]{2,32}(?:[[:space:]]*[xX&][[:space:]]*[[:alnum:]_.-]{2,32}){0,3})(?:[[:space:]]+Law)?[[:space:]]+Type[[:space:]]*Beat$re$,
      'i'
    );
  end if;

  if v_match is null then return null; end if;
  v_candidate:=btrim(regexp_replace(v_match[1],'\s+',' ','g'));
  if lower(v_candidate) ~ '(^|[^a-z])(trap|dancehall|riddim|instrumental|type|beat|free)([^a-z]|$)' then
    return null;
  end if;
  return left(v_candidate,120);
end;
$function$;

update public.beats b
set title=public.clean_youtube_beat_title(y.title,y.description),
    slug=coalesce(
      nullif(trim(both '-' from regexp_replace(
        lower(public.clean_youtube_beat_title(y.title,y.description)),
        '[^a-z0-9]+','-','g'
      )),''),
      'wema-beat'
    ) || '-' || lower(y.video_id),
    featured_artist=public.youtube_beat_artist_tag(y.title,y.description),
    genre=case
      when lower(split_part(coalesce(y.title,''),'|',1)) ~ '(^|[^a-z])afro' then 'Afro-Dancehall'
      when lower(split_part(coalesce(y.title,''),'|',1)) ~ '(^|[^a-z])trap' then 'Traphall'
      when lower(split_part(coalesce(y.title,''),'|',1)) ~ '(^|[^a-z])dancehall' then 'Dancehall Riddim'
      when lower(split_part(coalesce(y.title,''),'|',1)) like '%amapiano%' then 'Amapiano'
      when lower(split_part(coalesce(y.title,''),'|',1)) like '%hip-hop%' then 'Hip-Hop'
      else b.genre
    end,
    bpm=coalesce(b.bpm,public.youtube_beat_bpm(y.title,y.description)),
    musical_key=coalesce(b.musical_key,public.youtube_beat_key(y.title,y.description)),
    updated_at=now()
from public.youtube_imports y
where y.video_id=b.youtube_video_id
  and y.privacy_status='public'
  and b.source_type='youtube';

notify pgrst,'reload schema';
commit;
