create or replace function public.prepare_profile_change_request()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_profile public.profiles%rowtype;
  v_field text;
  v_key text;
  v_value text;
begin
  if new.user_id is distinct from (select auth.uid())
     and not coalesce((select public.is_admin()), false) then
    raise exception 'You may only request a change to your own profile' using errcode = '42501';
  end if;
  if new.status <> 'pending' or new.reviewed_by is not null or new.reviewed_at is not null then
    raise exception 'A profile change request must start pending and cannot be pre-reviewed';
  end if;
  select * into v_profile from public.profiles where id = new.user_id;
  if not found then raise exception 'Customer profile not found'; end if;

  for v_key in select jsonb_object_keys(new.proposed_values) loop
    if not (v_key = any(new.requested_fields)) then
      raise exception 'Proposed values may contain only the requested fields';
    end if;
  end loop;

  new.old_values := '{}'::jsonb;
  foreach v_field in array new.requested_fields loop
    if not (new.proposed_values ? v_field) then
      raise exception 'A proposed value is required for every requested field';
    end if;
    v_value := new.proposed_values->>v_field;
    case v_field
      when 'full_name' then
        if char_length(btrim(coalesce(v_value,''))) not between 2 and 120 then
          raise exception 'Full name must contain 2 to 120 characters';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.full_name);
      when 'email' then
        if v_value is null or v_value !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
          raise exception 'Enter a valid email address';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.email);
      when 'phone' then
        if v_value is not null and char_length(v_value) > 32 then
          raise exception 'Phone number must be 32 characters or fewer';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.phone);
      when 'username' then
        if v_value is not null and v_value !~ '^[A-Za-z0-9_]{3,30}$' then
          raise exception 'Username must use 3 to 30 letters, numbers or underscores';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.username);
      when 'artist_name' then
        if v_value is not null and char_length(btrim(v_value)) not between 2 and 120 then
          raise exception 'Artist name must contain 2 to 120 characters';
        end if;
        new.old_values := new.old_values || jsonb_build_object(v_field, v_profile.artist_name);
      else
        raise exception 'Unsupported profile field';
    end case;
  end loop;
  return new;
end;
$function$;
revoke all on function public.prepare_profile_change_request() from public, anon, authenticated;
drop trigger if exists profile_change_requests_prepare on public.profile_change_requests;
create trigger profile_change_requests_prepare
before insert on public.profile_change_requests
for each row execute function public.prepare_profile_change_request();
