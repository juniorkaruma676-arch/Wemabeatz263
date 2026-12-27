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
  v_suffix text;
begin
  v_match := regexp_match(v_source,$re$["“'‘]([^"”'’]{2,80})["”'’]$re$);
  if v_match is not null then
    v_title := btrim(regexp_replace(v_match[1],'\s+',' ','g'));
  else
    v_suffix := case
      when position('|' in coalesce(p_title,'')) > 0
      then btrim(split_part(p_title,'|',2))
      else ''
    end;

    if v_suffix <> '' and lower(v_suffix) !~ '(type[[:space:]]*beat|free|prod\.|producer)' then
      v_title := btrim(regexp_replace(v_suffix,'\s+(?:19|20)[0-9]{2}\s*$','','i'));
    else
      v_title := btrim(coalesce(p_title,''));
      v_title := regexp_replace(v_title,'^\s*\[[^]]+\]\s*','','i');
      v_title := regexp_replace(v_title,'\s*\|\s*.*$','','');
      v_title := regexp_replace(v_title,'\s+(?:19|20)[0-9]{2}\s*$','','i');
      v_title := regexp_replace(v_title,'\s+(?:Law\s+)?Type\s*Beat.*$','','i');
      v_title := regexp_replace(v_title,'\bFREE(?:\s+FOR\s+(?:NON[- ]?PROFIT|PROFIT))?\b','','gi');
      v_title := btrim(regexp_replace(v_title,'\s+',' ','g'));
    end if;
  end if;

  if length(v_title) < 2 or lower(v_title) in ('type beat','instrumental','dancehall riddim instrumental','trap dancehall riddim instrumental') then
    v_title := btrim(coalesce(p_title,'WEMABEATZ Production'));
    v_title := regexp_replace(v_title,'^\s*\[[^]]+\]\s*','','i');
    v_title := regexp_replace(v_title,'\s*\|\s*.*$','','');
    v_title := regexp_replace(v_title,'\s+(?:19|20)[0-9]{2}\s*$','','i');
    v_title := btrim(regexp_replace(v_title,'\s+',' ','g'));
  end if;

  return left(v_title,120);
end;
$function$;

update public.beats b
set title=public.clean_youtube_beat_title(y.title,y.description),
    slug=coalesce(
      nullif(trim(both '-' from regexp_replace(
        lower(public.clean_youtube_beat_title(y.title,y.description)),
        '[^a-z0-9]+','-','g'
      )), ''),
      'wema-beat'
    ) || '-' || lower(y.video_id),
    description=concat(
      'Original ',
      coalesce(nullif(b.genre,''),'Traphall'),
      ' instrumental by Prod.WemaBeatz.',
      case when b.bpm is not null then ' Tempo: '||b.bpm::text||' BPM.' else '' end,
      case when b.musical_key is not null then ' Key: '||b.musical_key||'.' else '' end,
      ' Listen to the official YouTube preview. Review the available licence options and terms before purchasing.'
    ),
    updated_at=now()
from public.youtube_imports y
where y.video_id=b.youtube_video_id
  and b.source_type='youtube';

notify pgrst,'reload schema';
commit;
