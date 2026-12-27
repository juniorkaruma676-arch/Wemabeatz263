# WEMABEATZ263 Build Ledger

Last audited: 2026-12-27 (Harare)
Repository: `juniorkaruma676-arch/Wemabeatz263`
Production: `https://wemabeatz263.pages.dev`
Supabase project: `ykryezwminmmwhjmexjy`
Cloudflare Pages project: `wemabeatz263`
Default branch: `main`

> This ledger is evidence-driven. A checkbox is only marked complete after the implementation, execution path, and relevant verification have been inspected. A successful CI run or a configured provider flag is not proof of an end-to-end user journey.

## Phase 0 — Repository and infrastructure baseline

### Repository inventory

Audited the GitHub recursive tree: 61 tracked files (after adding the build ledger and five additive database migrations).

- Root/configuration: `.env.example`, `.github/workflows/ci.yml`, `.gitignore`, `DEPLOYMENT-START-HERE.md`, `FILE-BY-FILE.md`, `README.md`, `WEMABEATZ-NEW-PLATFORM.zip`, `index.html`, `package.json`, `vite.config.js`, `wrangler.toml`.
- Documentation: `docs/FILE-BY-FILE.md`, `docs/IMPLEMENTATION-STATUS.md`.
- Cloudflare Pages Functions: `functions/_shared/http.js`, `functions/_shared/paynow.js`, `functions/_shared/supabase.js`, `functions/api/admin/payment-proof.js`, `functions/api/admin/youtube-sync.js`, `functions/api/catalog.js`, `functions/api/download.js`, `functions/api/orders/create.js`, `functions/api/payments/manual.js`, `functions/api/payments/paynow.js`, `functions/api/payments/status.js`, `functions/api/webhooks/paynow.js`, `functions/beat/[slug].js`.
- Public assets/configuration: `public/_headers`, `public/_redirects`, `public/robots.txt`, `public/sitemap.xml`, `public/assets/brand-logo.webp`, `public/assets/bulk-deals-reference.webp`, `public/assets/producer-profile-reference.webp`, `public/assets/producer-street.webp`, and the four social/payment SVG icons in `public/assets/icons/`.
- Frontend: `src/config.js`, `src/main.js`, `src/styles.css`, `src/lib/api.js`, `src/lib/documents.js`, `src/lib/format.js`, `src/lib/player.js`, `src/lib/supabase.js`, `src/lib/toast.js`.
- Database: `supabase/migrations/0001_wemabeatz.sql`, `20261226171632_wema_genre_security_policy_hardening.sql`, `20261226172235_wema_align_live_admin_rls_and_public_settings.sql`, `20261226224105_wema_health_monitor_worker_permissions.sql`.
- Tests and YouTube Worker: `tests/platform.test.js`, `youtube-sync-worker/src/index.js`, `youtube-sync-worker/wrangler.toml`.

All tracked text/source/configuration files were fetched and statically searched. Binary artwork and the bundled ZIP were inventoried by type and size; the ZIP is a legacy distribution artifact and was not treated as executable source. A browser-driven click-through, third-party OAuth consent test, real email delivery test, and real purchase were not performed during this audit.

### Verified findings

| Area | Finding | Status |
|---|---|---|
| GitHub tree | 55 tracked files; current multi-file source is present | Audited |
| GitHub Actions | Latest visible run #69, commit `fadb39c17707df9aa519c75ed5b236220c800d9d`, completed successfully | Healthy |
| Cloudflare Pages | `main`, `npm run build`, output `dist`; latest inspected deployment for the OAuth flag is successful | Healthy |
| SPA routing | `public/_redirects` contains `/* /index.html 200` | Present |
| Security headers | nosniff, HSTS, Referrer-Policy, X-Frame-Options, Permissions-Policy present; no CSP | Incomplete |
| Google OAuth | Supabase Auth settings reported Google enabled; Pages production `VITE_GOOGLE_OAUTH_ENABLED=true` after the previous setting change and successful deployment | Configured, not end-to-end tested |
| OAuth callback | Client redirects to `/account`; no dedicated `/auth/callback` implementation or callback route handler | Missing |
| Admin route | `/admin` route and a limited admin panel exist; no Admin Studio link in desktop or mobile navigation | Incomplete/discoverability defect |
| Admin role source | Frontend reads `public.user_roles`; `public.profiles` has no role column; roles are `admin/customer` rather than `user/admin/super_admin` | Conflicts with target design |
| Admin server API | `functions/_shared/supabase.js` expects `SUPABASE_SERVICE_ROLE_KEY`; Pages production config has a `SUPABASE_SECRET_KEY` name instead. `/api/admin/youtube-sync` also expects `YOUTUBE_SYNC_URL` and `YOUTUBE_SYNC_SECRET`, which were not present in the inspected Pages production variables | Misconfigured server API contract |
| Profile immutability | Account form edits full name, country and phone; RLS permits owner profile update; no immutable-field trigger/change-request table | Critical gap |
| Storefront | `public.beats` contains 0 rows and 0 published rows; `youtube_imports` contains 170 public videos | No purchasable catalogue; video previews imported |
| Catalogue API | Ten-minute health-check records repeatedly report `/api/catalog` HTTP 502; Pages Function masks the underlying exception with a generic response | Critical, root exception not yet exposed |
| YouTube Worker | Cron is `*/10 * * * *`; its code runs health checks every tick and YouTube import at minute 0; required Worker secret binding names are present; latest DB sync observed at `2026-12-26T23:00:13Z` | Worker operating; imported data exists |
| Paynow | Active checkout option, Pages routes, webhook, helper, SQL provider constraint/RPC references, tests, env examples and documentation remain | Not removed |
| Storage | Existing buckets: `avatars` (private, 5 MiB), `beat-covers` (public, 8 MiB), `beat-previews` (public, 35 MiB), `beat-masters` (private, 50 MiB), `payment-proofs` (private, 12 MiB) | No `beat-stems` or `documents`; current master limit cannot meet 100MB+ requirement |
| Upload transport | Current admin upload uses standard Supabase Storage upload, hard-limited to 50 MiB masters; no TUS/resumable flow | Incomplete |
| Account business card | Existing card is a single-sided preview and single canvas PNG export; no 3D flip, QR, vCard, or two-face PDF export | Incomplete |
| Schema | Existing app schema is already deployed across four migrations and has legacy/current parallel tables | Must extend/reconcile; do not replay the initial schema |
| Email | Email/password reset/signup code exists; actual sender delivery has not been demonstrated; no SMTP delivery acceptance test is recorded | Unverified |
| Runtime UX | Catalogue has skeleton/empty-state code and YouTube embed player; storefront runtime currently fails at the API boundary | Critical path blocked |

### Important infrastructure mismatches

1. Pages Functions use the legacy `SUPABASE_SERVICE_ROLE_KEY` name while inspected Pages production settings store `SUPABASE_SECRET_KEY`. Admin server calls that rely on the default key in `sbRest()` can fail even though the Worker itself supports the newer secret key.
2. Pages admin YouTube route expects `YOUTUBE_SYNC_URL` and `YOUTUBE_SYNC_SECRET`; the Worker’s `SYNC_SECRET` is not automatically a substitute.
3. Pages production settings contain an anomalous `SUPABASE_URL.` secret variable. It is not referenced by the source.
4. The YouTube Worker successfully imports 170 videos, but `/api/catalog` returns 502. The current catch block suppresses the underlying exception, so the exact failing REST subrequest still requires runtime diagnostics.
5. The database has 0 manual beats and 0 published beats. The 170 imported YouTube records are previews only and do not grant resale rights.
6. The existing profile/auth schema, roles, payment statuses, storage buckets and legacy tables do not match the requested target schema. The next migration must be additive and preserve all existing IDs, orders and licensed files.

