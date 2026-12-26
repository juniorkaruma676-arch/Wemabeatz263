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

Audited the GitHub recursive tree: 55 tracked files.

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
| R2 Google and email authentication | [ ] | OAuth flag is enabled and provider is reported enabled; implement `/auth/callback`, use exact callback redirect, validate session exchange, ensure Google profile provisioning and verify actual consent/return. Verify SMTP with delivered signup/reset email. |
| R3 Admin RBAC and Admin Studio | [ ] | Migrate to authoritative profile role, update all RPC/API/RLS checks, show Admin Studio in nav, complete tabs, fix Pages secret names and test IDOR/unauthenticated access. |
| R4 Public store and YouTube | [ ] | Repair 502 catalogue API; verify all published rows; implement admin paste-URL import, RSS/Data API fallback, draft queue, YouTube player cards, hybrid audio and tested search/filter behaviour. |
| R5 Executive account and digital card | [ ] | Implement account tabs, two-sided responsive card, QR, vCard, PNG export and two-side print/PDF. |
| R6 Immutable identity and change requests | [ ] | Add DB trigger, request table, owner insert/read and admin-only review, atomic approve/reject, notifications and audit. |
| R7 Remove Paynow and manual approval lifecycle | [ ] | Remove Paynow code/routes/config/UI/tests/docs, migrate payment checks safely, implement manual/free workflow, accepted terms snapshots, receipts and approval-triggered delivery. |
| R8 Real analytics and event telemetry | [ ] | Add rate-limited beat events, admin-only analytics views, KPIs/charts/CSV and verify all values against DB records. |
| R9 Database/RLS/storage architecture | [ ] | Additive, ordered, idempotent schema upgrade; roles; requests; tier/agreement/receipt/event/settings tables; functions; RLS; storage policies/buckets; preserve existing schema. |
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
