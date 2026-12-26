begin;

alter table public.beats drop constraint if exists beats_genre_check;
alter table public.beats
  add constraint beats_genre_check
  check (length(btrim(genre)) between 2 and 40 and genre = btrim(genre));

create or replace function public.admin_update_beat(p_beat_id uuid, p_beat jsonb, p_licenses jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_beat public.beats%rowtype;
  v_license jsonb;
  v_bl public.beat_licenses%rowtype;
  v_template public.license_templates%rowtype;
  v_updates integer := 0;
begin
  if not coalesce((select private.has_role('admin')),false) then
    raise exception 'Administrator access required';
  end if;
  if length(trim(coalesce(p_beat->>'title',''))) not between 2 and 120 then
    raise exception 'Beat title must contain 2 to 120 characters';
  end if;
  if length(trim(coalesce(p_beat->>'genre',''))) not between 2 and 40 then
    raise exception 'Genre must contain 2 to 40 characters';
  end if;
  if nullif(p_beat->>'bpm','') is not null and (p_beat->>'bpm')::integer not between 40 and 240 then
    raise exception 'BPM must be between 40 and 240';
  end if;
  select * into v_beat from public.beats where id=p_beat_id for update;
  if not found then raise exception 'Beat not found'; end if;
  if v_beat.status='sold_exclusive' then
    raise exception 'An exclusive beat cannot be edited through normal catalogue controls';
  end if;
  if jsonb_typeof(p_licenses)<>'array' then
    raise exception 'Licence prices must be supplied as an array';
  end if;
  update public.beats set
    title=trim(p_beat->>'title'),
    featured_artist=nullif(trim(p_beat->>'featured_artist'),''),
    genre=trim(p_beat->>'genre'),
    bpm=nullif(p_beat->>'bpm','')::integer,
    musical_key=nullif(trim(p_beat->>'musical_key'),''),
    description=left(coalesce(p_beat->>'description',''),1500),
    is_featured=coalesce((p_beat->>'is_featured')::boolean,false),
    updated_at=now()
  where id=p_beat_id returning * into v_beat;

  for v_license in select value from jsonb_array_elements(p_licenses) loop
    select * into v_bl from public.beat_licenses
      where id=(v_license->>'license_id')::uuid and beat_id=p_beat_id for update;
    if not found then raise exception 'A licence does not belong to this beat'; end if;
    select * into v_template from public.license_templates
      where code=v_bl.license_code and is_active=true and is_exclusive=false;
    if not found then raise exception 'Licence template is not active'; end if;
    if coalesce((v_license->>'price_cents')::integer,0)<=0
       or ((v_license->>'price_cents')::integer % 100)<>99 then
      raise exception 'Licence prices must be positive and end in .99';
    end if;
    update public.beat_licenses
      set price_cents=(v_license->>'price_cents')::integer, is_active=true
      where id=v_bl.id;
    v_updates := v_updates + 1;
  end loop;

  if v_updates=0 then raise exception 'At least one active licence price is required'; end if;
  insert into public.audit_logs(actor_id,action,entity,entity_id,details)
    values(auth.uid(),'beat.updated','beat',p_beat_id::text,
      jsonb_build_object('title',v_beat.title,'licences_updated',v_updates));
  return jsonb_build_object('id',v_beat.id,'title',v_beat.title,'slug',v_beat.slug,'licences_updated',v_updates);
end;
$function$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.issue_ticket_and_licences() from public, anon, authenticated;
revoke execute on function public.sync_beat_like_count() from public, anon, authenticated;

grant execute on function public.record_beat_play(uuid,uuid) to anon, authenticated;

alter policy collab_select_admin on public.collaborations
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));

alter policy conversations_insert_own on public.conversations
  with check ((select auth.uid()) = user_id);
alter policy conversations_select_own on public.conversations
  using ((select auth.uid()) = user_id);
alter policy downloads_select_own on public.downloads
  using ((select auth.uid()) = user_id);
alter policy favorites_all_own on public.favorites
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy beats_admin_write on public.legacy_beats
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'))
  with check (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy notifications_select_own on public.legacy_notifications
  using ((select auth.uid()) = user_id);
alter policy notifications_update_own on public.legacy_notifications
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy orders_select_own on public.legacy_orders
  using ((select auth.uid()) = user_id or
    exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy profiles_select_own on public.legacy_profiles
  using ((select auth.uid()) = id or
    exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy profiles_update_own on public.legacy_profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

alter policy licenses_admin_write on public.licenses
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'))
  with check (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy likes_all_own on public.likes
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy messages_insert_own on public.messages
  with check (exists (select 1 from public.conversations c where c.id=messages.conversation_id and c.user_id=(select auth.uid())));
alter policy messages_select_own on public.messages
  using (exists (select 1 from public.conversations c where c.id=messages.conversation_id and c.user_id=(select auth.uid())));

alter policy promos_admin_write on public.promos
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'))
  with check (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy page_content_admin_write on public.page_content
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'))
  with check (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));
alter policy settings_admin_write on public.settings
  using (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'))
  with check (exists (select 1 from public.legacy_profiles p where p.id=(select auth.uid()) and p.role='admin'));

commit;