## R1–R12 delivery tracker

| Requirement | State | Evidence / remaining work |
|---|---|---|
| R1 Repository, plugin and infrastructure audit | [x] Baseline audit performed | Tree, source/configuration, four migrations, live DB metadata, storage buckets, Pages configuration, Worker schedule/bindings and latest CI/deployment inspected. Dynamic flows and inaccessible third-party settings still require dedicated tests. |
| R2 Google and email authentication | [~] | OAuth flag is enabled and provider is reported enabled; implement `/auth/callback`, use exact callback redirect, validate session exchange, ensure Google profile provisioning and verify actual consent/return. Verify SMTP with delivered signup/reset email. |
| R3 Admin RBAC and Admin Studio | [~] | Migrate to authoritative profile role, update all RPC/API/RLS checks, show Admin Studio in nav, complete tabs, fix Pages secret names and test IDOR/unauthenticated access. |
| R4 Public store and YouTube | [~] | Repair 502 catalogue API; verify all published rows; implement admin paste-URL import, RSS/Data API fallback, draft queue, YouTube player cards, hybrid audio and tested search/filter behaviour. |
| R5 Executive account and digital card | [ ] | Implement account tabs, two-sided responsive card, QR, vCard, PNG export and two-side print/PDF. |
| R6 Immutable identity and change requests | [~] | Add DB trigger, request table, owner insert/read and admin-only review, atomic approve/reject, notifications and audit. |
| R7 Remove Paynow and manual approval lifecycle | [ ] | Remove Paynow code/routes/config/UI/tests/docs, migrate payment checks safely, implement manual/free workflow, accepted terms snapshots, receipts and approval-triggered delivery. |
| R8 Real analytics and event telemetry | [ ] | Add rate-limited beat events, admin-only analytics views, KPIs/charts/CSV and verify all values against DB records. |
| R9 Database/RLS/storage architecture | [~] | Additive, ordered, idempotent schema upgrade; roles; requests; tier/agreement/receipt/event/settings tables; functions; RLS; storage policies/buckets; preserve existing schema. |
| R10 Security/privacy/performance/mobile | [ ] | Add CSP, test 360/768/1440 widths, XSS/IDOR/CORS/RLS attacks, signed URLs, accessibility and error handling. |
| R11 Deployment and operations docs | [ ] | Update README, ledger, deployment checklist, environment contract, OAuth/YouTube/SMTP instructions and promotion SQL. |
| R12 Acceptance matrix | [ ] | Run all 20 acceptance tests with explicit PASS/FAIL/MANUAL-CONFIG-REQUIRED evidence after implementation. |

## Mandatory acceptance test matrix

A test is not PASS merely because source code contains a function or setting.

| # | Acceptance test | Current result |
|---:|---|---|
| 1 | Guest storefront and published beats/clean empty state | FAIL — production catalogue API health check returns HTTP 502; database has 0 published beats |
| 2 | Google button visible on sign-in and sign-up | MANUAL-CONFIG-REQUIRED — flag and provider are enabled; browser render not verified |
| 3 | Google redirect and callback without loop/404 | FAIL — no dedicated `/auth/callback`; redirect currently targets `/account` |
| 4 | Signup auto-provisions normal profile | PARTIAL — current trigger creates profile + customer role; target role/verified/avatar semantics not present |
| 5 | Admin sees Admin Studio immediately | PARTIAL — `/admin` route exists but no nav entry; role comes from `user_roles`; limited tabs |
| 6 | Non-admin blocked by route, RPC, REST and RLS | PARTIAL — current role policies/RPC guards exist; full adversarial IDOR matrix not run |
| 7 | Direct upload + published store listing | FAIL — source supports simple cover/preview/master upload; no published beat exists and catalogue API is failing |
| 8 | 50–100MB+ resumable stem upload | FAIL — no stems bucket/TUS flow; masters capped at 50 MiB |
| 9 | Paste YouTube URL, parse metadata and publish | FAIL — current UI accepts only a video ID on manual upload; no paste-URL metadata backend |
| 10 | Idempotent YouTube batch channel sync | PARTIAL — Worker has playlist pagination/upsert; 170 imported; end-to-end admin button route has missing Pages env contract |
| 11 | Store search/filter/player, no internal metadata | PARTIAL — static code contains catalogue and player; public API currently 502; full UX/security pass not run |
| 12 | Executive account + two-sided digital card | FAIL — single-sided logo/name card only; no flip/QR/vCard/two-sided print PDF |
| 13 | Immutable fields blocked by DB trigger | FAIL — profile form and owner update policy permit edits; no trigger exists |
| 14 | Profile change request and atomic approval | FAIL — table/workflow absent |
| 15 | No Paynow references or active flow | FAIL — Paynow remains in UI, API, SQL, tests, docs and env example |
| 16 | Free non-profit auto-approval, receipt, licence | FAIL — no free-tier lifecycle, receipt table or generated certificate flow |
| 17 | Paid manual proof, approval, receipt and signed file | PARTIAL — private payment-proof bucket and manual review exist; complete new receipt/agreement flow not implemented |
| 18 | Exclusive approval atomically blocks resale | PARTIAL — existing schema has exclusive-related status logic, but requested approval flow and acceptance test not demonstrated |
| 19 | Other users cannot access receipts/proofs/masters | PARTIAL — private master/payment-proof buckets and owner/admin policies exist; receipts/documents bucket and full IDOR test absent |
| 20 | Admin analytics, telemetry, CSV exports | FAIL — current overview is basic counts; no complete event analytics or exports |

## Phase 1 — Database migration plan

The live database already has `profiles`, `user_roles`, `beats`, `beat_licenses`, `license_templates`, `orders`, `order_items`, `payments`, `license_documents`, `beat_favourites`, `beat_likes`, `notifications`, `audit_logs`, `youtube_imports`, `youtube_view_snapshots`, `settings`, `site_content`, and historical legacy tables. Four migrations are already recorded.

To avoid an out-of-order migration version collision with the existing `0001_wemabeatz.sql`, Phase 1 must use a new timestamped migration (for example `20261227010000_wemabeatz263_full_schema.sql`), not a new file lexically earlier than the deployed migration history.

Phase 1 must:
- extend `profiles` with authoritative role, identity, verification, suspension, member and public-card fields while migrating the existing administrator role without losing access;
- add DB-enforced immutable identity fields and an identity-change request workflow;
- add tier, immutable licence-agreement, receipt, site-settings and beat-event data structures without duplicating current orders, notifications or audit history;
- implement narrowly scoped helper/RPC functions with explicit execute grants and fixed search paths;
- align existing admin policies/helpers with the chosen authoritative role while preserving owner isolation;
- add private stems/document buckets and policies, retaining existing buckets and paths;
- retain Paynow during the schema transition; remove it only after the replacement manual/free checkout path is ready and tested.

No production migration is considered complete until the migration file has been committed, its SQL has been reviewed, it has been applied in the intended environment, schema/RLS/advisor checks have been rerun, and existing account/order/file access has been regression-tested.

## Release gate

Do not mark R1–R12 complete and do not sign off until every acceptance test above has a final verified PASS or a precise MANUAL-CONFIG-REQUIRED explanation, all live issues are resolved, and the final whole-repository reference/route/column/storage/security audit is complete.


## Phase 1 — additive database foundation applied and verified

### Applied migration history

