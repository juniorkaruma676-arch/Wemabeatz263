create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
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

  insert into public.user_roles (user_id, role)
  values (new.id, 'customer')
  on conflict do nothing;
  return new;
end;
$function$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

insert into public.site_settings (key, value, is_public)
values
  ('whatsapp_number', to_jsonb('+263713057303'::text), true),
  ('business_phone', to_jsonb('+263784762920'::text), true),
  ('ecocash_number', to_jsonb('0784762920'::text), true)
on conflict (key) do nothing;

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'basic_mp3' and t.code = 'basic';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'wav_lease' and t.code = 'premium';

update public.license_tiers lt
set terms = t.terms, rights = t.permissions, version = t.version, updated_at = now()
from public.license_templates t
where lt.code = 'exclusive' and t.code = 'exclusive';
