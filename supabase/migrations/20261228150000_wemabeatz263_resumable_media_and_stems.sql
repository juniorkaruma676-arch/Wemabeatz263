-- Align private media limits with resumable upload and persist stems paths.
update storage.buckets set file_size_limit=104857600 where id='beat-masters';
update storage.buckets set file_size_limit=104857600,
 allowed_mime_types=array['application/zip','application/x-zip-compressed','application/vnd.rar','application/x-rar-compressed','application/x-7z-compressed']::text[]
 where id='beat-stems';
update storage.buckets set allowed_mime_types=array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/mp4','audio/aac','audio/ogg','audio/flac','audio/x-m4a']::text[]
 where id='beat-previews';

create or replace function public.admin_publish_beat(p_beat jsonb,p_licenses jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_id uuid; v_beat public.beats%rowtype; v_license jsonb; v_template public.license_templates%rowtype; v_stems_path text:=nullif(p_beat->>'stems_path','');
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
 if v_stems_path is not null then
  if lower(v_stems_path) !~ '.*[.](zip|rar|7z)
  if nullif(p_beat->>'master_wav_path','') is null then raise exception 'A stems archive requires a Premium WAV master'; end if;
  if not exists(select 1 from storage.objects where bucket_id='beat-stems' and name=v_stems_path) then raise exception 'The stems archive was not uploaded to private storage'; end if;
  if not exists(select 1 from jsonb_array_elements(p_licenses) as license_row where license_row->>'license_code'='premium') then raise exception 'Stems archives require a Premium licence'; end if;
 end if;
 insert into public.beats(id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,master_mp3_path,master_wav_path,stems_path,youtube_video_id,source,status,is_featured,published_at)
 values(coalesce(nullif(p_beat->>'id','')::uuid,gen_random_uuid()),trim(p_beat->>'title'),trim(p_beat->>'slug'),nullif(trim(p_beat->>'featured_artist'),''),coalesce(nullif(p_beat->>'producer',''),'Prod. WemaBeatz'),coalesce(nullif(p_beat->>'genre',''),'Traphall'),nullif(p_beat->>'bpm','')::integer,nullif(p_beat->>'musical_key',''),coalesce(p_beat->>'description',''),p_beat->>'cover_url',p_beat->>'preview_url',nullif(p_beat->>'master_mp3_path',''),nullif(p_beat->>'master_wav_path',''),v_stems_path,nullif(p_beat->>'youtube_video_id',''),'manual','draft',coalesce((p_beat->>'is_featured')::boolean,false),null)
 returning id into v_id;
 for v_license in select value from jsonb_array_elements(p_licenses) loop
  select * into v_template from public.license_templates where code=v_license->>'license_code' and is_active=true and is_exclusive=false;
  if not found then raise exception 'Licence template is not available'; end if;
  if v_template.code='basic' and nullif(p_beat->>'master_mp3_path','') is null then raise exception 'Basic licence requires an MP3 master'; end if;
  if v_template.code='premium' and (nullif(p_beat->>'master_mp3_path','') is null or nullif(p_beat->>'master_wav_path','') is null) then raise exception 'Premium licence requires MP3 and WAV masters'; end if;
  if coalesce((v_license->>'price_cents')::integer,0)<=0 or ((v_license->>'price_cents')::integer % 100)<>99 then raise exception 'Licence price must be positive and end in .99'; end if;
  insert into public.beat_licenses(beat_id,license_code,price_cents,is_active) values(v_id,v_template.code,(v_license->>'price_cents')::integer,true);
 end loop;
 update public.beats set status='published',published_at=now() where id=v_id returning * into v_beat;
 insert into public.audit_logs(actor_id,action,entity,entity_id,details) values(auth.uid(),'beat.published','beat',v_id::text,jsonb_build_object('title',v_beat.title));
 return jsonb_build_object('id',v_beat.id,'title',v_beat.title,'slug',v_beat.slug,'status',v_beat.status,'stems_path',v_beat.stems_path);
end;
$function$;
 then raise exception 'Stems must be a ZIP, RAR or 7Z archive'; end if;
  if nullif(p_beat->>'master_wav_path','') is null then raise exception 'A stems archive requires a Premium WAV master'; end if;
  if not exists(select 1 from storage.objects where bucket_id='beat-stems' and name=v_stems_path) then raise exception 'The stems archive was not uploaded to private storage'; end if;
  if not exists(select 1 from jsonb_array_elements(p_licenses) as license_row where license_row->>'license_code'='premium') then raise exception 'Stems archives require a Premium licence'; end if;
 end if;
 insert into public.beats(id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,master_mp3_path,master_wav_path,stems_path,youtube_video_id,source,status,is_featured,published_at)
 values(coalesce(nullif(p_beat->>'id','')::uuid,gen_random_uuid()),trim(p_beat->>'title'),trim(p_beat->>'slug'),nullif(trim(p_beat->>'featured_artist'),''),coalesce(nullif(p_beat->>'producer',''),'Prod. WemaBeatz'),coalesce(nullif(p_beat->>'genre',''),'Traphall'),nullif(p_beat->>'bpm','')::integer,nullif(p_beat->>'musical_key',''),coalesce(p_beat->>'description',''),p_beat->>'cover_url',p_beat->>'preview_url',nullif(p_beat->>'master_mp3_path',''),nullif(p_beat->>'master_wav_path',''),v_stems_path,nullif(p_beat->>'youtube_video_id',''),'manual','draft',coalesce((p_beat->>'is_featured')::boolean,false),null)
 returning id into v_id;
 for v_license in select value from jsonb_array_elements(p_licenses) loop
  select * into v_template from public.license_templates where code=v_license->>'license_code' and is_active=true and is_exclusive=false;
  if not found then raise exception 'Licence template is not available'; end if;
  if v_template.code='basic' and nullif(p_beat->>'master_mp3_path','') is null then raise exception 'Basic licence requires an MP3 master'; end if;
  if v_template.code='premium' and (nullif(p_beat->>'master_mp3_path','') is null or nullif(p_beat->>'master_wav_path','') is null) then raise exception 'Premium licence requires MP3 and WAV masters'; end if;
  if coalesce((v_license->>'price_cents')::integer,0)<=0 or ((v_license->>'price_cents')::integer % 100)<>99 then raise exception 'Licence price must be positive and end in .99'; end if;
  insert into public.beat_licenses(beat_id,license_code,price_cents,is_active) values(v_id,v_template.code,(v_license->>'price_cents')::integer,true);
 end loop;
 update public.beats set status='published',published_at=now() where id=v_id returning * into v_beat;
 insert into public.audit_logs(actor_id,action,entity,entity_id,details) values(auth.uid(),'beat.published','beat',v_id::text,jsonb_build_object('title',v_beat.title));
 return jsonb_build_object('id',v_beat.id,'title',v_beat.title,'slug',v_beat.slug,'status',v_beat.status,'stems_path',v_beat.stems_path);
end;
$function$;