The production Supabase migration history now includes the following additive database work. The full-schema source file is supabase/migrations/20261227010000_wemabeatz263_full_schema.sql; follow-up migrations capture corrective fixes discovered by rollback-only runtime tests.

| Migration source file | Database migration version | GitHub commit | Result |
|---|---|---|---|
| 20261227010000_wemabeatz263_full_schema.sql | 20261226235859 | 4ca23e2b77d35cfef3a3fbfd7cc294389aac5efc | Applied |
| 20261227020000_wemabeatz263_approval_digest_qualification.sql | 20261227000041 | 46f201bfc38535f50a6ebc2a64236eeabcb768ab | Applied |
| 20261227030000_wemabeatz263_policy_refinement.sql | 20261227000135 | c4ecb4ded432a281b2d21b1aaa842473ab3dc3a2 | Applied |
| 20261227040000_wemabeatz263_profile_request_guard.sql | 20261227000331 | 92dc59fb9353d85ddcd49e571331f7d78d0c7f0c | Applied |
| 20261227050000_wemabeatz263_profile_contacts_and_terms_alignment.sql | 20261227000424 | 5e2229049699794d85b5101f08688c09f6d264ee | Applied |

### Database capabilities implemented

- Added profiles.role values user, admin and super_admin; backfilled existing rows from the deployed user_roles admin record without promoting or demoting unrelated accounts. Verified one admin and one normal user remain.
- Added profile email, username, artist name, member code, avatar URL, verification and suspension fields, and preferences. New-user trigger preserves existing admin role; external Google avatar URLs now populate avatar_url, not the Storage path column.
- Added public.is_admin() and changed private.has_role('admin') compatibility checks to use the profile role source.
- Added protect_immutable_profile_fields() trigger. The normal-user rollback test verified an attempted full-name change raises SQLSTATE 42501; the admin path was allowed inside a rolled-back test.
- Added profile change requests, database-generated prior-value snapshots, a fixed field allowlist, request validation, admin approval/rejection RPC, notification and audit writes. A simulated owner request with a forged old_values payload returned the actual prior value captured by the trigger. Approval applied to a temporary test row, emitted an audit record, and was rolled back.
- Added active license_tiers for Free Non-Profit, Basic MP3, WAV, Unlimited and Exclusive. Basic/WAV/Exclusive terms and permissions were subsequently aligned to the existing production license_templates; no invented new paid price was introduced for quote-only tiers.
- Added license_agreements, receipts, beat_events, site_settings and internal document sequences.
- Added 10-second visitor/event debounce to record_beat_event(), restricted it to published beats and approved event types, and kept the event table admin-readable only.
- Added approve_order_atomic(): it uses the existing paid-order licence-document trigger, issues a receipt and agreement, records notification and audit data, and applies exclusive status to a current beat only after approval. Retry behavior is idempotent.
- Reconciled the live order_items table, which had empty legacy foreign keys and did not contain columns used by the deployed create_order() function. Because the table had zero rows at migration time, its order and beat foreign keys were safely moved to current orders and beats; missing line-item fields were added. A price-sync trigger converts 2,999 cents to USD 29.99.
- Added beat-artwork (public artwork only), beat-stems (private, 100 MiB metadata limit), and documents (private) buckets. Existing masters and payment proofs remain private. The stems bucket has admin write only and no direct customer-read policy; Phase 5/6 must implement authenticated entitlement checks followed by short-lived signed URLs and resumable TUS uploads.
- Added public site settings for business email, brand, website, channel and social handles, plus the already configured business, WhatsApp and EcoCash contact numbers.
- Refined policies on new sensitive tables to avoid duplicate permissive policies. Added admin-only reads on platform health records and explicit API denial on sequence counters.

### Phase 1 verification evidence

| Test | Result |
|---|---|
| Migration SQL committed and fetched back in full | PASS |
| Supabase migration execution | PASS — five migrations recorded |
| Required new tables and storage buckets exist | PASS |
| Existing admin role preserved and public.is_admin() true for admin | PASS |
| Normal user sees own profile only; cannot read other profile, receipt or licence rows | PASS |
| Admin can see all two profile rows and private health records | PASS |
| Anonymous role reads active licence tiers/public settings but sees zero private storage objects | PASS |
| Immutable full_name change blocked for normal user by DB trigger | PASS |
| Normal user profile-change request is accepted; server overwrites client-supplied old values | PASS |
| Admin profile-change approval applies allowed fields, notification/audit path executes | PASS in rollback-only transaction |
| Order line currency synchronisation (2,999 cents → 29.99 USD) | PASS in rollback-only transaction |
| Atomic approval creates one receipt and one agreement | PASS in rollback-only transaction |
| Repeated order approval creates no duplicate receipt, agreement, notification or audit row | PASS in rollback-only transaction |
| GitHub Actions latest visible run | PASS — run #79, commit 5e2229049699794d85b5101f08688c09f6d264ee |

No test order, test beat, test profile change or receipt was retained in production: every test transaction ended with ROLLBACK.

### Remaining Phase 1 / R9 work

- The current schema and admin checks are implemented, but a whole-database policy matrix across every legacy table and every function is not yet complete. Existing Supabase advisor warnings remain for older tables/policies and SECURITY DEFINER RPCs; review the function guards individually instead of removing security-definer privileges blindly.
- Email change requests are accepted and captured, but approve_profile_change_atomic() intentionally refuses direct profile-only email updates. Phase 2 must complete the verified Supabase Auth administrative email-change flow so login identity and profile email cannot diverge.
- beat_events is schema-ready; the public player and authenticated client have not yet been wired to call the debounced RPC.
- Stems/documents buckets exist, but the TUS upload workflow, server-side signed URL generator and buyer entitlement endpoint are not yet implemented.
- Existing SUPABASE_SERVICE_ROLE_KEY vs SUPABASE_SECRET_KEY and YOUTUBE_SYNC_URL vs YOUTUBE_SYNC_SECRET configuration mismatches still affect admin Pages Function routes. Do not expose a privileged key in browser code.
- The storefront API is still returning HTTP 502. The catalogue function explicitly uses the public anon key for its two REST reads; the shared service-key mismatch does not by itself prove the catalogue failure cause. The function currently masks its underlying REST exception. Phase 3 must add safe server diagnostics and correct the failing request before storefront acceptance.
- Email delivery has not been tested against an actual SMTP sender; the legal templates need owner/legal review before treating them as production-ready agreements.

### Operational status after Phase 1

- Supabase project: ACTIVE_HEALTHY.
- Ten-minute health records: 7 rows observed; latest record at 2026-12-27T00:00:10.964Z, status critical.
- Latest health record checks: website HTTP 200; Google Auth provider reachable and enabled; YouTube database access healthy; GitHub CI healthy; catalogue API critical with HTTP 502.
- YouTube Worker sync: 170 public imports; latest sync at 2026-12-27T00:00:14.117Z.
- Manual/current beats: 0; published manual beats: 0.
- Latest GitHub Actions run visible: #79 succeeded at commit 5e2229049699794d85b5101f08688c09f6d264ee.


## Phase 2 — authentication, role resolution and identity portal implementation

### Source changes committed

