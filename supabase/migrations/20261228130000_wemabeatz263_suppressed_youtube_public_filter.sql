-- Return only caller-supplied YouTube IDs that are not suppressed.
-- This intentionally does not expose suppressed_youtube_ids to public callers.

create or replace function public.filter_public_youtube_video_ids(p_video_ids text[])
returns table(video_id text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_video_ids is null or pg_catalog.cardinality(p_video_ids) = 0 then
    return;
  end if;

  if pg_catalog.cardinality(p_video_ids) > 1100 then
    raise exception 'Too many YouTube IDs supplied';
  end if;

  return query
  select distinct requested.video_id
  from pg_catalog.unnest(p_video_ids) as requested(video_id)
  where requested.video_id ~ '^[A-Za-z0-9_-]{11}$'
    and not exists (
      select 1
      from public.suppressed_youtube_ids s
      where s.video_id = requested.video_id
        and s.is_active = true
    )
  order by requested.video_id;
end;
$function$;

revoke all on function public.filter_public_youtube_video_ids(text[]) from public;
grant execute on function public.filter_public_youtube_video_ids(text[]) to anon, authenticated;
