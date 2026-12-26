begin;

-- The live admin role source is public.user_roles through private.has_role().
-- Do not use legacy_profiles for current application tables.
revoke execute on function private.has_role(text) from public, anon;
grant execute on function private.has_role(text) to authenticated;

alter policy collab_select_admin on public.collaborations
  to authenticated
  using ((select private.has_role('admin')));

alter policy page_content_admin_write on public.page_content
  to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

alter policy promos_admin_write on public.promos
  to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

alter policy settings_admin_write on public.settings
  to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- settings is a key/value table. Only explicitly namespaced public keys
-- may be read without authentication; never expose arbitrary settings rows.
alter policy settings_public_read on public.settings
  using (key like 'public.%');

commit;