- `src/lib/supabase.js`: disabled implicit URL parsing so the dedicated application callback controls PKCE/hash processing; persistent sessions, refresh and PKCE remain enabled.
- `src/main.js`: email signup, Google OAuth and password reset now redirect to `/auth/callback`. Added PKCE code exchange, implicit hash-token fallback, safe internal destination validation, password-recovery handling, loading state and human-readable callback errors.
- `src/main.js`: `refreshUser()` loads the full profile before initial render and derives administrator access only from `profiles.role` (`admin` or `super_admin`) and the suspension flag.
- `src/main.js`: Admin Studio is conditionally exposed in desktop navigation, mobile navigation and My Account for administrator profiles.
- `src/main.js`: My Account displays name, email, phone, username/artist name and member code as locked identity details. The profile form only updates country preference. Customers can submit field-specific identity requests.
- `src/main.js`: Admin Studio has an Identity Requests tab with review actions calling `approve_profile_change_atomic`. PostgreSQL captures prior values rather than trusting browser-submitted data.
- `src/styles.css`: added locked-identity, request-review, callback, Admin Studio navigation and high-contrast Google button styling, including mobile and reduced-motion rules.
- `functions/_shared/supabase.js`: server actions prefer `SUPABASE_SECRET_KEY`, support the legacy service-role JWT, correctly send modern `sb_secret_` keys as `apikey` only, and resolve admins from active `profiles.role`.
- `functions/api/admin/payment-proof.js`: payment-proof signed URL creation supports the current Supabase secret-key name and legacy key name.

### Deployment and CI

- Latest GitHub Actions run #91 succeeded on commit `909453d817fe92766caaae6a046f6e67c9b46ff2`.
- Latest inspected Pages production deployment `74b53a09-272a-4c54-84c5-fd116f54f6e9` completed successfully for that commit.
- Cloudflare Pages production and preview `VITE_GOOGLE_OAUTH_ENABLED` were restored to `true` and read back successfully.

### Phase 2 verification

| Test | Result |
|---|---|
| JavaScript syntax and automated tests | PASS — latest CI run #91 |
| Cloudflare Pages production build/deploy | PASS — deployment `74b53a09-272a-4c54-84c5-fd116f54f6e9` |
| Google OAuth production flag readback | PASS — `true` in production and preview |
| Frontend admin-role source | PASS — `profiles.role` only |
| Desktop/mobile Admin Studio visibility conditions | PASS — statically inspected |
| Admin Studio link inside My Account | PASS — statically inspected |
| `/auth/callback` SPA route | PASS — existing SPA catch-all serves the app shell |
| PKCE exchange, hash fallback and safe destination code | PASS — source and syntax verified; actual provider round-trip remains manual |
| Password-reset callback code | PASS — source and syntax verified; actual email round-trip remains manual |
| Google button visible/clickable in physical mobile and desktop browsers | MANUAL-CONFIG-REQUIRED — rendered browser test not available |
| Supabase Auth Redirect URL allowlist includes `https://wemabeatz263.pages.dev/auth/callback` | MANUAL-CONFIG-REQUIRED — not readable through connected project tools; verify in Supabase Auth URL Configuration |
| Signup verification and password-reset email delivery | MANUAL-CONFIG-REQUIRED — SMTP delivery has not been tested |
| Database identity trigger and request approval paths | PASS in rollback-only SQL tests from Phase 1 |
| Actual browser-based customer request and admin review | MANUAL-CONFIG-REQUIRED — code is deployed but browser interaction not run |

### Phase 2 remaining work

- Email requests are not exposed in the customer form. The database RPC refuses profile-only email changes so `profiles.email` cannot diverge from `auth.users.email`. A server-side Auth Admin API update with compensation handling is still needed.
- Add and verify `https://wemabeatz263.pages.dev/auth/callback` in Supabase Auth Redirect URLs. The Google Cloud authorized redirect remains `https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback`; these are different OAuth hops.
- Actual Google consent/return, browser rendering, and actual SMTP delivery remain untested.
- Admin Studio is still a limited console plus identity-request review; full uploads, payment approvals, user management, settings and analytics remain later phases.

## Phase 3 — storefront API recovery and YouTube draft intake

### Verified production fixes

- Root cause of the public Store API 502 was an RLS permission failure: the public read policies call `private.has_role('admin')`, but the profile-role migration had revoked that helper's EXECUTE privilege from the anonymous database role. Supabase edge logs recorded `GET /rest/v1/beats` returning HTTP 401 / PostgREST `42501`; `youtube_imports` requests returned HTTP 200.
- Added and applied `20261227060000_wemabeatz263_public_role_policy_execute.sql`, granting EXECUTE to anon/authenticated. A rollback-only test under `SET LOCAL ROLE anon` verified `private.has_role('admin') = false` while public read queries returned normally. No role records or admin data are exposed by the helper.
- Increased `functions/api/catalog.js` YouTube import read cap from 100 to 1,000 to cover the current full channel database (170 public imports) rather than silently truncating at 100.
- The last recorded health check after the database permission fix was 2026-12-27 00:20:11 UTC, overall `warning`: website 200; catalogue API `ready`/200; Google Auth reachable and enabled; YouTube database access healthy; GitHub CI probe warning on public API HTTP 403. This check predates the deployment increasing the catalog query cap, so the exact post-deploy preview count still requires the next scheduled monitor row.

### YouTube URL import and draft staging

- Added `public.youtube_store_queue` in `20261227070000_wemabeatz263_youtube_store_queue.sql`. It is admin-only through `public.is_admin()` RLS and has video ID, original/clean title, description, artwork, publish time, duration, BPM, musical key, artist tags, genre, mood tags, metadata source, draft/ready/published/ignored status and an optional beat link.
- Added `functions/api/admin/youtube-lookup.js`: accepts standard YouTube watch, youtu.be, Shorts, Music YouTube, embed/live URLs and raw 11-character IDs. It calls the YouTube Data API v3 server-side, falls back to the already imported public YouTube row, then YouTube oEmbed; extracts clean title, BPM, key, artist tags, duration and thumbnail metadata. No YouTube API key is returned to the browser.
- Added `functions/api/admin/youtube-save-draft.js`: administrator-only validation and idempotent upsert into the private queue. It rejects already-published source entries, validates thumbnail hosts and BPM, and saves only a `draft` state. It explicitly does not create a saleable beat without authorized master files/licence data.
- Added Admin Studio UI in `src/main.js`: URL/video-ID lookup, metadata preview, editable store title/genre/BPM/key/artist/mood suggestions, save-as-draft action, and a private draft queue. Added responsive styles in `src/styles.css`.
- Added automated tests covering video URL extraction, invalid hosts/IDs, ISO duration parsing, BPM/key/artist extraction, catalogue cap, admin-only lookup/draft endpoints and the queue migration.
- Latest CI run #107 passed: `https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52031097428`, commit `f180bbc9850187486049e91d62e71cfd4dafda6f`.
- Latest observed Pages deployment for that commit: `3da1f34c-bea5-4180-b760-19dc78f72b8e`, deployment stage `success`.

### Phase 3 remaining work

- The public catalogue API is now healthy in the recorded monitor. A newer check is still needed to confirm the 1,000-row query is deployed and all 170 rows are returned (the 00:20 health row observed 100, before the cap update deployment completed).
- The channel currently has 170 public imported preview records; latest database sync readback was `2026-12-27 00:00:14.117+00`. The ten-minute Worker monitor is configured to call the public catalogue and the hourly sync remains configured; the next fresh log/health row should confirm execution beyond this recorded timestamp.
- The existing Admin Studio `Sync channel now` route is still not fully configured end-to-end because its Pages Function expects `YOUTUBE_SYNC_URL` and `YOUTUBE_SYNC_SECRET`; no production URL/binding pair has been verified for direct manual invocation. The Worker cron continues the scheduled channel sync.
- Drafts are not yet publishable to public Store as saleable beats. Phase 6 must connect a draft to an existing authorized master/upload record and active `beat_licenses`, or provide a complete upload workflow, before setting the beat to published. No video-only paid listings are allowed.
- Store search/filter/player behavior still needs a browser interaction and responsive acceptance pass. The existing hybrid YouTube embed path and stream/preview cards are present in source, but a real device test has not been run.
- Manual published inventory remains zero. The site should show the real YouTube previews and a clean no-saleable-beats empty state rather than fabricated products.

