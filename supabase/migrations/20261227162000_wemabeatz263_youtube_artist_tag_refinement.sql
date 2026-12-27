begin;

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
  v_pattern text := '([[:alnum:]_.-]{2,32}(?:[[:space:]]*[xX&][[:space:]]*[[:alnum:]_.-]{2,32}(?:[[:space:]]+[[:alpha:]][[:alnum:]_.-]{1,31})?){0,3})(?:[[:space:]]+Law)?[[:space:]]+Type[[:space:]]*Beat';
begin
  if position('|' in coalesce(p_title,''))>0 then
    v_segment:=btrim(split_part(p_title,'|',2));
    v_match:=regexp_match(v_segment,'^'||v_pattern,'i');
  else
    v_match:=regexp_match(
      coalesce(p_title,''),
      $re$["“'‘][[:space:]]*([[:alnum:]_.-]{2,32}(?:[[:space:]]*[xX&][[:space:]]*[[:alnum:]_.-]{2,32}(?:[[:space:]]+[[:alpha:]][[:alnum:]_.-]{1,31})?){0,3})(?:[[:space:]]+Law)?[[:space:]]+Type[[:space:]]*Beat$re$,
      'i'
    );
  end if;

  if v_match is null then return null; end if;
  v_candidate:=btrim(regexp_replace(v_match[1],'\s+Law$','','i'));
  v_candidate:=btrim(regexp_replace(v_candidate,'\s+',' ','g'));
  if lower(v_candidate) ~ '(^|[^a-z])(trap|dancehall|riddim|instrumental|type|beat|free)([^a-z]|$)' then
    return null;
  end if;
  return left(v_candidate,120);
end;
$function$;

update public.beats b
set featured_artist=public.youtube_beat_artist_tag(y.title,y.description),
    updated_at=now()
from public.youtube_imports y
where y.video_id=b.youtube_video_id
  and y.privacy_status='public'
  and b.source_type='youtube';

commit;
