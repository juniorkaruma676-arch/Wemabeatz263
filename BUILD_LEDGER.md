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
| R4 Public store and YouTube | [ ] | Repair 502 catalogue API; verify all published rows; implement admin paste-URL import, RSS/Data API fallback, draft queue, YouTube player cards, hybrid audio and tested search/filter behaviour. |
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