### Acceptance matrix updates

| Test | Current result |
|---:|---|
| 1. Guest catalogue loads or shows a truthful empty state | PARTIAL PASS — health row shows API `ready`/200 and 0 manual beats; 170 YouTube rows exist; confirm the latest post-deploy preview count in the next health row/browser |
| 9. YouTube URL metadata lookup and draft save | PASS — backend/UI code committed, parser tests passed, CI #107 green; live admin-authenticated browser submission not yet performed |
| 10. Hourly idempotent channel sync | PARTIAL PASS — Worker imports all channel uploads and 170 public rows exist; admin manual-trigger action still lacks verified Pages URL/secret wiring |
| 11. Guest search/filter/player with no internal metadata | PARTIAL — relevant source is present, but the end-to-end browser and mobile acceptance test remains outstanding |

## Phase 4 — interactive digital business card

### Implemented in the existing account portal

- `src/main.js`: replaced the previous single-sided membership logo card with an official two-sided front/back digital business card. The front renders the account's current name, role, verified/member label, member code and brand. The back contains official business contact channels, website and a QR link to the WEMABEATZ site.
- `src/main.js`: added Flip Card, Copy Share Link, Save Contact (.vcf), Download Card (PNG) and Print / Save PDF actions. vCard output uses VCARD 3.0, and the PNG renderer uses a 2400×760 Canvas with both sides and a QR image/fallback.
- `src/styles.css`: implemented the 3D flip, responsive 360px/mobile layout, reduced-motion behavior and two-face 85×55mm print presentation.
- `tests/platform.test.js`: added regression checks for both card faces, QR URL, VCARD 3.0, Canvas PNG export, print action and CSS flip/print styles.

### Phase 4 verification still outstanding

- The renderer, actions and styles have been committed, but a real mobile and desktop browser interaction was not performed. External QR image loading and Canvas CORS behavior must be tested in a real browser before marking the PNG/QR path fully accepted.
- The print media layout was corrected to print both card faces side-by-side. Actual physical print/PDF output still needs manual confirmation.
- The card is a real browser-rendered two-sided contact card; it is not yet a downloadable contact photo generated by a remote rendering service.

## Phase 5 — manual/offline payment database and account proof submission groundwork

### Applied database changes

- `20261227080000_wemabeatz263_manual_proof_and_approval.sql`: makes the `payment-proofs` Storage bucket private, limits proof uploads to image/PDF types (20 MiB), applies owner-folder insert/read policies and admin-read policies, and adds an approval wrapper to issue receipt/agreement documents.
- `20261227090000_wemabeatz263_manual_payment_submission.sql`: adds an owner-checked `submit_manual_payment_proof()` RPC, creates/reuses a `manual_offline` payment record, sets the order to `pending_payment_review`, writes an audit record, and notifies administrators.
- `20261227100000_wemabeatz263_manual_payment_contract_fixes.sql`: extends provider-check compatibility and supplies non-null merchant references for offline payment records.
- `20261227110000_wemabeatz263_atomic_manual_approval.sql`: makes the administrator decision and receipt/agreement issuance one transaction. The approval wrapper locks the payment and order, marks them paid, uses the existing ticket/licence-document trigger, invokes `approve_order_atomic()`, and records audit/notification data. Rejection requires a reason and records it.
- `20261227120000_wemabeatz263_payment_proof_object_and_instructions.sql`: requires the submitted proof path to exist in the private bucket and adds public manual instructions using the existing EcoCash recipient, official support email and WhatsApp contact. It explicitly says payment is not confirmed until administrator approval.
- `src/main.js`: adds an account-level manual proof form for orders awaiting payment review. It validates file MIME/size, uploads into the owner/order-specific private folder, and calls `submit_manual_payment_proof()`.
- `src/main.js`: changes Admin Studio payment approval to call `admin_review_manual_payment_with_receipt()` so successful approval produces the receipt/agreement in the same transaction.

### Phase 5 verification and outstanding work

- The owner proof submission RPC has been exercised in a rollback-only transaction; test records are not retained.
- The proof object-existence check means a customer cannot submit only a guessed Storage path as proof. The Storage insert policy requires an authenticated customer's own user/order folder and a pending order.
- The manual approval workflow has rollback-only test coverage in the SQL execution path; the final live transaction/receipt output should be rechecked in the latest Supabase migration state before treating all order approval edge cases as fully accepted.
- Manual-payment instructions are seeded using the existing EcoCash and support contact values; no new bank or third-party payment recipient was invented.
- The current public Checkout creation path still contains a Paynow redirect/integration. It has not been removed because the replacement manual/free order-creation flow is not yet fully wired into the existing checkout form and confirmed against a real order. Paynow removal remains incomplete; do not mark R7 complete.
- Actual end-to-end paid checkout, proof upload from mobile, admin proof preview, approval, receipt delivery and signed audio entitlement download remain manual acceptance tests.
- No automatic email delivery has been established. SMTP/Resend configuration and actual delivery testing remain outstanding.

### Current Phase 5 status

| Requirement | Status |
|---|---|
| Private payment proof bucket and owner/admin policies | PASS — database policies applied; browser upload not yet device-tested |
| Owner-only manual proof submission RPC | PASS in rollback-only SQL test; live browser journey not yet verified |
| Atomic admin approve/reject and receipt/agreement creation | IMPLEMENTED; production rollback test and browser acceptance still required |
| Public manual payment instructions | PASS — current configured EcoCash/contact values seeded |
| Checkout creates manual/free order without Paynow | NOT COMPLETE |
| Paynow scripts/routes/redirects removed | NOT COMPLETE — old flow remains until replacement checkout is wired |
| Signed private master/stem download entitlements | NOT COMPLETE |
| Receipt/license PDF generation and email delivery | PARTIAL — database snapshots and existing ticket/license document flow retained; PDF/email verification outstanding |

---

# v2 Principal Engineering Audit — 27 December 2026

> Current authoritative baseline. This v2 audit supersedes older status statements above wherever they conflict. Historical v1 phase notes are retained as an audit trail; they are not proof that the present production source or every acceptance journey is complete. No application source file or database object was changed during this fresh Phase 0 review. The only Phase 0 write is this ledger update.

## v2 Phase 0 — repository and infrastructure snapshot

### GitHub source baseline

- Repository: juniorkaruma676-arch/Wemabeatz263
- Branch: main
- Recursive Git tree SHA inspected: 1d718b9e2dc883e2719af954fbac6b50b0f924c4
- Tracked files: 70 (65 text/source/config/documentation files and 5 binary image/archive assets).
- Last observed GitHub Actions run: #120 — success, for the same head commit.
- Latest observed Cloudflare Pages deployment: e7d10d52-bf3e-4eaa-ac78-87ad1b350dcf, stage success, commit 1d718b9e2dc883e2719af954fbac6b50b0f924c4.
- CI currently performs Node 22 install, npm test and npm run build. Automated tests are source/Node tests; they do not replace live browser, device, OAuth or order-fulfilment tests.

The recursive tree was inventoried, binary assets identified by path/type/size, and the principal runtime sources, client libraries, Cloudflare Pages Functions, migrations, tests, deployment configuration and operational documentation inspected. The most relevant source paths are:

