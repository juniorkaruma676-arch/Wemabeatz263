-- Public media availability and secure Admin attachment of delivery masters.
create or replace function public.get_public_beat_saleability(p_beat_ids uuid[])
returns table(beat_id uuid,purchasable_basic boolean,purchasable_premium boolean)
language plpgsql stable security definer set search_path=''
as $function$
begin
 if p_beat_ids is null or pg_catalog.cardinality(p_beat_ids)=0 then return; end if;
 if pg_catalog.cardinality(p_beat_ids)>1100 then raise exception 'Too many beat IDs supplied'; end if;
 return query select b.id,
  (b.status='published' and b.master_mp3_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path) and exists(select 1 from public.beat_licenses bl where bl.beat_id=b.id and bl.license_code='basic' and bl.is_active)),
  (b.status='published' and b.master_mp3_path is not null and b.master_wav_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path) and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_wav_path) and exists(select 1 from public.beat_licenses bl where bl.beat_id=b.id and bl.license_code='premium' and bl.is_active))
 from public.beats b where b.id=any(p_beat_ids) and b.status='published';
end;
$function$;
revoke all on function public.get_public_beat_saleability(uuid[]) from public;
grant execute on function public.get_public_beat_saleability(uuid[]) to anon,authenticated;

create or replace function public.admin_list_beat_media_status()
returns table(beat_id uuid,source_type text,status text,has_master_mp3 boolean,has_master_wav boolean,has_stems boolean,has_audio_preview boolean,has_youtube_preview boolean,basic_purchasable boolean,premium_purchasable boolean)
language plpgsql stable security definer set search_path=''
as $function$
begin
 if not coalesce((select private.has_role('admin'::text)),false) then raise exception 'Administrator access required'; end if;
 return query select b.id,b.source_type::text,b.status::text,
  (b.master_mp3_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path)),
  (b.master_wav_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_wav_path)),
  (b.stems_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-stems' and so.name=b.stems_path)),
  (b.preview_url is not null),(b.youtube_video_id is not null),
  (b.status='published' and b.master_mp3_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path) and exists(select 1 from public.beat_licenses bl where bl.beat_id=b.id and bl.license_code='basic' and bl.is_active)),
  (b.status='published' and b.master_mp3_path is not null and b.master_wav_path is not null and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_mp3_path) and exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=b.master_wav_path) and exists(select 1 from public.beat_licenses bl where bl.beat_id=b.id and bl.license_code='premium' and bl.is_active))
 from public.beats b order by b.created_at desc;
end;
$function$;
revoke all on function public.admin_list_beat_media_status() from public,anon;
grant execute on function public.admin_list_beat_media_status() to authenticated;

create or replace function public.admin_attach_beat_media(p_beat_id uuid,p_master_mp3_path text default null,p_master_wav_path text default null,p_stems_path text default null)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_beat public.beats%rowtype; v_mp3 text; v_wav text; v_stems text;
begin
 if not coalesce((select private.has_role('admin'::text)),false) then raise exception 'Administrator access required'; end if;
 if p_beat_id is null then raise exception 'A beat ID is required'; end if;
 select * into v_beat from public.beats where id=p_beat_id for update;
 if not found then raise exception 'Beat not found'; end if;
 if v_beat.exclusive_sold then raise exception 'Media cannot be changed after exclusive rights have been sold'; end if;
 v_mp3:=coalesce(nullif(p_master_mp3_path,''),v_beat.master_mp3_path);
 v_wav:=coalesce(nullif(p_master_wav_path,''),v_beat.master_wav_path);
 v_stems:=coalesce(nullif(p_stems_path,''),v_beat.stems_path);
 if p_master_mp3_path is not null then
  if lower(p_master_mp3_path) !~ '.*[.]mp3$' then raise exception 'Master MP3 path must end in .mp3'; end if;
  if not exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=p_master_mp3_path) then raise exception 'The MP3 master was not uploaded to private beat-masters storage'; end if;
 end if;
 if p_master_wav_path is not null then
  if lower(p_master_wav_path) !~ '.*[.]wav$' then raise exception 'Master WAV path must end in .wav'; end if;
  if not exists(select 1 from storage.objects so where so.bucket_id='beat-masters' and so.name=p_master_wav_path) then raise exception 'The WAV master was not uploaded to private beat-masters storage'; end if;
 end if;
 if v_wav is not null and v_mp3 is null then raise exception 'A WAV master requires an MP3 master'; end if;
 if p_stems_path is not null then
  if lower(p_stems_path) !~ '.*[.](zip|rar|7z)$' then raise exception 'Stems archive must end in .zip, .rar or .7z'; end if;
  if v_wav is null then raise exception 'A stems archive requires a Premium WAV master'; end if;
  if not exists(select 1 from storage.objects so where so.bucket_id='beat-stems' and so.name=p_stems_path) then raise exception 'The stems archive was not uploaded to private beat-stems storage'; end if;
  if not exists(select 1 from public.beat_licenses bl where bl.beat_id=p_beat_id and bl.license_code='premium' and bl.is_active) then raise exception 'A stems archive requires an active Premium licence'; end if;
 end if;
 update public.beats set master_mp3_path=v_mp3,master_wav_path=v_wav,stems_path=v_stems,updated_at=now() where id=p_beat_id;
 insert into public.audit_logs(actor_id,action,entity,entity_id,details) values(auth.uid(),'beat.media_attached','beat',p_beat_id::text,jsonb_build_object('source_type',v_beat.source_type,'has_mp3',v_mp3 is not null,'has_wav',v_wav is not null,'has_stems',v_stems is not null));
 return jsonb_build_object('beat_id',p_beat_id,'has_master_mp3',v_mp3 is not null,'has_master_wav',v_wav is not null,'has_stems',v_stems is not null);
end;
$function$;
revoke all on function public.admin_attach_beat_media(uuid,text,text,text) from public,anon;
grant execute on function public.admin_attach_beat_media(uuid,text,text,text) to authenticated;
