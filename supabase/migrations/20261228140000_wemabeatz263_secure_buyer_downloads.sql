-- Keep purchased masters private while allowing only approved buyers to create short-lived signed URLs.

create or replace function private.can_download_master_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.beats b on b.id = oi.beat_id
    where o.user_id = (select auth.uid())
      and o.status in ('approved', 'auto_approved', 'paid')
      and p_object_name is not null
      and (
        (b.master_mp3_path = p_object_name and oi.license_code in ('basic', 'premium'))
        or (b.master_wav_path = p_object_name and oi.license_code = 'premium')
      )
  );
$function$;

revoke all on function private.can_download_master_object(text) from public, anon, authenticated;
grant execute on function private.can_download_master_object(text) to authenticated;

create or replace function public.get_approved_download_path(p_order_item_id uuid, p_type text)
returns table(storage_path text, license_code text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_type not in ('mp3', 'wav') then
    raise exception 'Unsupported download format';
  end if;

  return query
  select
    case when p_type = 'wav' then b.master_wav_path else b.master_mp3_path end,
    oi.license_code
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.beats b on b.id = oi.beat_id
  where oi.id = p_order_item_id
    and (o.user_id = (select auth.uid()) or (select public.is_admin()))
    and o.status in ('approved', 'auto_approved', 'paid')
    and (
      (p_type = 'mp3' and oi.license_code in ('basic', 'premium'))
      or (p_type = 'wav' and oi.license_code = 'premium')
    )
  limit 1;
end;
$function$;

revoke all on function public.get_approved_download_path(uuid, text) from public, anon, authenticated;
grant execute on function public.get_approved_download_path(uuid, text) to authenticated;

drop policy if exists buyer_download_beat_masters_select on storage.objects;
create policy buyer_download_beat_masters_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'beat-masters'
  and (
    private.can_download_master_object(name)
    or (select public.is_admin())
  )
);