- src/main.js (1,810 lines), src/styles.css (773 lines), src/config.js
- src/lib/player.js, src/lib/api.js, src/lib/supabase.js, src/lib/documents.js, src/lib/toast.js, src/lib/format.js
- functions/_shared/http.js, functions/_shared/supabase.js, functions/_shared/paynow.js
- functions/api/catalog.js, functions/api/orders/create.js, functions/api/payments/*, functions/api/webhooks/paynow.js, functions/api/download.js, functions/api/admin/*, functions/beat/[slug].js
- youtube-sync-worker/src/index.js, youtube-sync-worker/wrangler.toml
- supabase/migrations/*, tests/platform.test.js, .github/workflows/ci.yml
- index.html, public/_redirects, public/_headers, .env.example, wrangler.toml, package.json, README.md, DEPLOYMENT-START-HERE.md, BUILD_LEDGER.md, file maps and implementation status documentation.

Binary assets include the brand logo, bulk deals artwork and two producer images, plus the repository ZIP. SVG social/payment icons are source assets, not executable JavaScript. A whole-repo reference cross-check remains a later required Phase 8 gate; this baseline scan is not that final proof.

### Live Cloudflare Pages configuration

Production project wemabeatz263 is connected to main, builds with npm run build and publishes dist. Production and Preview are not configured identically.

Current production plain/secret binding names read back from Cloudflare:

- Public/runtime names observed: SITE_URL, SUPABASE_ANON_KEY, SUPABASE_URL.
- Secret binding names observed: SUPABASE_SECRET_KEY, SYNC_SECRET, YOUTUBE_API_KEY, YOUTUBE_CHANNEL_HANDLE.
- An anomalous SUPABASE_URL. binding also exists.
- VITE_GOOGLE_OAUTH_ENABLED is absent from the current production binding list.
- VITE_GOOGLE_OAUTH_ENABLED=true exists in Preview, not Production.
- Production also did not show SUPABASE_SERVICE_ROLE_KEY, YOUTUBE_SYNC_URL, YOUTUBE_SYNC_SECRET, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_SITE_URL, or the VITE YouTube channel variables in the same configuration read.

Cloudflare's API does not reveal secret-text values in this readback. The names above prove only that bindings exist, not that each secret value is non-empty or valid. Do not copy a privileged value to Vite/browser variables.

### Live Supabase project and migration history

- Project ref: ykryezwminmmwhjmexjy
- Project URL: https://ykryezwminmmwhjmexjy.supabase.co
- Applied migration history contains 16 versions, from 20261226134343 through 20261227003711.
- No Supabase Edge Functions were listed. Server APIs are Cloudflare Pages Functions; channel import/health is a separate Cloudflare Worker.
- Current profile rows: one admin, one user, both active; no super_admin row was observed.
- The database contains both current and legacy/duplicate models, including profiles/legacy_profiles, beats/legacy_beats, orders/legacy_orders, notifications/legacy_notifications, site_content/page_content, licenses/license_templates/license_tiers and multiple favourites/likes structures.
- Current inventory counts: 170 public youtube_imports; 0 canonical beats; 0 published beats; 0 youtube_store_queue rows; 0 orders; 0 payments; 0 receipts; 0 license_agreements.
- The 170 channel imports are genuine public YouTube records. They are not published public.beats rows and do not have approved master files or saleable beat_licenses rows.

### Current Storage buckets

| Bucket | Visibility | Configured file limit | Current purpose/status |
|---|---|---:|---|
| avatars | Private | 5 MiB | Avatar image storage |
| beat-artwork | Public | 8 MiB | Public artwork |
| beat-covers | Public | 8 MiB | Existing uploader's public artwork bucket |
| beat-masters | Private | 50 MiB | Paid master files; no 100MB+ resumable client flow |
| beat-previews | Public | 36 MiB | Public preview audio |
| beat-stems | Private | 100 MiB | Bucket exists; TUS upload and entitled signed downloads remain incomplete |
| documents | Private | 20 MiB | Existing private PDF documents |
| payment-proofs | Private | 20 MiB | Private proof uploads and owner/admin policies exist |

The v2 request names wema-documents, which is not currently present. The live documents bucket is the current private document bucket. A bucket migration/rename or compatibility decision must precede code that assumes wema-documents.

### Current health-monitor snapshot

The latest observed row was 2026-12-27 02:20:11.679 UTC — healthy:

- Website: HTTP 200.
- Catalogue API: healthy/ready, 0 published/manual beats and 170 YouTube previews.
- Google Auth endpoint: reachable, Google provider enabled.
- YouTube database access: healthy; most recent sync at 02:00 UTC.
- GitHub CI probe: healthy, most recent run it could read reported success.

This proves that the site origin and catalogue endpoint respond. It does not prove a guest sees purchasable beat cards, a Google consent flow works in a browser, or a user can complete checkout.

## v2 verified root-cause map — BUG-01 through BUG-26

Legend: Confirmed means the source/config/database path demonstrates the defect; Partial means some groundwork exists but the complete user journey is absent; Manual means visual/device or third-party interaction still requires a real browser/dashboard test.

| Bug | Current root cause and evidence | Current status |
|---|---|---|
| BUG-01 | src/config.js:13 defaults VITE_GOOGLE_OAUTH_ENABLED to false; src/main.js:646-666 renders the Google button only when that flag is true. Current Cloudflare Production readback has no such variable, while Preview has true. | Confirmed production configuration defect |
| BUG-02 | functions/_shared/supabase.js supports SUPABASE_SECRET_KEY as a fallback. However functions/api/payments/manual.js, download.js and Paynow start/status/webhook endpoints explicitly require/read SUPABASE_SERVICE_ROLE_KEY. Current Pages Production readback has SUPABASE_SECRET_KEY, not the legacy service-role variable. youtube-sync.js separately requires YOUTUBE_SYNC_URL and YOUTUBE_SYNC_SECRET, which were absent from production binding list. | Confirmed key-contract mismatch; verify actual non-empty secret values server-side |
| BUG-03 | src/main.js:384 beatPage(slug) searches only state.catalog.beats by slug; functions/beat/[slug].js also queries beats.slug only. currentCatalogue() creates pseudo records for imports, but they are not database products. Current beats count is zero. | Confirmed |
| BUG-04 | src/main.js:182 trackCard() marks unlinked imports videoOnly and changes the product URL, label and action into off-site YouTube navigation rather than a licence CTA. | Confirmed |
| BUG-05 | src/main.js:157 joins manual beats with youtube_imports only for view/like stats, then returns separate yt-{video_id} pseudo-preview objects without licences or price. chooseBulk() at src/main.js:970-977 queries only state.catalog.beats and requires an active licence row. The 170 imports cannot appear in bulk selection. | Confirmed split-catalogue root cause |
| BUG-06 | src/main.js:1080 adminUpload() uses direct .upload() for artwork/preview/master, caps master files at 50 MiB, has no stems selector/TUS/resume/progress state, and resets the form after successful publish. There is no persistent selected-file preview state. A device-specific disappearance report still needs a reproducible browser test. | Partial implementation; no 100MB+ flow |
| BUG-07 | Paynow remains live in source: _shared/paynow.js, /api/payments/paynow, /api/payments/status, /api/webhooks/paynow, checkout option and redirect in src/main.js, SQL apply_paynow_status, provider paynow constraints, poll_url, legacy_orders.provider_poll_url, tests, .env.example, wrangler.toml, README and deployment guide. | Confirmed; removal intentionally not started before replacement checkout |
| BUG-08 | Frontend admin state is resolved from profiles.role and a live admin profile exists. But Pages server routes still have mixed secret-name requirements; admin tabs are incomplete; youtube_store_queue is separate from the 170 imports; admin beat list only reads beats, and there is no deletion/suppression control. | Partial |
| BUG-09 | profiles has protect_immutable_profile_fields() and the new account UI presents locked identity fields. But legacy_profiles still has a self-update RLS policy profiles_update_own without the matching trigger; a full identity matrix across both models and all immutable fields has not passed. | Partial; legacy mutation surface confirmed |
| BUG-10 | src/main.js:523-524 always renders #expanded-art plus #youtube-preview-slot. src/lib/player.js injects a YouTube iframe into the slot while retaining the expanded artwork DOM. YouTube mode has no IFrame API state/time listener. | Confirmed source/UX defect |
| BUG-11 | playerMarkup() has no mini-player close/dismiss button. src/styles.css:214-225 hides optional controls and .player-expand on mobile. src/lib/player.js only updates real times from HTML audio, so YouTube has no live time display. Closing the expanded player only removes .open; it does not stop/destroy the active source. | Confirmed |
| BUG-12 | Hero styles use layered gradient/photo backgrounds (src/styles.css:6, mobile override around 187-190); hero text/stat/button contrast varies by theme. Source-only inspection cannot verify WCAG 4.5:1 or the screenshot seam defect. | Manual visual/contrast test required |
| BUG-13 | src/main.js:120-137 keeps theme toggle, notification bell, cart, Admin Studio and account controls in the header action row. src/styles.css:22-23 hides some items under mobile widths but does not move all secondary controls into the menu. | Source risk confirmed; device render required |
| BUG-14 | showModal()/closeModal() at src/main.js:626-644 only toggle body.modal-open; CSS src/styles.css:3,17 uses overflow hidden, with no fixed-body scroll-position capture, html lock, reference count or inert/aria-hidden background. Drawer and mobile menu use separate class locks. Escape handler closes modal, drawer, expanded player and menu together. | Confirmed |
| BUG-15 | Two-sided business-card markup, flip, QR, vCard, Canvas PNG and print code are in source. Current proof is static code and regression tests; QR external fetch/CORS, iOS file export and real two-face PDF printing are not browser/device-tested. | Implemented in source; acceptance manual |
| BUG-16 | trackCard() renders View licences as a price fallback when price == null and separately renders the View licences button. | Confirmed |
| BUG-17 | Video-only cards render an image/title link to YouTube plus a second YouTube link in the lower action row; this duplicates the destination/action. | Confirmed |
| BUG-18 | trackCard() displays raw imported YouTube title and uses square .track-art framing (src/styles.css:8) rather than an explicit 16:9 thumb. cleanTitle() exists only in Admin lookup and does not feed public import cards; it does not satisfy title-tag/subtitle requirements. | Confirmed |
| BUG-19 | homePage() at src/main.js:210+ renders .hero-meta with 2019, Zimbabwe and Traphall, then .stat-strip directly beneath with repeated Traphall/2019 content. | Confirmed |
| BUG-20 | openAuth() at src/main.js:646-666 displays Sign in with email below when Google flag is false. Signup terms label is plain text with no linked /terms or privacy destination. | Confirmed |
| BUG-21 | Notification action at src/main.js:1626 calls openAuth() for guests and returns without explanatory copy. | Confirmed |
| BUG-22 | Global form controls inherit 15px body font (src/styles.css:3); there is no mobile font-size:16px floor. | Confirmed |
| BUG-23 | Admin navigation is a vertical .admin-side sidebar (src/main.js:469-478, src/styles.css:18) without the specified mobile pill rail. Overview counts state.catalog.youtube (170), while YouTube tab lists only youtube_store_queue (0). | Confirmed count mismatch and mobile layout risk |
| BUG-24 | src/config.js:36 includes both Afro and Afrobeats; availableGenres() at src/main.js:59 deduplicates exact case-insensitive labels only, not synonyms. | Confirmed |
| BUG-25 | placementsPage() at src/main.js:311-315 gives MADBOSS and 1 LETHAL blank location values; homePage() includes duplicate stat strip; README.md, sitemap and deployment docs still contain stale base URL and Paynow content. Portrait padding and service reveal duration need rendered inspection. | Partially confirmed; remaining visual polish manual |
| BUG-26 | CSS responsive breakpoints are mainly 1100/1000/760/560/430/390/370px, body uses overflow-x:hidden, and there is no measured 4K/Smart TV acceptance evidence. Some safe-area rules exist for the player. | Manual multi-device matrix required |

## v2 requirement tracker — REQ-01 through REQ-14

| Requirement | Status | Current evidence / remaining work |
|---|---|---|
| REQ-01 Google sign-in, signup, callback and email/password lifecycle | [~] | OAuth callback/PKCE code and email/password paths exist; production Pages flag missing; auth modal terms links/copy wrong; actual OAuth consent return and SMTP delivery require browser/dashboard tests. |
| REQ-02 Supabase server-key contract and RBAC across Pages functions | [~] | Shared helper supports modern key, but several routes hardcode SUPABASE_SERVICE_ROLE_KEY; current Pages Production has SUPABASE_SECRET_KEY only by name; fix and verify every route. |
| REQ-03 Unified beat catalogue, price/rights mapping, beat route, bulk and YouTube suppression | [ ] | 170 separate imports, zero canonical beats, no import-to-beat mapping, no default licence rows for imports, no suppressed IDs table or restoration UI. |
| REQ-04 File upload reliability, TUS, preview state, collaborators and full CRUD | [ ] | Basic direct uploader only; no stems/TUS progress/retained file state, collaborator table/royalty-private UI, hard delete cleanup, import CRUD or suppression. |
| REQ-05 Single-source Song/Video player and mini-player exit | [ ] | Audio/YouTube switch and source pausing partly exist; no exclusive rendered mode, YT timer/control API, close action on mini-player, or mobile expand control. |
| REQ-06 Central reference-counted modal/overlay scroll and inert manager | [ ] | Per-overlay class toggles only; no shared lock manager, scroll restore, background inert, topmost Escape behavior. |
| REQ-07 Remove Paynow; manual EcoCash/PayPal/WU confirmation, documents, Inbox and Realtime | [~] | Manual proof and payment DB groundwork exists; active Paynow remains; UI still uses old review RPC, order/receipt lifecycle and real-time inbox/email are unverified; no wema-documents bucket. |
| REQ-08 Realtime notifications/toasts, broadcast and favorites | [~] | Existing notifications list and local toast/favourite/like code exists; no Realtime subscription, broadcast RPC/console, full Account Inbox or robust unread delivery. |
| REQ-09 Executive account, business card, immutable fields | [~] | Card and profile request UI/DB trigger exist; legacy profile policy remains; account navigation is not full tabbed account/inbox/download portal; card export tests are source-only. |
| REQ-10 Approved theme contrast and mobile/multi-device alignment | [~] | Existing WEMABEATZ theme tokens must be preserved; several mobile CSS fixes exist, but confirmed layout bugs remain and no device contrast/overflow matrix has been run. |
| REQ-11 Real analytics, payment funnel, beat metrics and CSV | [ ] | Some count KPIs and beat_events schema exist; no real chart/table/CSV export complete or full telemetry path. |
| REQ-12 One idempotent schema, strict RLS, functions, tables and Storage | [~] | 16 applied migrations; many required objects exist, but no single 001_wemabeatz263_full_schema.sql, beat_collaborators, suppressed_youtube_ids, inbox_messages, wema-documents, bulk/analytics and all-table RLS matrix incomplete; legacy duplicate models remain. |
| REQ-13 Deployment hygiene, headers, redirects and docs | [~] | SPA redirect is present. _headers has basic security headers but no CSP. README/deployment guide still describe Paynow as active and Preview/Production env instructions conflict with current Pages settings. Sitemap still uses https://wemabeatz.pages.dev, not production canonical URL. |
| REQ-14 Thirty-point evidence matrix | [ ] | New v2 30-point matrix below has not been run end-to-end. |

## v2 30-point acceptance matrix — current result

PASS is reserved for a measured result. MANUAL-DASHBOARD-STEP means the next proof requires a provider dashboard or physical browser/device. A source-only implementation is not PASS.

| # | Required acceptance | Current result and evidence |
|---:|---|---|
| 1 | Default White & Gold hero contrast, no seam, no duplicate stat strip | FAIL — duplicate hero-meta and stat-strip source sections exist; WCAG contrast/seam still need screenshot measurement. |
| 2 | 360px header branding without clipping/overlap | MANUAL-DASHBOARD-STEP — source shows stacked header actions and incomplete mobile relocation; physical 360px render not run. |
| 3 | All mobile input/select/textarea fonts at least 16px | FAIL — controls inherit 15px body font; no global mobile 16px floor. |
| 4 | Google button on both auth tabs above email/password | FAIL — production flag absent, and openAuth() hides the button when false. |
| 5 | No misplaced email guidance; terms and privacy links work | FAIL — conditional email hint is outside the form and terms remain plain text. |
| 6 | Live Google OAuth redirect/callback without loop/404 | MANUAL-DASHBOARD-STEP — SPA catch-all and PKCE handler exist; Production flag absent and actual provider round-trip/allowlist has not been browser-tested. |
| 7 | Signed-out notification click explains sign-in is required | FAIL — it only opens auth without explanatory copy. |
| 8 | All modal/drawer/menu/player overlays freeze background interaction | FAIL — modal is body overflow only; no shared inert/fixed-body lock. |
| 9 | Restore scroll and close only topmost overlay on Escape | FAIL — no scrollY restore; Escape closes multiple overlays at once. |
| 10 | Admin immediately sees full Admin Studio | MANUAL-DASHBOARD-STEP — profile role source exists and an admin profile exists; full tabs absent and browser admin login not run. |
| 11 | Server-key missing toast permanently resolved | FAIL — production key variable name does not match multiple route requirements; secret values are not readable in config audit. |
| 12 | Normal users blocked from Admin UI/RPC/RLS including IDOR | MANUAL-DASHBOARD-STEP — core RBAC/RLS helpers exist, but no full 4-actor matrix has been run across legacy and current tables/APIs. |
| 13 | Store shows all published/purchasable beats with clean titles and 16:9 thumbnails | FAIL — zero canonical beats; 170 imports are preview-only pseudo rows; raw titles and square card framing remain. |
| 14 | Every beat shows starting price and a single clean View Licences CTA | FAIL — imports are off-site YouTube preview cards; manual null-price cards duplicate View licences text. |
| 15 | Every View Licences action opens a valid detail page | FAIL — route only resolves published canonical beats.slug; 170 imports do not resolve. |
| 16 | YouTube imports are selectable/purchasable in Bulk | FAIL — bulk selection filters state.catalog.beats only and requires a matching beat_licenses row. |
| 17 | Real YouTube URL lookup maps to canonical product with defaults and publishes | FAIL — secure lookup saves private metadata drafts only; queue has zero rows and does not create/update beats or licence rows. |
| 18 | Phone/desktop upload remains attached with preview and 100MB+ resumable progress | FAIL — no persistent file state/preview; direct upload only, master limit 50 MiB, no TUS or stems input. |
| 19 | Collaborator credits public, royalty splits private | FAIL — beat_collaborators table and associated UI/PDF integration absent. |
| 20 | Full CRUD both manual and YouTube plus suppression of deleted video IDs | FAIL — existing admin editing/unpublish only applies canonical beats; no deletion/suppression table or YouTube import moderation. |
| 21 | Song/Video toggle with only one active engine | FAIL — no Song/Video segmented control; artwork and iframe slots co-exist; no YT API controller state. |
| 22 | Accurate time, seek, play/pause and previous/next | FAIL — HTML audio time only; YouTube source has no currentTime event bridge. |
| 23 | Single-row mini-player with X exit destroys active source | FAIL — no mini-player X; mobile expand hidden; close-expanded only minimizes. |
| 24 | No Paynow code/config/routes/tests anywhere | FAIL — active source, SQL function/provider/poll_url, config, tests and docs all still reference Paynow. |
| 25 | Manual/free order → T&C → proof → approval → receipt/license PDFs → account inbox → realtime message | FAIL — partial manual proof groundwork exists; UI still calls older approval RPC and no complete receipt/document/inbox/realtime delivery is proven. |
| 26 | Notifications/toasts/broadcast and favourites persist and update in real time | FAIL — no broadcast mechanism/realtime subscriptions; existing notification and favourites are partial. |
| 27 | Business card flip/QR/vCard/PNG/PDF works in browsers | MANUAL-DASHBOARD-STEP — source and regression tests exist; real iPhone/Android export, CORS QR and print/PDF output untested. |
| 28 | Immutable identity fields and request→approve→audit workflow | MANUAL-DASHBOARD-STEP — profiles trigger and request table exist; legacy profile update policy remains; browser owner/admin journey not run. |
| 29 | Analytics, revenue/payment breakdown and CSV exports from real records | FAIL — only basic admin counts; no complete metrics charts or CSV exports. |
| 30 | 360px/iPhone/iPad/PC/Smart TV layout; minor live-audit polish | MANUAL-DASHBOARD-STEP — source breakpoints exist but no complete device width/focus/safe-area/overflow run; placements/genre/portrait/service polish remains. |

## Phase 0 decision and next engineering sequence

1. Phase 0 is not marked complete yet. This audit records confirmed source, database and Pages configuration facts above. Remaining Phase 0 proof is the whole-repo cross-reference pass (all links/scripts/fetch routes/database objects/bucket names/CSS classes) and the complete 4-actor RLS/API matrix.
2. Do not remove Paynow yet. Checkout still offers paynow; deleting the provider endpoints before EcoCash/PayPal/Western Union replacement and order/receipt lifecycle are wired would strand checkout. The zero-Paynow sweep belongs after replacement checkout is proven.
3. Phase 1 must be an ordered, repeatable upgrade of the existing 16-migration production schema. A single bootstrap file is needed for new installations, but it must not be blindly executed over production or re-run already-applied timestamp migrations. Preserve live IDs/orders, test migrations on a clone/transaction and use a safe idempotent upgrade.
4. Immediate Phase 2 priority is BUG-01. Add the exact public build flag to Cloudflare Pages Production and make the auth modal provider button/copy robust against a missing setting; then verify in a browser rather than assuming a successful build means a visible button.
5. Preserve the existing WEMABEATZ dark-and-gold and white-and-gold design tokens. Fix the specific layout, contrast and responsive defects without replacing the visual identity.
6. YouTube metadata is not source-audio master. Do not issue downloadable licence for imported preview until authorised master/stems and database-enforced licence/fulfilment data are attached. The catalogue can map a public video to a canonical beat row, but publishing a saleable beat must have a valid delivery path.
7. No requirement or acceptance test is complete merely because an implementation function or SQL object exists. Every final PASS needs a traceable query, test result, deployment commit and, where required, real browser/device evidence.

