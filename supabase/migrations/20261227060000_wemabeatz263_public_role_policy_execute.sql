-- Public-read policies retain a boolean admin override. Anonymous calls
-- return false because auth.uid() is null; this helper reveals no role records.
grant execute on function private.has_role(text) to anon, authenticated;
