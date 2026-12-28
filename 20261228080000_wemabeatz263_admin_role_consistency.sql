-- Keep the owner/admin identity consistent across the profile and role mapping tables.
-- This migration is safe to re-run and does not change any profile role or grant admin access.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_provider text := coalesce(new.raw_app_meta_data->>'provider', '');
  v_full_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data->>'name'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_avatar text := coalesce(
    nullif(new.raw_user_meta_data->>'avatar_url', ''),
    nullif(new.raw_user_meta_data->>'picture', '')
  );
begin
  insert into public.profiles (
    id, email, full_name, country, phone, avatar_path, avatar_url,
    role, is_verified, member_code
  )
  values (
    new.id, new.email, coalesce(v_full_name, ''),
    nullif(new.raw_user_meta_data->>'country', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    null, v_avatar, 'user',
    new.email_confirmed_at is not null or v_provider = 'google',
    'WBZ-' || upper(substr(replace(new.id::text, '-', ''), 1, 10))
  )
  on conflict (id) do update
    set email = coalesce(public.profiles.email, excluded.email),
        full_name = case
          when btrim(coalesce(public.profiles.full_name, '')) = ''
            then excluded.full_name
          else public.profiles.full_name
        end,
        avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url),
        is_verified = public.profiles.is_verified or excluded.is_verified;

  -- Do not add a customer role to an account whose pre-provisioned profile
  -- already has an administrator role. The trigger never changes profile roles.
  if not exists (
    select 1
    from public.profiles p
    where p.id = new.id
      and p.role in ('admin', 'super_admin')
  ) then
    insert into public.user_roles (user_id, role)
    values (new.id, 'customer')
    on conflict do nothing;
  end if;

  return new;
end;
$function$;

-- Repair only the conflicting customer mapping for existing administrator
-- profiles. Keep each administrator's explicit admin mapping intact.
delete from public.user_roles ur
using public.profiles p
where ur.user_id = p.id
  and p.role in ('admin', 'super_admin')
  and ur.role = 'customer';

-- Document number generation is an internal helper called by guarded
-- SECURITY DEFINER order/approval RPCs. Customers must not call it directly.
revoke all on function public.generate_doc_code(text) from public, anon, authenticated;
