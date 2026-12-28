# WEMABEATZ263 catalogue permission hotfix

Date: 28 December 2026

## Production symptom

The homepage loaded, but the Store and beat catalogue API returned HTTP 502. Supabase Postgres logs identified the exact error as `permission denied for table beats` for the public catalogue query.

## Root cause

The `public.beats` table still had row-level security enabled and the `beats_public_read` SELECT policy for `anon` and `authenticated`, but the database role-level SELECT grants had been removed. RLS policies do not replace PostgreSQL table privileges, so PostgREST could not evaluate the public query.

## Repair

The migration `20261228170000_wemabeatz263_restore_public_beat_catalogue_select.sql` restores only SELECT to `anon` and `authenticated`. It does not disable RLS or grant write privileges. Published-row visibility remains controlled by the existing `beats_public_read` policy.

## Live verification

- `public.beats`: RLS remains enabled.
- `anon`: SELECT privilege verified.
- `authenticated`: SELECT privilege verified.
- Published catalogue rows: 170.
- Published bulk-eligible rows: 170.
- Active Basic licences: 170 at 2,999 cents each.
- Active Premium licences: 170 at 4,999 cents each.

The live database migration was applied and the role privilege checks were rerun successfully. A normal browser request to `/api/catalog` is still required to complete end-to-end HTTP verification.
