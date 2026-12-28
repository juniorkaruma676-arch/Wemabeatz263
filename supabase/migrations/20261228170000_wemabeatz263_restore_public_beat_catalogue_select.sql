-- Restore the table-level read grants required by the public Store API.
-- Row-level security remains enabled. The existing beats_public_read policy
-- restricts anon/authenticated users to published beats only.
grant select on table public.beats to anon, authenticated;
