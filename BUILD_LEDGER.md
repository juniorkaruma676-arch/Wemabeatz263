# WEMABEATZ263 — Build Ledger (v2)

Last audited: 2026-12-28 (Africa/Harare; database/CI timestamps shown in UTC)
Repository: https://github.com/juniorkaruma676-arch/Wemabeatz263
Branch: main
Audited commit: 9e0db8305fdbea212179821c8255e23dbf240cca
Production: https://wemabeatz263.pages.dev
Cloudflare Pages project: wemabeatz263
Supabase project: ykryezwminmmwhjmexjy
Official business email: wemabeatz263@gmail.com

> This v2 audit supersedes the earlier v1 Phase 0 snapshot below. The previous ledger contained stale file counts, deployment assumptions and a 20-test acceptance matrix. Keep every checkbox open until the exact code path is implemented and tested. A source inspection, green CI run, healthy HTTP status or enabled provider is not proof of a complete browser transaction.

## Phase 0 — current repository and infrastructure audit

### 0.1 Repository inventory

GitHub recursive tree audit: **71 text/source/config files** on main (plus binary assets/archive). All text/source/configuration files relevant to runtime, auth, payments, catalogue, player, upload, tests, worker and SQL migrations were fetched and inspected. Seven image/SVG assets and the legacy ZIP were inventoried but not visually reviewed as rendered images or executed as an archive.

| Area | Files inspected |
|---|---|
| Root / CI / config | .env.example, .github/workflows/ci.yml, .gitignore, BUILD_LEDGER.md, DEPLOYMENT-START-HERE.md, FILE-BY-FILE.md, README.md, WEMABEATZ-NEW-PLATFORM.zip, index.html, package.json, vite.config.js, wrangler.toml |
| Documentation | docs/FILE-BY-FILE.md, docs/IMPLEMENTATION-STATUS.md |
| Cloudflare Pages Functions | functions/_shared/http.js, functions/_shared/paynow.js, functions/_shared/supabase.js, functions/api/admin/payment-proof.js, functions/api/admin/youtube-lookup.js, functions/api/admin/youtube-save-draft.js, functions/api/admin/youtube-sync.js, functions/api/catalog.js, functions/api/download.js, functions/api/orders/create.js, functions/api/payments/manual.js, functions/api/payments/paynow.js, functions/api/payments/status.js, functions/api/webhooks/paynow.js, functions/beat/[slug].js |
| Public routes / assets | public/_headers, public/_redirects, public/robots.txt, public/sitemap.xml, public/assets/brand-logo.webp, public/assets/bulk-deals-reference.webp, public/assets/producer-profile-reference.webp, public/assets/producer-street.webp, and public/assets/icons/instagram.svg, paypal.svg, tiktok.svg, whatsapp.svg, youtube.svg |
| Frontend | src/config.js, src/main.js, src/styles.css, src/lib/api.js, src/lib/documents.js, src/lib/format.js, src/lib/player.js, src/lib/supabase.js, src/lib/toast.js |
| SQL migrations | supabase/migrations/0001_wemabeatz.sql, 20261226171632_wema_genre_security_policy_hardening.sql, 20261226172235_wema_align_live_admin_rls_and_public_settings.sql, 20261226224105_wema_health_monitor_worker_permissions.sql, 20261227010000_wemabeatz263_full_schema.sql, 20261227020000_wemabeatz263_approval_digest_qualification.sql, 20261227030000_wemabeatz263_policy_refinement.sql, 20261227040000_wemabeatz263_profile_request_guard.sql, 20261227050000_wemabeatz263_profile_contacts_and_terms_alignment.sql, 20261227060000_wemabeatz263_public_role_policy_execute.sql, 20261227070000_wemabeatz263_youtube_store_queue.sql, 20261227080000_wemabeatz263_manual_proof_and_approval.sql, 20261227090000_wemabeatz263_manual_payment_submission.sql, 20261227100000_wemabeatz263_manual_payment_contract_fixes.sql, 20261227110000_wemabeatz263_atomic_manual_approval.sql, 20261227120000_wemabeatz263_payment_proof_object_and_instructions.sql |
| Tests / YouTube Worker | tests/platform.test.js, youtube-sync-worker/src/index.js, youtube-sync-worker/wrangler.toml |

WEMABEATZ-NEW-PLATFORM.zip is a legacy archive, not a current deployment source. No large audio/stem files were found in the inspected static asset tree. No browser session, Google consent screen, real email, physical device, or real paid checkout was executed during this Phase 0 audit.

### 0.2 Live GitHub / Cloudflare / Supabase state

| System | Live evidence | Audit result |
|---|---|---|
| GitHub | main at 1d718b9e2dc883e2719af954fbac6b50b0f924c4; latest visible CI run #120 completed success at this SHA | CI healthy; does not prove browser journeys |
| Cloudflare Pages | Project wemabeatz263; production branch main; build npm run build; output dist; latest observed successful deployment e7d10d52-bf3e-4eaa-ac78-87ad1b350dcf for audited SHA | Deploy healthy |
| Pages production variables | SITE_URL, SUPABASE_URL, SUPABASE_ANON_KEY present; secret binding names include SUPABASE_SECRET_KEY, SYNC_SECRET, YOUTUBE_API_KEY; a stray secret binding is named SUPABASE_URL. | Binding names only: Cloudflare does not return secret contents; no secret values were read |
| Pages Google build flag | VITE_GOOGLE_OAUTH_ENABLED absent from production environment readback while present in Preview as true; src/config.js defaults it to false when absent | Direct source/config root cause for BUG-01 in production build configuration |
| Pages YouTube sync variables | Production lacks YOUTUBE_SYNC_URL and YOUTUBE_SYNC_SECRET, which functions/api/admin/youtube-sync.js expects; SYNC_SECRET is a different binding name | Direct environment-name mismatch for manual Admin sync |
| Supabase | Project ykryezwminmmwhjmexjy, PostgreSQL 17.12, region eu-west-3, status ACTIVE_HEALTHY | Database service healthy |
| Production monitor | Latest check 2026-12-27 02:30:11.742+00 UTC: homepage HTTP 200, catalogue HTTP 200 (beats 0, youtube_previews 170), Google provider setting true, YouTube DB access healthy, GitHub CI probe healthy | Infrastructure healthy; storefront has previews but no canonical saleable beats |
| YouTube Worker | Deployed Worker wemabeatz-youtube-sync; 10-minute cron configured; source invokes health checks every cron tick and actual YouTube import only at UTC minute 00; workers.dev disabled | Scheduled import/monitor design present; no public/manual workers.dev entry point |
| Supabase Auth config | Health Worker reads /auth/v1/settings and sees Google enabled | Provider enabled; redirect allowlist and actual OAuth round-trip cannot be inspected/proved with current connected tools |

### 0.3 Live database inventory

Core row counts at audit time:

| Table / entity | Rows | Meaning |
|---|---:|---|
| profiles | 2 | One administrator profile and one normal-user profile exist |
| user_roles | 3 | Legacy role mapping remains; profiles.role is intended current frontend authority |
| beats | 0 | No canonical manual or hybrid beat records exist |
| beat_licenses | 0 | No canonical saleable beat license rows exist |
| youtube_imports | 170 | All 170 current channel imports are public |
| youtube_store_queue | 0 | No manually staged YouTube metadata drafts |
| bulk_packages | 5 | Static package records exist |
| license_templates | 3 | Existing Basic/Premium/Exclusive templates |
| license_tiers | 5 | Added tier configuration rows exist |
| orders, order_items, payments | 0 / 0 / 0 | No actual customer purchase/payment data yet |
| receipts, license_agreements, license_documents | 0 / 0 / 0 | No official customer documents yet |
| favorites, beat_favourites, likes, beat_likes | 0 | No saved or liked beat data yet |
| beat_events, beat_play_visitors | 0 / 0 | No stored playback telemetry yet |
| notifications, profile_change_requests, audit_logs | 0 / 0 / 0 | Schema exists; no customer actions recorded |
| youtube_view_snapshots | 680 | Four snapshots per video at query time |
| platform_health_checks | 21 | Ten-minute health history |
| collaboration_requests | 1 | One existing enquiry |

Important catalogue consequence: the 170 YouTube rows live in youtube_imports; the public renderer creates synthetic client keys such as yt-{video_id}. They are not rows in public.beats, have no beat_licenses, no authorized master files and no canonical /beat/:slug destination. The current Store therefore has 170 promotional previews and zero priced saleable beats. No migration or code should silently convert a video URL into a paid master product without WemaBeatz confirming the source audio/rights and supplying the authorized sale files.

Live storage buckets:

| Bucket | Public | Current file limit | Current allowed media |
|---|---|---:|---|
| avatars | No | 5 MiB | JPEG/PNG/WEBP |
| beat-artwork | Yes | 8 MiB | JPEG/PNG/WEBP |
| beat-covers | Yes | 8 MiB | JPEG/PNG/WEBP |
| beat-masters | No | 50 MiB | MP3/WAV |
| beat-previews | Yes | 36 MiB | MP3/WAV/MP4 |
| beat-stems | No | 100 MiB | ZIP |
| documents | No | 20 MiB | PDF |
| payment-proofs | No | 20 MiB | JPEG/PNG/WEBP/PDF |

The stems bucket already has a nominal 100 MiB bucket limit, but no resumable TUS uploader, progress/speed/ETA/cancel/retry client, entitlement-checked signed-download service, or 100MB+ end-to-end test has been proven. A 100 MiB bucket setting alone is not proof of a resumable upload workflow.

### 0.4 Effective migration history

There are 16 migrations recorded in Supabase migration history:

1. 20261226134343 — wemabeatz263_platform_schema
2. 20261226171632 — wema_genre_security_policy_hardening
3. 20261226172235 — wema_align_live_admin_rls_and_public_settings
4. 20261226224105 — wema_health_monitor_worker_permissions
5. 20261226235859 — wemabeatz263_full_schema
6. 20261227000041 — wemabeatz263_approval_digest_qualification
7. 20261227000135 — wemabeatz263_policy_refinement
8. 20261227000331 — wemabeatz263_profile_request_guard
9. 20261227000424 — wemabeatz263_profile_contacts_and_terms_alignment
10. 20261227001544 — wemabeatz263_public_role_policy_execute
11. 20261227001906 — wemabeatz263_youtube_store_queue
12. 20261227002938 — wemabeatz263_manual_proof_and_approval
13. 20261227003012 — wemabeatz263_manual_payment_submission
14. 20261227003152 — wemabeatz263_manual_payment_contract_fixes
15. 20261227003445 — wemabeatz263_atomic_manual_approval
16. 20261227003711 — wemabeatz263_payment_proof_object_and_instructions

The production project has an additive, already-applied schema history; do not replace it with a destructive clean install. The requested 001_wemabeatz263_full_schema.sql should be a clean, idempotent source-of-truth export/snapshot after reconciliation, while production changes must be additive migrations. The 119 KB 20261227010000 migration repeats several CREATE OR REPLACE FUNCTION, trigger and policy blocks in two sections; its current live execution succeeded, but the repeated definitions should be consolidated in the exported canonical schema after dependency review.

### 0.5 RLS / function security audit

RLS is enabled on the main current and legacy tables, but this is not yet a complete security pass. Current Supabase advisor reports:
- 2 exposed SECURITY DEFINER functions callable by anon: public.record_beat_event(...) and public.record_beat_play(...).
- 13 SECURITY DEFINER functions executable by authenticated, including admin mutation/review functions, create_order, approve_order_atomic, approve_profile_change_atomic, submit_manual_payment_proof, the role helper and telemetry. Each must be audited for its own admin/owner guard; the advisory warning alone does not prove exploitability.
- 22 multiple-permissive-policy findings on current/legacy tables and storage objects, including profiles, beats, beat_licenses, orders, licenses and multiple legacy objects.
- Leaked-password protection is disabled in Supabase Auth.
- private.has_role(text) is executable by anon because public-read RLS policies call it; a prior anon catalogue request produced PostgREST 42501 until this permission was granted. The helper returns only a boolean for the current request; the permissions and all dependent RLS policies must be tested together.
- profiles has an owner UPDATE policy plus an admin ALL policy. The immutable-field trigger protects several fields, but created_at, some role/identity metadata and field-specific one-time unlock are not all covered by the requested final workflow.
- Payment proof bucket is private; owner/admin read policies exist. beat-masters, beat-stems and documents are private; customer delivery must be through a server-side approved-order entitlement check and expiring signed URLs, not public storage reads.

### 0.6 Paynow residue and payment-flow audit

Paynow remains active in all of the following:
- src/main.js: checkout still offers paynow and calls /api/payments/paynow, then navigates to the returned redirect URL (checkout/payment flow around lines 872–895).
- functions/api/payments/paynow.js, functions/api/payments/status.js, functions/api/webhooks/paynow.js, functions/_shared/paynow.js.
- supabase/migrations/0001_wemabeatz.sql: payments.provider includes paynow; defines apply_paynow_status(...) and provider status transitions.
- tests/platform.test.js: Paynow hash/field/destination tests and SQL assertions remain.
- .env.example, wrangler.toml, DEPLOYMENT-START-HERE.md, README.md and old release docs retain Paynow variable/setup language.
- Admin Settings panel (src/main.js around line 485) exposes the Paynow webhook endpoint in its notice.
- public/contact page still mentions PayPal and instant online checkout is coming soon; checkout UI has manual methods but the primary Paynow option remains.
The manual/free replacement must be integrated into order creation, terms snapshot, payment selection, proof upload, atomic approval/rejection, receipt/license delivery and buyer inbox before deleting these active Paynow paths. No Paynow code was removed in Phase 0.

### 0.7 Root-cause matrix: BUG-01 through BUG-26

Statuses distinguish source-confirmed defects from screenshot observations that still need physical-browser reproduction. Lines refer to audited commit 1d718b9e....

| Bug | Source/root cause found | Files and exact anchors | Phase 0 status |
|---|---|---|---|
| BUG-01 Google button absent | Production Pages environment did not include VITE_GOOGLE_OAUTH_ENABLED; src/config.js defaults the flag to false; openAuth() only renders the Google button when the flag is true. Supabase health API says provider is enabled, a separate setting. | src/config.js Google flag; src/main.js:646-666; Pages production env readback | Source/config root cause confirmed; actual prod bundle/browser visibility still requires test |
| BUG-02 Server key error | functions/_shared/supabase.js throws the exact error when neither server-key value is present. Production has a SUPABASE_SECRET_KEY binding name but secret values are hidden by Cloudflare; do not assume its value is present/correct. Admin YouTube sync also expects YOUTUBE_SYNC_URL + YOUTUBE_SYNC_SECRET, while Pages exposes SYNC_SECRET and no matching URL binding. | functions/_shared/supabase.js; functions/api/admin/youtube-sync.js; Cloudflare production variable names | Contract mismatch confirmed; exact live thrown value needs request-level runtime log |
| BUG-03 Dead View licences route | /beat/:slug searches only canonical state.catalog.beats by slug; YouTube preview imports have synthetic IDs and no canonical beats row. | src/main.js:157-180, src/main.js:384; functions/beat/[slug].js | Source root cause confirmed |
| BUG-04 No licence CTA on 170 imports | trackCard() deliberately treats source==='youtube' && !beat_id as videoOnly, prints YouTube preview and links offsite; no price or license CTA is rendered. | src/main.js:182-201 | Source root cause confirmed |
| BUG-05 Store/Bulk not unified | Sync Worker only upserts youtube_imports; never creates canonical beats or prices. Bulk selection filters state.catalog.beats only; zero canonical beats = zero selection options. | youtube-sync-worker/src/index.js; src/main.js:157-180, 265-269, 970-995; DB counts | Source/data-model root cause confirmed |
| BUG-06 File disappearance / upload reliability | Admin form keeps File objects only in live DOM inputs; no dedicated file refs/preview card. Any app render can replace #app and destroy the selected input. Upload uses ordinary .upload() calls with no progress, cancel, retry or TUS; master cap is 50 MiB and preview cap is 35 MiB. No device session was used to reproduce the reported disappearance itself. | src/main.js:479 upload form; src/main.js:1080-1142 adminUpload; src/styles.css form rules; bucket limits | Missing robustness confirmed; exact disappearance trigger requires browser reproduction |
| BUG-07 Retired hosted gateway | Active checkout branches, Pages routes/helper, env placeholders, status RPC and operator docs were removed. Historical applied migration files and negative tests still contain the retired name for auditability/absence assertions. | Deleted functions/_shared/paynow.js, functions/api/payments/paynow.js, functions/api/payments/status.js, functions/api/webhooks/paynow.js; migrations 20261228100000/110000 | ACTIVE PATHS REMOVED; historical SQL source retained |
| BUG-08 Admin role & catalogue controls | Client resolves profiles.role before render and server helpers use profiles.role; existing baseline is present. However admin UI inventory queries beats only, and YouTube imports are only draft/preview cards; no delete/suppression or full control over all 170 source videos. Server actions still depend on a valid secret key. | src/main.js:745-774, 798-817, 1038-1080; functions/_shared/supabase.js; youtube-sync-worker/src/index.js | RBAC baseline present; full YouTube-admin control incomplete |
| BUG-09 Mutable signup details | UI hides name/email/phone editing and SQL has protect_immutable_profile_fields(). Owner RLS still allows profile UPDATE generally; trigger protects selected fields, not the complete requested immutable field set (created_at, all approved metadata, one-time unlock workflow), and no one-time unlock grant implementation exists. | src/main.js account profile panel; supabase/migrations/20261227010000_wemabeatz263_full_schema.sql immutable trigger; profiles_update_own policy | Partial; DB trigger exists, full field set and unlock workflow incomplete |
| BUG-10 Duplicate Song + Video engines | Expanded player renders its YouTube slot and artwork/audio controls together; player engine has audio and YouTube iframe elements but no explicit mutually exclusive segmented Song/Video UI or IFrame API timer sync. | src/main.js:523 playerMarkup; src/lib/player.js; src/styles.css:15 and player overrides | Source root cause confirmed; browser overlap needs visual test |
| BUG-11 Mini-player layout/exit | Mini bar has no complete-stop X; expand button and progress are separate grid areas, mobile CSS assigns progress to its own row. No mini-player dismissal action clears the track. | src/main.js:523; src/styles.css:15,128-149,171-228; src/lib/player.js | Source root cause confirmed |
| BUG-12 Hero contrast/seam | Hero uses a hard-coded dark overlay/background in .hero:before and theme-invariant dark image treatment; white theme contrast has not been computed/rendered. The hero background has a strong 90-degree transition and no feather mask. | src/styles.css:6; src/main.js:226; src/config.js:17-18 | Reported visual defect plausible from source; contrast ratios and seam need rendered screenshot tests |
| BUG-13 Mobile header clipping | Header places theme, notification, cart, Admin Studio, account/sign-in and hamburger actions in one flex row; Admin Studio remains visible at mobile widths. CSS hides some but not all actions and does not fully move theme/admin into mobile drawer. | src/main.js:120-135; src/styles.css:5,21-23,176-236,508-575 | Source layout risk confirmed; physical 360px reproduction required |
| BUG-14 Modal/background scroll bleed | ModalLockManager reference-counts owners; body/html freeze, background inert/aria-hidden, focus trap, exact scroll restoration and topmost-only Escape. Fixed iterable crash: loops now use $, not the single-element $ helper. | src/main.js ModalLockManager; src/styles.css; regression tests | SOURCE/CI PASS; physical interaction still manual |
| BUG-15 Single-sided business card | A two-sided interactive card, QR, vCard, canvas PNG and print CSS have since been committed. Wider Executive account tabs, Realtime Inbox, live contact settings and real device export checks remain absent. | src/main.js:1223-1384; src/styles.css:650-730; accountPage() | Core card partly implemented; full account requirement incomplete |
| BUG-16 Duplicate View licences text | Card price fallback itself is View licences; footer button also says View licences. This duplicates when a beat has no min_price_cents or price_cents. | src/main.js:187-199 | Source root cause confirmed |
| BUG-17 Duplicate YouTube links | For video-only cards, image and title both link to YouTube and footer displays another Watch link; price field also says Watch on YouTube. | src/main.js:189-199 | Source root cause confirmed |
| BUG-18 Titles/thumbnail crop | currentCatalogue() passes raw YouTube title; trackCard() uses square .track-art image container with object-fit:cover; no channel title-cleaning parser on public card. | src/main.js:172-178,182-201; src/styles.css:8 | Source root cause confirmed |
| BUG-19 Duplicate stat strip | Home page renders hero-meta values inside hero and then a second stat-strip immediately beneath it with repeated 2019/Traphall stats. | src/main.js:226-227; src/styles.css:7 | Confirmed |
| BUG-20 Auth modal copy / links | Google button is below the email form rather than at top; when flag false the Sign in with email below hint renders under the form on both tabs; signup T&C text is not linked to /terms or privacy content. | src/main.js:646-666 | Source root cause confirmed |
| BUG-21 Bell logged out | Notification action routes logged-out visitors directly to openAuth('login') without explanatory notification context. | src/main.js click handler; header() lines 120-133 | Source root cause confirmed |
| BUG-22 iOS zoom | Base body font is 15px; form input/select/textarea inherits 15px and there is no mobile min-16px override. | src/styles.css:3,13,22-23 | Source root cause confirmed |
| BUG-23 Admin tabs / count mismatch | Tabs render as vertical .admin-side buttons in a two-column admin layout; YouTube tab queries youtube_store_queue only and labels zero queued drafts, while overview counts 170 catalog.youtube imports. | src/main.js:472-520,798-810; src/styles.css:18,21-23 | Source root cause confirmed |
| BUG-24 Afro/Afrobeats duplicate | Genre list contains Afro and Afrobeats; availableGenres() only deduplicates case-insensitively, not synonym aliases. | src/config.js BEAT_GENRES; src/main.js:59 | Confirmed |
| BUG-25 Live polish | Sitemap/robots use old wemabeatz.pages.dev domain; placement cards for MADBOSS and 1 LETHAL have empty country fields; About/home portrait framing and reveal timing need browser comparison. | public/robots.txt, public/sitemap.xml, src/main.js:311-315, src/main.js:230, src/styles.css:432-449 | Domain and subtitle data defects confirmed; padding/fade report needs browser comparison |
| BUG-26 Cross-device | CSS includes breakpoints to 360/370/390/430/760/1000/1100 widths but no 4K max-width tests, no device lab runs, and body overflow-x:hidden can conceal rather than resolve overflow. | src/styles.css:3,21-23,176-236,504-575 | Unverified on physical devices/4K |

Theme rule: keep existing WEMABEATZ dark/gold and white/gold styles. Do not redesign the color palette, typography or brand identity. Fix only contrast, clipping, spacing, player interaction and requested missing features.

### 0.8 Requirement tracker — REQ-01 to REQ-14

| Requirement | Current status | Phase 0 audit conclusion / next work |
|---|---|---|
| REQ-01 Google signup/signin & callback | PARTIAL | Provider enabled and callback code exists; production Vite flag absent, button below email form, no Terms/Privacy links, exact allowed redirect not verified |
| REQ-02 Server keys and role-safe APIs | PARTIAL | Server helper supports two key names but throws if no injected value; Admin sync secret/url names mismatch; runtime secret values cannot be read |
| REQ-03 Unified catalog and Bulk | NOT COMPLETE | 170 preview imports do not map to beats/beat_licenses; Bulk selector reads canonical beats only |
| REQ-04 Upload/collaborators | NOT COMPLETE | Standard upload, 50 MiB masters, no TUS progress/cancel/retry, no selected-file preview state, no collaborators/suppression |
| REQ-05 Unified Song/Video player | NOT COMPLETE | No single-source switch, duplicate artwork/iframe presentation, YouTube timer not synchronized, mini-player cannot dismiss all playback |
| REQ-06 Global ModalLockManager | NOT COMPLETE | Independent overlays, body overflow only, no inert background, no ref-counted nested scroll restoration |
| REQ-07 Paynow removal and manual order/docs | PARTIAL | Manual proof DB foundations exist but Paynow checkout remains; manual order path and receipt/license/inbox delivery not fully end-to-end |
| REQ-08 Notification/broadcast/favorites | PARTIAL | Favorites and user notifications exist; no Realtime, admin broadcast, progress toast or guest bell explanation |
| REQ-09 Account/business card/immutable identity | PARTIAL | Interactive digital card and identity request workflow present; missing full account tabs, inbox, one-time unlock, verified identity email sync and signed audio downloads |
| REQ-10 Theme/mobile/accessibility | NOT COMPLETE | Some mobile breakpoints/focus styles exist; 16px control font, contrast measurements, 4K and device tests incomplete |
| REQ-11 Analytics/business intelligence | NOT COMPLETE | Telemetry schema/RPC exists but no data yet; no analytics console/charts/CSV/export evidence |
| REQ-12 Canonical schema/RLS/storage | PARTIAL | 16 migrations already applied; canonical schema export, complete role matrix, collaborators/suppression/inbox tables/functions and advisor cleanup remain |
| REQ-13 Deployment hygiene/docs | PARTIAL | SPA redirect exists; CSP absent; env/docs outdated; robots/sitemap use stale domain; deployment checklist and owner promotion procedure need refresh |
| REQ-14 30-point acceptance | NOT RUN | Only health checks, CI and selected rollback SQL tests have been run; no full browser/device/purchase suite |

### 0.9 Required environment contract (values never displayed)

Pages public/runtime values: SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL. Client Vite values: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_SITE_URL, VITE_GOOGLE_OAUTH_ENABLED, VITE_YOUTUBE_CHANNEL_URL, VITE_YOUTUBE_CHANNEL_HANDLE.

Pages server-only secrets: standardize to one SUPABASE_SERVICE_ROLE_KEY or modern SUPABASE_SECRET_KEY contract (never browser-bundle either); YOUTUBE_API_KEY; YOUTUBE_SYNC_SECRET only if the Pages function is used to invoke the scheduled Worker; RESEND_API_KEY optional. The current Pages project contains a SUPABASE_SECRET_KEY binding name, but its value cannot be viewed or validated by the connector. No secret value has been copied into this ledger.

Worker-only secrets: YOUTUBE_API_KEY, SUPABASE_SECRET_KEY, SYNC_SECRET; public vars SUPABASE_URL, YOUTUBE_CHANNEL_HANDLE. Worker cron is every 10 minutes; actual YouTube import is hourly. workers.dev is disabled.

Manual dashboard verification still needed: Supabase Auth Site URL and Redirect URLs (must include https://wemabeatz263.pages.dev/auth/callback and relevant localhost callback); Google Cloud OAuth Authorized JS origin https://wemabeatz263.pages.dev; Google Cloud OAuth redirect URI https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback; verify secret values are present in Pages Production and Preview without sending them to chat.

### 0.10 Phase 0 exit gate

- [x] Current GitHub file tree and source/config/text files inventoried.
- [x] Supabase live tables, applied migrations, RLS policy summary, function execute grants, buckets, row counts and advisor findings inspected.
- [x] Cloudflare Pages project/build/branch/env variable names/deployments inspected.
- [x] YouTube Worker source/config/deployed architecture checked.
- [x] BUG-01..BUG-26 root-cause matrix created.
- [x] REQ-01..REQ-14 tracker created.
- [x] 30-point acceptance matrix replaces the obsolete v1 20-point matrix.
- [ ] Browser/mobile/Google consent/SMTP/live payment acceptance not claimed; those tests remain assigned to later phases.

## 30-point acceptance matrix (v2)

FAIL means current source/data contradicts required behaviour. MANUAL-DASHBOARD-STEP means external settings or physical browser/device action is needed. NOT RUN means no valid test evidence yet.

| # | Acceptance test | Phase 0 result | Evidence / blocker |
|---:|---|---|---|
| 1 | White & Gold theme hero contrast ≥4.5:1; no seam or duplicate stats | FAIL / visual retest | Hero and duplicate stat strip source at src/main.js:226-227; hardcoded overlay at src/styles.css:6; no screenshot contrast measurement |
| 2 | 360px header no clipping/overlap | NOT RUN / likely FAIL | Header keeps theme, bell, cart, Admin pill, account/sign-in and hamburger in one row; physical device not tested |
| 3 | All form controls ≥16px on mobile | FAIL | Base 15px and controls inherit; no mobile 16px override |
| 4 | Login and signup both show Google at top | FAIL in production build configuration | Production Pages missing VITE_GOOGLE_OAUTH_ENABLED; button is after form |
| 5 | Auth hint removed and clickable Terms/Privacy links | FAIL | Hint in src/main.js:662-666; signup terms are plain text at line 658 |
| 6 | Google OAuth callback works and no redirect loop/404 | NOT RUN | Callback code exists; actual redirect allowlist/Google consent round-trip untested |
| 7 | Signed-out notification bell explains sign-in need | FAIL | Bell routes to login with no explanatory prompt |
| 8 | Every modal/drawer/menu/player locks background interaction | FAIL | No single lock manager/inert background; separate body classes |
| 9 | Closing overlay restores exact scroll and Escape closes topmost only | FAIL | No saved scroll restoration/reference counter; global Escape closes several layers |
| 10 | Admin resolves immediately and full Admin Studio appears | PARTIAL | Profile role fetched before render; only limited tabs and manual-beat inventory |
| 11 | Server-key error permanently resolved | NOT VERIFIED | Secret binding name exists, value hidden; Pages Function env contract remains inconsistent |
| 12 | Normal user cannot open Admin or invoke privileged mutations | PARTIAL / SECURITY TEST REQUIRED | RLS/admin RPC guards present; complete per-function negative RPC/IDOR tests not run |
| 13 | Store shows all published canonical beats and priced YouTube products | FAIL | 0 canonical beats, 170 preview imports, no linked license rows |
| 14 | Every card has one price and one View licences CTA | FAIL | YouTube preview cards have no View licences; missing-price fallback duplicates text/button |
| 15 | Any beat View licences link opens canonical detail | FAIL | /beat/:slug only searches canonical beats; none exist |
| 16 | Bulk selector includes all saleable channel beats | FAIL | chooseBulk() queries state.catalog.beats only; there are zero |
| 17 | YouTube URL import creates priced/publishable product | PARTIAL | Admin metadata lookup saves private drafts; no canonical pricing/publish conversion |
| 18 | Direct upload retains files and TUS supports 100MB+ | FAIL | No progress/TUS; 50 MiB master limit; no dedicated file state or preview |
| 19 | Collaborator public credits/private royalty split | NOT IMPLEMENTED | No beat_collaborators table or split privacy workflow |
| 20 | Admin CRUD both manual/YouTube and suppression | FAIL | CRUD limited to canonical beats; no suppression table or imported-video CRUD |
| 21 | Player Song/Video segmented mutual exclusion | FAIL | No segmented toggle; expanded view shows YouTube slot and artwork/audio controls together |
| 22 | Playback timer/scrubber/prev/next accurate for both engines | FAIL | HTMLAudio-only time state; no YouTube IFrame API timer/control synchronization |
| 23 | Single-row mini-player with full exit X | FAIL | No close/remove action on mini bar; mobile progress is separate row |
| 24 | Zero Paynow references/routes/tests/env/docs | FAIL | Active checkout, functions, SQL provider/RPC, tests and docs remain |
| 25 | Manual payment + terms + proof + atomic confirm + Inbox + PDFs + signed download + Realtime | PARTIAL | Manual proof and approval DB foundations exist; checkout still offers Paynow; no full delivery/inbox/realtime test |
| 26 | Realtime notifications, toast, broadcast, favorites | PARTIAL | Favorites, basic toast and notifications exist; no Realtime/broadcast/progress UX |
| 27 | Executive account + two-sided card exports | PARTIAL | Card flip, QR, vCard, PNG and print source exists; full account tabs and device export QA absent |
| 28 | Immutable signup details and approve-change path | PARTIAL | Trigger and request RPC exist; full immutable field coverage and browser IDOR test remain |
| 29 | Live admin analytics and CSV | FAIL | Telemetry tables exist but 0 rows; no admin BI dashboard/CSV |
| 30 | Android/iPhone/iPad/PC/4K layout and polish | NOT RUN / partial source | Responsive CSS exists but no physical/device matrix; old site domain in sitemap/robots; placements and service animation polish incomplete |

## Phase 1 — next ordered task

Do not replace the live database with a second fresh schema. First reconcile the existing 16 applied migrations into a canonical ordered supabase/migrations/001_wemabeatz263_full_schema.sql source export and additive migrations. Phase 1 must focus on missing entities (beat_collaborators, suppressed_youtube_ids, inbox_messages), missing RPCs (confirm_order_payment_atomic, reject_order_atomic, generate_doc_code, send_broadcast_notice), provider semantics, profile-field completeness and strict RLS. Before changing any live policy or SECURITY DEFINER grant, test the affected authenticated-user/other-user/admin/anon cases inside rollback-only transactions.

## Historical implementation notes (v1 work; not v2 acceptance)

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



## v2 Phase 1 — consolidated schema and live additive extensions

### Canonical bootstrap

- Canonical fresh-install file: supabase/migrations/001_wemabeatz263_full_schema.sql
- Latest bootstrap content commit: dd64d539c596f4fc884fe393f4f582f914708225
- The file consolidates the original schema, the valid first segment of the previous full-schema upgrade, ordered corrections and v2 additions. The malformed duplicate profile-request trigger fragment was excluded; the complete later migration is used.
- The bootstrap has a transaction wrapper and idempotent create/alter/index/policy/trigger/bucket patterns. It contains no hosted-checkout code or direct polling-column identifier.
- The full bootstrap was executed twice against the migrated live schema in rollback-only transactions. PostgreSQL returned no SQL error. The bootstrap was not committed as a live migration; timestamped additive upgrades preserve existing production migration history.

### Live additive migrations applied

| Source file | Supabase migration version | GitHub commit | Result |
|---|---|---|---|
| 20261227130000_wemabeatz263_v2_schema_extensions.sql | 20261227024304 | d51facf389b21bb3c93720acc46e9f422a5f58d5 | Applied |
| 20261227140000_wemabeatz263_atomic_checkout_rpcs.sql | 20261227024441 | 4dc7dcda4a34545a6bd5485b93020f669a55ee50 | Applied |
| 20261227150000_wemabeatz263_approval_inbox_dedup.sql | 20261227024541 | 86e790c65aa36e42163872cca265c6830d616d6e | Applied |

The live migration history now contains 19 versions.

### Database objects and security delivered

- Added beat_collaborators with royalty_split_pct, admin-only RLS and no direct anon/authenticated SELECT. The public get_public_beat_collaborator_credits RPC returns only beat ID, name, role and social URL for public credits on published beats.
- Added suppressed_youtube_ids with administrator-only policies and service-role access for future sync filtering.
- Added inbox_messages with owner/admin read policies, limited read-flag updates, indexes and Realtime publication.
- Added internal beat fields source_type, bulk_eligible and exclusive_sold; unique non-null YouTube ID index; and admin-only private beat metadata RPC.
- Added orders.approved_by/approved_at and payments.payment_method. Customer-facing methods are separated from the internal manual_offline provider adapter.
- Added WMZ-prefixed document code generation, zero-price Free Non-Profit owner approval, admin paid confirmation/rejection, broadcast notice RPCs and a manual payment method wrapper.
- Added legacy_profiles immutable-field trigger, private wema-documents bucket (20 MiB PDF limit), owner/admin read rules and Realtime publication entries for inbox_messages, notifications and orders.
- Removed the payment and legacy-order polling columns through dynamic cleanup. The live information_schema query now returns no public columns containing “poll”.

### Phase 1 rollback-only verification

| Test | Result |
|---|---|
| Consolidated schema syntax and repeat execution | PASS — two full rollback-only executions returned no SQL error |
| Required new tables, functions, RLS policies and private bucket | PASS — verified through information_schema, pg_proc, pg_policies and storage.buckets |
| Public collaborator credits without royalty split | PASS — anon direct table privilege false; public RPC returns only name/role/social URL |
| Normal-user collaborator and inbox isolation | PASS — user sees zero private collaborator rows and only its own inbox message |
| Administrator collaborator and inbox scope | PASS — administrator sees collaborator split data and moderation inbox rows |
| legacy_profiles direct full_name modification | PASS — database trigger rejected it with insufficient_privilege inside rollback test |
| Free Non-Profit order owner auto-approval | PASS — order reached auto_approved with exactly one receipt, one agreement and one inbox message |
| Paid EcoCash administrator confirmation | PASS — order reached approved; one receipt, one agreement and one inbox message; receipt records ecocash |
| Repeat payment confirmation | PASS — returned already_approved and did not duplicate documents or inbox messages |
| Non-admin broadcast attempt | PASS — rejected by administrator guard |
| Admin broadcast delivery | PASS — targeted test generated one inbox message inside rollback |
| Production data preservation | PASS — after rollback tests counts remain: 2 profiles, 170 YouTube imports, 0 beats, 0 orders, 0 payments, 0 receipts, 0 agreements, 0 inbox messages, 0 collaborators and 0 suppression rows |

### Phase 1 limitations still open

- A full RLS/API matrix across every current and legacy table, including two distinct normal-user identities, remains incomplete. Only one ordinary user and one admin profile currently exist in the live project.
- The admin UI for collaborator management and royalty split review, YouTube deletion suppression/restore, and complete beat CRUD remains Phase 7. The sync worker is not yet wired to consult suppressed_youtube_ids.
- The catalogue function no longer selects the internal source column; the client must be updated to use safe public identifiers instead of relying on source. Verify the new API deployment after the current build completes.
- The new wema-documents bucket exists, but the document renderer and signed download routes have not yet moved from the existing documents bucket.
- The 100 MiB stems bucket setting is not proof that the Supabase project plan allows 100 MiB objects. The project-wide upload limit/plan still needs a manual dashboard check before promising 100MB+ uploads.
- Historical migration source files still contain old hosted-payment history; the active database objects are cleaned, but the complete repository sweep and Paynow removal belong to Phase 5.
- Email identity change through Supabase Auth, generated PDF document delivery, signed private master/stem downloads, outgoing email and frontend Realtime delivery are not complete.

### CI and deployment at this checkpoint

- GitHub Actions run #131 passed the Phase 1 regression tests and build: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52046512118
- Latest bootstrap cleanup commit dd64d539c596f4fc884fe393f4f582f914708225 triggered run #132 and Pages deployment 80c50b5d-314d-4c30-840a-b3f2a577245c. Both were still building at the last readback; verify their final status before marking that commit deployed.
- Latest health monitor row before that build was warning only because the public GitHub API probe returned HTTP 403. The website was HTTP 200, catalogue API 200 with 170 previews, Google Auth provider was reachable/enabled, and YouTube database access was healthy.
- Cloudflare Production still lacks VITE_GOOGLE_OAUTH_ENABLED, although Preview has it. BUG-01 remains the immediate Phase 2 priority.



## v2 Phase 2 — Google authentication, auth-modal polish and shared overlay lock

### BUG-01 / REQ-01 Google sign-in code and Production configuration

- src/config.js: googleOAuthEnabled now defaults to true when the public build flag is absent. This prevents a missing Cloudflare variable from silently hiding the provider button. An explicit false value can still disable it.
- src/main.js: the common openAuth() renders the official Google G control at the top of both Sign in and Create account tabs, followed by an "OR CONTINUE WITH EMAIL" divider, then the email/password form. The obsolete "Sign in with email below" message is removed.
- src/main.js: signup terms copy now links to /terms and /terms#privacy; termsPage() exposes the matching id="privacy" anchor. The links open in a separate tab, preserving any entered form values.
- src/main.js: the Google action passes redirectTo: window.location.origin + '/auth/callback' to Supabase Auth, without a fixed /account next parameter.
- src/main.js: successful callback processing now uses a separate completion flag, exchanges PKCE code or hash tokens, refreshes the profile role, and routes to an explicit safe internal destination when provided; with no explicit destination, admin/super_admin profiles go to /admin, other signed-in profiles to /account. A non-admin /admin destination is redirected to /account.
- src/main.js: logged-out Notification Bell now opens the shared auth modal with the explanatory message "Sign in to view your notifications, receipts, and Account Inbox."
- public/_redirects remains /* /index.html 200, covering /auth/callback and other SPA paths. No redirect-file change was needed.
- Cloudflare Pages Production and Preview VITE_GOOGLE_OAUTH_ENABLED were explicitly set and read back as true.
- The existing Supabase Google provider health check reports reachable/enabled. OAuth Client ID/Secret values were not exposed or copied.

### BUG-14 / REQ-06 shared overlay lock

- src/main.js: added a shared ModalLockManager with a reference-counted owner stack for auth/content dialogs, cart drawer, mobile menu and expanded player.
- On first lock, it saves current scrollY and original body/html inline styles, fixes the body at the captured offset, locks page overflow and applies inert, aria-hidden and a pointer-interaction guard to background targets.
- Nested overlays are tracked as an ordered stack. Only the top overlay remains interactive; releasing the top overlay returns interactivity to the previous overlay. Closing the last overlay restores original style/attributes and original scroll position.
- Escape now closes only the topmost registered overlay rather than closing every open UI surface.
- The manager preserves each overlay's closed aria-hidden state on unlock. The expanded player has dialog semantics and explicit open/closed state.
- Route navigation closes the mobile navigation before rerendering the page, avoiding a stale mobile-menu scroll lock.
- src/styles.css: added a background inert pointer guard and touch scrolling/overscroll containment for modal, drawer, mobile panel and expanded player. Existing WemaBeatz theme variables and base visual palette were preserved.

### Phase 2 CI and Production deployment evidence

- GitHub Actions run #144 passed all automated tests and the production build: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52047451068.
- Production Pages deployment 0ff63c6f-a492-4c60-a95f-270a4ddc5852 completed with stage success, for commit 1b57f73f6bf94b715cea7d36dbb162389132de9e.
- Cloudflare Production and Preview both read back VITE_GOOGLE_OAUTH_ENABLED=true.
- Focused tests now cover Google button order, email divider, terms/privacy links, exact callback URL, role-based default route, signed-out notification explanation, ModalLockManager structure, scroll restore/inert logic, overlay owners and topmost Escape behavior.
- A live site page fetch through the available viewer returned inaccessible, and no real interactive browser session was available in this environment. Accordingly the Google button render, touch/scroll bleed, real consent redirect, and screen-reader/keyboard behavior are not marked PASS.

### Phase 2 remaining manual steps and acceptance statuses

1. In Supabase Dashboard → Authentication → URL Configuration, add the application callback https://wemabeatz263.pages.dev/auth/callback to Redirect URLs. Keep Site URL https://wemabeatz263.pages.dev and allow intended preview/local development callback URLs separately.
2. In Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID, the authorized JavaScript origin is https://wemabeatz263.pages.dev and the authorized redirect URI is https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback. These two redirect hops are different; do not enter the application callback as the Google provider redirect.
3. Verify the Google provider's actual Client ID/Secret in Supabase Auth Providers without sharing the secret in chat.
4. Execute actual Google login, logout, fresh signup, email verification, recovery and admin callback tests in mobile and desktop browsers.

| Acceptance | Current v2 Phase 2 result |
|---|---|
| Google button source placement on both auth tabs | PASS — common auth renderer is shared; regression tests passed |
| Production OAuth build flag | PASS — Cloudflare API readback true in Production and Preview |
| Google consent + PKCE callback round-trip | MANUAL-DASHBOARD-STEP — Supabase Redirect URL allowlist/Google credentials and real browser consent not verified here |
| Admin callback defaults to /admin, normal user to /account | PASS in source regression tests; actual role-based browser login remains manual |
| Signup Terms and Privacy links | PASS — both URL targets and section anchor tested in source |
| Signed-out Bell explanation | PASS — source regression test passed; physical click/browser test remains manual |
| Modal lock integration | PASS in source regression tests for modal, drawer, mobile menu and expanded player owners |
| Real scroll/keyboard/touch/background-inert behavior on iOS Safari and Android | MANUAL-DASHBOARD-STEP — no physical browser/device session available |
| Escape closes only topmost overlay | PASS in source regression test; device interaction manual |



## v2 Phase 4 — unified Song / Video player source-exclusion implementation

### Implemented source changes

- Added src/lib/unified-player.js and loaded it from src/main.js. Existing Song playback remains on the original player engine; the new module is a single-source controller, not a second HTMLAudio engine.
- The controller adds a rounded Song | Video selector in the expanded player, with previous/next, play/pause, seek, current/total timer and volume.
- Video playback uses the YouTube IFrame API with privacy-enhanced host youtube-nocookie.com, enablejsapi, playsinline, and the current page origin.
- Switching into Video pauses the current audio, saves the same audio node/source for later Song restoration, removes its source and detaches the audio node from the active player DOM. The YouTube iframe is then mounted in a responsive 16:9 slot.
- Switching to Song destroys/unmounts the YouTube player/iframe and restores the same audio node/source. When a different playlist track is chosen, stale suspended audio and cached video IDs are discarded before the next engine is loaded.
- Video-mode elapsed/total time is read from the YouTube IFrame API; Song-mode times are read from the active audio element. Seek and volume controls are routed to whichever engine is active.
- YouTube-only tracks default to Video mode. Song mode is disabled when no direct preview audio is available; a fake 0:00 / 0:00 audio clock is not presented as a working song preview.
- The existing mini-player gets a single-line close button that stops both sources, clears media sources, hides the bar and dispatches the stop event. The expanded player close action minimizes to the mini-player and releases its overlay lock; the mini-player X fully stops playback.
- A thin gold progress indicator sits on the mini-player's top edge. CSS applies nowrap/flex shrink behavior for narrow viewports and keeps existing WemaBeatz theme tokens.
- Added regression tests for privacy-enhanced YouTube iframe, IFrame API, audio node detach/restore, mutual exclusion, source-specific clocks, seek and volume routing, stale source cleanup on track change, expanded/miniplayer close and progress styling.

### Phase 4 automated verification

| Test | Result |
|---|---|
| CI | PASS — run #175, commit fccc26508d5abf57647b5497981f1e62ae0c39cb |
| Pages deployment | PENDING — latest exact commit deployment not confirmed |
| Source mutual-exclusion regression tests | PASS — included in green CI run |
| IFrame API syntax/build | PASS — included in green CI run |
| Actual YouTube playback/seek/volume on physical browser | MANUAL-DEVICE-TEST — no browser/device session available |
| Actual MP3 playback and track switching | MANUAL-DEVICE-TEST — no browser/device session available |
| Mini-player layout at 360px and desktop | SOURCE/CSS TEST PASS; visual device test remains manual |

### Known Phase 4 limitation

- The legacy playback engine is preserved as the Song source and is observed/controlled by the unified controller. Validate queue changes, autoplay policies, and embedded-video restrictions in real Chrome Android and Safari iOS before marking player acceptance fully complete.


## v2 Phase 4 — unified Song / Video player (implementation in progress)

### Source modules changed

- Added src/lib/unified-player.js and imported it from the top of src/main.js. The existing Song playback module remains the sole HTMLAudio playback source; no second Audio instance is constructed.
- Added a unified Song / Video selector to the expanded player, using the existing player DOM. The controller drives the active source and keeps the two playback engines mutually exclusive.
- Video mode dynamically loads the YouTube IFrame API and creates the player with host youtube-nocookie.com, enablejsapi=1, playsinline=1 and the page origin.
- Video-mode activation pauses the current audio, removes its media sources and detaches the audio DOM node. The same audio node/source metadata is retained for Song-mode restoration.
- Song-mode activation destroys/unmounts the YouTube iframe before restoring the saved audio element. YouTube-only tracks disable Song mode and display the actual IFrame API timer rather than presenting a false 0:00 audio duration.
- The controller reads time/duration from the actual active source, routes seek and volume to that source, and synchronizes play/pause state with YouTube or HTMLAudio.
- Previous/Next delegates to the existing queue controls and clears the previous source first. Selecting a new card track clears stale audio/video state before the legacy engine loads the next source.
- The mini-player receives an X button, a slim gold progress line, and a nowrap flex layout. Clicking the X stops and clears both sources, hides the bar and signals the main app to close the expanded layer and release its modal lock.
- Clicking the expanded player close control minimizes back to the mini-player and releases the expanded overlay scroll lock without discarding the current track.
- src/styles.css appended mode, seek, volume, YouTube 16:9, mini close, progress and responsive styles using existing theme variables.

### Phase 4 regression coverage added

- Single-source mutual exclusion: detach audio when Video active, destroy iframe when Song active, no new Audio object created.
- YouTube privacy host and IFrame API enablejsapi options.
- Song and Video clocks, seeking, volume routing, active duration.
- Disable Song mode for YouTube-only beats.
- Audio node detach and restore, stale-source cleanup on track change.
- Mini-player stop button, source teardown, bar hidden state, gold progress indicator and modal-lock release.
- Legacy play controls routed to the unified controller to avoid duplicate play/pause toggles.

### Verification status

| Check | Result |
|---|---|
| Implementation source committed | PASS — files and functions are present in GitHub |
| Automated regression tests added | PASS — tests are present in tests/platform.test.js |
| CI test/build run for the latest unified-player commit | PENDING READBACK — tool returned no structured workflow result in the last check; do not infer pass/fail |
| Cloudflare Production deployment for the exact latest player commit | PENDING READBACK |
| Real YouTube IFrame playback, seek, volume and mute on mobile/desktop | MANUAL-DEVICE-TEST |
| Real MP3 play/pause, scrub/time, queue next/previous | MANUAL-DEVICE-TEST |
| 360px mini-player one-row layout and stop X | CSS/source tests added; MANUAL-DEVICE-TEST |
| YouTube-only track has no false Song mode | SOURCE IMPLEMENTED; browser verification remains manual |

### Known player acceptance conditions still to verify

- The legacy queue/player may reconstruct its markup during track changes. Confirm MutationObserver remount behaviour and the preserved active track/Video ID in Chrome Android and Safari iOS.
- Browser autoplay rules can require a direct user gesture for YouTube play; the Video selector is user-initiated but API initialization after the initial render must be tested.
- If the legacy engine attaches a new audio node after Video mode is active, the observer/play handler detaches it. Test rapid queue changes and slow network responses for a transient overlap.
- Confirm the old engine's time/seek controls are not duplicated visually underneath the new transport controls; the new controller currently adds its own transport panel to the expanded player.


## v2 Phase 5/critical regression batch — 2026-12-28

### Cross-flow JavaScript crash and persistent scroll lock

- The reported iterable error was traced to ModalLockManager loops using $(), which returns one HTMLElement, inside for...of loops.
- Both loops now use $$(), which returns an iterable array from querySelectorAll. This explains the shared failure in Search/Auth/Cart/Checkout overlay flows.
- The final unlock always removes body.modal-open and restores the snapshotted body/html inline styles and previous scrollY.
- Lock failure rolls back its owner stack and releases the initial page freeze if applying background inert state throws. Unlock failure also force-releases the final lock.
- Regression coverage asserts exactly two $$ selector loops, zero $ iterable loops, final modal-open removal and owner-stack release.

### Cart pricing/empty state

- Cart rows now render saved per-line licence prices. Cart subtotal/pack total updates whenever drawer state refreshes.
- Empty cart disables both Continue to checkout and Clear cart.
- Source regression tests cover price output, subtotal and disabled actions.

### Single-source player consolidation

- src/lib/unified-player.js is the only module that creates a YouTube IFrame API player. The legacy src/lib/player.js iframe/postMessage path has been removed; it delegates YouTube playback through the shared controller.
- Expanded controls now sit after the Now Playing header and track subtitle; only one expanded close control remains. Song artwork uses object-fit contain. Video mode hides artwork and Song mode removes the iframe.
- Queue/current playback state is bridged through wema:player-state, wema:player-mode and wema:player-stop. The controller drives source-specific time, seek and volume.
- Mini-player close control is mounted inside .player-inner, with a top gold progress line. X stops both sources and clears the queue/active track.
- CI #219 passed the player and UI regression suite. Real audio/video/seek and mobile interaction remain physical browser tests.

### Manual payment workflow correction and proof

- Live payments schema requires provider manual_offline for manual proof. The buyer-selected method is stored separately in payment_method. The previous Pages endpoint tried provider values such as ecocash_manual, which conflicted with the database constraint.
- Applied 20261228100000_wemabeatz263_manual_payment_method_v2.sql. The RPC validates signed-in owner, order state/amount, enabled method in public.site_settings, reference and optional private proof object; inserts/updates provider manual_offline plus separate payment_method; transitions to pending_payment_review; records audit/admin notification.
- Customer proof UI calls submit_manual_payment_proof_v2 with buyer JWT. The compatibility Pages Function uses SUPABASE_ANON_KEY plus the buyer bearer token, not a service-role insert.
- Admin Orders displays the customer payment_method and calls confirm_order_payment_atomic(order_id) or reject_order_atomic(order_id, reason).
- Checkout reads manual_payment_methods settings and renders only enabled methods with required receiver data. Current Production settings enable EcoCash only; PayPal and Western Union remain disabled until verified receiver details are provided.
- Rollback-only SQL tests passed:
  - EcoCash submission saved provider=manual_offline and payment_method=ecocash, order status=pending_payment_review.
  - Admin confirm changed order to approved and created exactly one receipt, licence agreement and Inbox message.
  - Admin reject changed order to rejected, payment status failed and created one payment Inbox message.
  - Disabled PayPal was rejected without creating a payment or changing the order.
  - All temporary records were rolled back.

### Active hosted-payment removal

- Deleted active files: functions/_shared/paynow.js, functions/api/payments/paynow.js, functions/api/payments/status.js and functions/api/webhooks/paynow.js.
- Removed hosted gateway variable placeholders from .env.example and wrangler.toml.
- Removed the live database apply_paynow_status RPC using 20261228110000_wemabeatz263_remove_legacy_hosted_payment_rpc.sql. Dependency query found no normal dependants; rollback-only validation succeeded; the migration was then applied.
- Replaced README.md, DEPLOYMENT-START-HERE.md, FILE-BY-FILE.md, docs/FILE-BY-FILE.md and docs/IMPLEMENTATION-STATUS.md with current manual-only checkout documentation.
- Removed the remaining Admin Studio fallback notice that exposed a dead hosted-payment webhook URL.
- Historical applied migration files remain for migration-history integrity. They may contain old provider strings as historical SQL, but active checkout, Pages routes/helper, env placeholders, operator docs and the live status RPC have been removed. Tests deliberately include former path names only as negative assertions.

### Cloudflare Production configuration

- Set Production VITE_GOOGLE_OAUTH_ENABLED=true via the Pages project edit API. Re-read confirms Production and Preview both true.
- Removed malformed unused Production variable SUPABASE_URL. through the env_vars null deletion. Re-read confirms the correct SUPABASE_URL remains and the malformed key is absent. Existing secret values were not read or displayed.
- Production variable names now include SITE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY, SUPABASE_URL, SYNC_SECRET, VITE_GOOGLE_OAUTH_ENABLED, YOUTUBE_API_KEY and YOUTUBE_CHANNEL_HANDLE. Pages still does not expose YOUTUBE_SYNC_URL or YOUTUBE_SYNC_SECRET; functions/api/admin/youtube-sync.js expects these names. SYNC_SECRET is a different binding name unless code explicitly maps it. Admin manual sync remains an unresolved configuration contract issue.

### CI and deployment

- GitHub Actions run #213 passed after active hosted gateway routes/tests were removed: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52189166529
- GitHub Actions run #218 passed tests/build for the manual-payment source and updated docs: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52189358092
- GitHub Actions run #219 passed tests/build for commit 9e0db8305fdbea212179821c8255e23dbf240cca: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52189708642
- Cloudflare Pages Production deployment d8c49096-08b9-4c3a-b209-c5c6c0f278cd for commit 9e0db8305fdbea212179821c8255e23dbf240cca completed with stage success.
- Latest stored health checks at 2026-12-27 23:40 UTC and 23:30 UTC show site HTTP 200, catalogue API healthy with 170 beats, Google Auth provider reachable/enabled and YouTube DB healthy. The GitHub public API health probe returns HTTP 403 warning; authenticated GitHub Actions #219 is green.
- Direct curl/browser requests from the local execution environment could not resolve the Pages hostname; route/API live probes and real DOM behavior have not been independently reproduced in this shell.

### Next exact open items

1. Fix Admin YouTube sync environment contract: Production Pages lacks YOUTUBE_SYNC_URL and YOUTUBE_SYNC_SECRET while currently exposing SYNC_SECRET. Verify the Worker URL/domain and set correct Pages names or update the server adapter.
2. Finish whole-repository cross-check for anchors, scripts, styles, API calls, Supabase table/column/RPC names and storage bucket names. Distinguish retained migration history from active source.
3. Fix remaining visual/content QA issues: sanitize raw YouTube descriptions; deduplicate homepage Top/New release IDs; correct SCAM/GRIND display titles; check cover watermarks; improve play-circle contrast; align Bulk pack buttons; complete usage caps and Exclusive quote CTA; speed reveals; add MADBOSS/1 LETHAL placement subtitles; stop repeated splash; add Home/Discover to footer; fix button types and empty SVG alt text; test image loading; expose social share links.
4. Finish BUG-06 selected-file persistence and large resumable upload; collaborator credits Admin CRUD; YouTube suppression Worker; notification/Inbox/favourites/Reatime; official PDF/delivery pipeline; Admin analytics and CSVs.
5. Run the 30-point acceptance matrix. Real browser, Google consent, SMTP delivery, real EcoCash payment and Android/iPhone tests remain MANUAL until actually performed.


## v2 Phase 6/8 continuation — legal terms, branded Auth email and latest verified deployment (2026-12-28)

### Database-backed licence terms

- functions/api/catalog.js now selects active public.license_templates including name, description, terms, price, version and exclusivity metadata.
- Each beat's nested active beat_licenses response includes the licence template terms. The API also returns the list of active licence templates for the royalties page.
- src/main.js cart rows now snapshot licence_terms and terms_version when a buyer selects a licence. If an old persisted cart predates those fields, checkout hydrates terms from the live catalogue record by beat ID and licence ID.
- Checkout renders the full terms for each cart item, requires a checkbox acceptance and captures buyer legal name plus typed signature. If an item's full terms are missing, checkout is blocked with a retry message rather than silently accepting generic terms.
- Beat detail licence cards and /royalties now display the actual Postgres template terms. Numeric stream, video and distribution caps are explicitly stated as "not specified" because the current database templates contain no numeric values. No legal caps were invented.
- Exclusive Rights is a quote request, not an automatic checkout tier; ownership assignment, existing licences, publishing, master rights and royalty terms require a separate written agreement.
- The public template read respects the license_templates active-row RLS policy. Active templates only are returned.
- The create_order database RPC was inspected and snapshots the current licence terms/version at order creation; the browser's rendered terms are not the authoritative legal source.

### Public YouTube text/title correction

- Applied migration 20261228120000_wemabeatz263_clean_public_beat_metadata.sql.
- Public beat description is now a clean WEMABEATZ-written editorial sentence using the canonical genre and verified BPM/key where present. Raw promotional text, contradictory free/non-free copy, contact strings and SEO-tag blocks remain in youtube_imports for internal reference but are no longer displayed in public beats.description.
- The title parser now also takes a meaningful suffix after the pipe when there are no quotation marks, fixing generic display titles for suffix names such as SCAM and GRIND.
- The one-time query was checked for SURRENDER, SCAM and GRIND after application; the public record descriptions no longer contain raw promotional/contact/SEO content.
- The homepage channel preview card now looks up the canonical beat by youtube_video_id and uses the cleaned public title instead of the long raw YouTube title.

### Homepage, player, visual and content QA fixes in the current source

- Homepage Top, New releases and Trending now use distinct beat-ID sets; the same record cannot be repeated in multiple sections.
- Removed the duplicate floating stat strip under the hero.
- Added Home and Discover to footer Explore links.
- Corrected social icon image alternative text to use the accessible provider label instead of empty alt/aria-hidden.
- Social-share panel on beat detail provides share URL patterns for WhatsApp, Facebook, X, Telegram, Instagram, TikTok and YouTube Studio. Instagram/TikTok open their official profiles; the user copies the beat URL when posting.
- Corrected TikTok profile URL to https://www.tiktok.com/@prod.wemabeatz.
- Added mobile theme selector inside the menu, keeps secondary navigation/admin controls within the menu below 760px, and reduces navbar action crowding.
- Default hero text/button color is explicitly light over the dark gradient/photo; gradient has a feathered seam. Success toast contrast was improved.
- Reveal transition duration reduced to 220ms; bulk pack cards use stretch alignment and bottom-aligned actions.
- Producer portrait is rendered in a 3:4 crop with zero padding/gap below the image.
- Beat-card play glyph now uses dark icon contrast on the gold circle.
- Mobile form input/select/textarea font-size is explicitly 16px.
- First Store row thumbnails are eager/high priority and other cards lazy/decode async.
- Same-tab repeated page loads suppress the full splash after the first load in that tab.
- The old trackless mini-player is now hidden until a playable selection exists.
- A track card key formatter was added for common key names; verify the function and its regex in the current source before relying on uncommon modes.
- A set-theme button was added to the mobile drawer; automated source test confirms the action handler exists.

### Branded Supabase Auth email templates

- Added source templates:
  - supabase/templates/confirmation.html
  - supabase/templates/recovery.html
  - supabase/templates/magic-link.html
  - supabase/templates/email-change.html
  - supabase/templates/invite.html
  - supabase/templates/reauthentication.html
- These use Supabase-supported one-time variables (.ConfirmationURL, .Email, .NewEmail and .Token) and do not construct manual Auth tokens.
- Added docs/SUPABASE-AUTH-EMAIL-SETUP.md, covering domain verification, SPF/DKIM/DMARC, custom SMTP, subjects, Supabase callback allowlist and real mailbox testing.
- README.md and DEPLOYMENT-START-HERE.md link to the email template/SMTP guide.
- Regression tests check the six template sources and SMTP guide, and verify that SMTP/secret values do not enter src/config.js.
- Important: templates are source files only, not activated in live Supabase Auth. Supabase dashboard templates have not been updated because this connection does not expose Auth template mutation and the sending domain/SMTP credentials still need owner verification. Custom sender setup must be completed in Supabase Dashboard. The sender cannot safely be changed to an unverified address.

### Supabase Auth email operations required

1. Verify a domain owned/controlled by WEMABEATZ and publish provider-supplied SPF, DKIM and DMARC DNS records.
2. Configure a dedicated SMTP provider account (the repository guide documents Resend SMTP values); create a dedicated API key.
3. In Supabase Dashboard → Authentication → SMTP Settings, configure the verified From address, sender name WEMABEATZ263, SMTP host/port/username, and secret password.
4. In Authentication → Email Templates, paste each matching file and set the documented subject.
5. Keep email confirmation enabled; use the correct Supabase Site URL and callback allowlist.
6. Verify signup confirmation, recovery, magic link, change-email and reauthentication with an external mailbox; inspect provider delivery/bounce logs and Supabase Auth logs.
7. Supabase built-in SMTP has low test-only sending limits and is not appropriate for customer verification. The documentation notes the current vendor-published limit; re-check the dashboard plan's actual quota before launch.

### Latest CI and Production Pages verification

- GitHub Actions run #252 succeeded: https://github.com/juniorkaruma676-arch/Wemabeatz263/actions/runs/52192162993
- Run #252 commit: 769cdcf9ef52294115ab512c58f157f01f0d16d0.
- Cloudflare Pages Production deployment 57f348dd-ed58-4911-9b32-4d88781744e5 for the same commit completed with deploy status success.
- Cloudflare Production environment key names and types were read back without printing secret values. Production currently has:
  - Public build values: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_SITE_URL, VITE_YOUTUBE_CHANNEL_URL, VITE_YOUTUBE_CHANNEL_HANDLE, VITE_GOOGLE_OAUTH_ENABLED=true.
  - Server bindings: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY (secret_text), SYNC_SECRET (secret_text), YOUTUBE_API_KEY (secret_text), YOUTUBE_CHANNEL_HANDLE, SITE_URL and YOUTUBE_SYNC_URL.
  - YOUTUBE_SYNC_URL is https://wemabeatz-youtube-sync.lilmjk0fficial.workers.dev.
- Preview currently has the public build variables and YOUTUBE_SYNC_URL but does not have the server-side secret bindings. Do not assume YouTube Admin sync or secret-dependent server functions work from Preview until its secret environment is separately configured.
- Worker workers.dev route is enabled. Required binding names exist (values not displayed). Worker URL and Pages URL names are aligned; Pages endpoint uses YOUTUBE_SYNC_SECRET or server-side SYNC_SECRET fallback.
- The Pages env map was restored by reading and merging the whole existing Production/Preview maps, keeping secret objects intact. This replaces earlier partial env updates that accidentally dropped public values.
- Auth redirect allowlist and custom SMTP remain dashboard tasks; no real Google OAuth round-trip or email delivery is claimed.

### Remaining precise high-priority work

1. Full Auth flow verification: real Google OAuth from external browser, signup confirmation from verified sender, password recovery, mobile callback redirect and admin-role redirect.
2. Admin Studio YouTube suppression restore UI and Worker sync filtering from suppressed_youtube_ids.
3. Admin CRUD for YouTube and manual beats; collaborator/royalty split management.
4. BUG-06 selected-file persistence and resumable uploads to verified project file-size limit.
5. Verify the player on real Android Chrome/iPhone Safari; no physical browser test has been performed here.
6. Re-check mobile 360px targets: current compact header icons are 38px in a narrow 420px rule, below the requested 44px minimum. Tune without reintroducing overlap.
7. Complete licence/legal document PDF generation and actual signed download entitlement; no master files exist for the imported YouTube-only rows.
8. Notification/inbox/favourite frontend Realtime completion, broadcast UI and admin analytics/CSV exports.
9. Complete whole-repository link/API/storage/CSS reference cross-check and all 30 acceptance tests.
10. Run an external customer EcoCash transaction only after separately verifying the actual merchant recipient and test with admin approval; current SQL tests were rollback-only and did not debit real funds.


## 0.11 Live-stack revalidation and critical-flow patch (2026-12-28)

This addendum supersedes earlier Phase 0 statements in this file where they describe a separate 170-item YouTube-import catalogue and zero canonical published beats. Those counts were stale at the time of this re-check.

### Confirmed production topology

- Production Pages project: `wemabeatz263`, serving `https://wemabeatz263.pages.dev`.
- Source: GitHub repository `juniorkaruma676-arch/Wemabeatz263`, production branch `main`, Pages output directory `dist`, build command `npm run build`.
- Supabase project ref: `ykryezwminmmwhjmexjy`, active/healthy, Postgres 17.12.
- The last observed production deployment before this patch used commit `6e89fa1c5e1a8ed4ed0f573b496d793a62f5fdf9` and reported successful build/deployment stages. The matching GitHub Actions run `WEMABEATZ checks` #253 completed successfully.

### Corrected live catalogue evidence

A read-only SQL query against the connected production database returned:

| Check | Observed value |
|---|---:|
| Published rows in `public.beats` | 170 |
| Published rows with `source_type='youtube'` | 170 |
| Active rows in `public.beat_licenses` | 340 |
| Active licences joined to published beats and active templates | 340 |
| Published beats with no slug | 0 |
| Published beats linked to a YouTube video ID | 170 |
| Published beats with `bulk_eligible=true` | 170 |

The live database therefore already has canonical published beat rows, slugs, active licence mappings, and bulk eligibility for all 170 YouTube-sourced beats. Do not run a destructive re-seed or replace these rows with synthetic demo records. The current public catalogue function requests canonical `beats` and nested `beat_licenses/license_templates`; the existing FK `beat_licenses_license_code_fkey` supports that nested relationship.

### Production environment caveats

- `VITE_GOOGLE_OAUTH_ENABLED` is set to `true` in the Pages production variable list. The current `openAuth()` source renders Google above the email divider, and `completeAuthCallback()` exchanges PKCE codes or accepts returned session tokens. A real Google consent-screen round trip and Supabase redirect allowlist remain external dashboard checks.
- The Pages variable list contains `SUPABASE_SECRET_KEY`, but the connector did not provide a verifiable non-empty secret value; `SUPABASE_SERVICE_ROLE_KEY` is not listed. The server helper requires one of those server-only credentials for privileged admin requests. No secret value has been copied to this ledger.
- `YOUTUBE_API_KEY` and `SYNC_SECRET` were returned without usable configured values. `YOUTUBE_SYNC_URL` is present. Admin YouTube sync/metadata operations therefore still require a verified server-side configuration review.
- A connector-originated HTTP probe to `/api/catalog`, `/store`, and `/auth/callback` returned 403 at the edge. This does not prove the public site is down; it means this connector context could not perform a browser acceptance test. Do not mark live visual, mobile, Google OAuth or purchase acceptance as passed from that response.

### Critical-flow source changes in this release

| Area | Exact code changes | Evidence standard |
|---|---|---|
| Shared overlay/interaction crash candidate | `src/main.js`: normalise `querySelectorAll` with `Array.from`; stop mutating a saved ARIA/inert snapshot during unlock; add reference-manager `reset()` and `refresh()`; preserve the pre-existing body `modal-open` class. | Regression tests added; production click-path still requires browser reproduction. |
| Stuck scroll lock after SPA transitions | `src/main.js`: close app-owned drawer/mobile/player overlays before the app root is replaced; refresh inert/ARIA background state after the new DOM is inserted; clear any stale modal/drawer/player owner on navigation and `popstate`. | Source-level regression tests added; verify scroll restoration in Safari/Android after deployment. |
| Cart prices and totals | `src/main.js`: cart state updater now redraws `#cart-items` as well as per-line prices, subtotal, and empty-cart disabled states after every mutation. Existing canonical data has 340 active licence rows. | Static regression test added; confirm a real $29.99 cart item in browser before acceptance. |
| Player mini-bar and exit | `src/main.js`: hide the empty mini-player initially, expose ARIA visibility state, add a distinct minimize control and full-stop `X` in the expanded player. `src/styles.css`: undo the later `position:relative` override and retain fixed positioning/single-row controls. | Static regression test added; real YouTube iframe and direct-audio playback still require browser testing. |

No production SQL migration, payment operation, environment-secret change, or production data mutation was performed in this patch.

### Current acceptance status after source patch

- The four user-prioritised blockers have code-level changes and added source regression tests.
- GitHub Actions and the Pages deployment triggered by this release must be checked before describing the patch as built or deployed.
- Manual-dashboard/browser requirements remain open: Google Cloud OAuth client configuration, Supabase Site URL/redirect allowlist and Auth email templates/SMTP, non-empty server-side Supabase secret, YouTube API key and sync secret, real cart purchase, modal scroll restoration, and Android/iPhone player playback.
- No BUG or REQ item is marked fully accepted merely because a source patch exists. The 30-point acceptance matrix remains the sign-off gate.



### CI correction for the first hotfix commit

The first GitHub Actions run for commit `590f591f6f02162365ef212c8b17c26ec45bcd10` exposed a source-edit issue before the build step: the multi-selector helper had been written under the existing single-selector name rather than a separate helper name, causing a duplicate declaration and leaving the new helper call sites unresolved. The original manager-count assertion also expected two query loops after one loop had correctly been removed from the unlock path. This follow-up changes the collection helper to `qsa()`, updates all of its call sites, and adjusts the regression expectations to the one remaining background collection loop. The failed run is retained as evidence; no pass is recorded until the next workflow completes successfully.


## 0.12 Admin RLS authentication hotfix (2026-12-28)

### Live root cause

The Pages Functions used `serviceKey(env)` for `requireAdmin()`, making the role check dependent on `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`. The production `SUPABASE_SECRET_KEY` binding was empty and no `SUPABASE_SERVICE_ROLE_KEY` binding was present, so the API could throw the server-key error before checking administrator status.

The live policy inspection confirmed `profiles_select_own` permits an authenticated user to read their own profile; `public.is_admin()` checks profile role and suspension state; the YouTube draft queue has an admin-only RLS policy; payment rows and private `payment-proofs` Storage objects are protected by owner/admin RLS. The `payment-proofs` bucket is private and its current 20 MiB upload limit is not enough for the separately requested 100MB+ audio/stem architecture.

### Code correction

- `functions/_shared/supabase.js`: added `userRequestHeaders()` and `sbRestAsUser()`, sending the public anon key as `apikey` and the authenticated user's JWT as `Authorization: Bearer`; `requireAdmin()` now reads the caller's own `profiles` row through RLS instead of needing a server secret.
- `functions/api/admin/youtube-lookup.js`: imported-catalogue metadata lookup uses the signed-in admin JWT and RLS; YouTube Data API and oEmbed fallbacks remain, and fallback failures log context.
- `functions/api/admin/youtube-save-draft.js`: queue read and upsert use the admin JWT and the deployed `youtube_store_queue_admin_manage` policy.
- `functions/api/admin/payment-proof.js`: payment row lookup and signed proof preview use the admin JWT and the existing private Storage RLS policies.

No SQL schema or RLS policy was changed. This patch uses already-deployed rules. Server secrets remain necessary for privileged background operations, notably the YouTube sync Worker. The Pages `SYNC_SECRET` and `YOUTUBE_API_KEY` bindings were observed empty, so channel sync and richer YouTube API metadata still require valid server-side configuration.

A regression test was added to verify these routine admin actions use authenticated JWT + PostgreSQL RLS. CI and Pages deployment must pass before this patch is treated as deployed.

## 0.13 Admin role consistency and helper RPC hardening (2026-12-28)

The live role join returned the owner/admin profile with two rows in `public.user_roles`: `admin` and `customer`. The profile table still resolved the account as `admin`, so this was inconsistent role metadata rather than loss of administrator privilege. The existing `handle_new_user()` trigger always inserted `customer`, including when a pre-provisioned administrator profile already existed.

The new idempotent migration `20261228080000_wemabeatz263_admin_role_consistency.sql`:
- Updates `public.handle_new_user()` so it creates a `customer` role only when the profile does not already have role `admin` or `super_admin`.
- Deletes only `customer` role mappings for profiles already marked `admin` or `super_admin`. It does not create or promote an administrator and does not change profile roles.
- Revokes direct execution of `public.generate_doc_code(text)` from PUBLIC, anon and authenticated. Guarded order/approval SECURITY DEFINER functions, owned by the function owner, continue to call this internal helper.

A regression test checks the new trigger and grants. Live verification of the migration and role counts is required before this item is marked complete.


## 0.14 YouTube suppression is enforced at sync and public catalogue boundaries (2026-12-28)

### Live cause
The existing canonical import migration already excluded active suppressed_youtube_ids, but the recurring YouTube Worker still enumerated every public uploads-playlist ID and wrote public imports without consulting that table. The public catalogue endpoint separately returned every public youtube_imports row and appended RSS feed previews without checking suppression. A removed canonical beat could therefore remain visible as a YouTube preview, and a later sync could update that import row again.

### Database protection
Applied additive migration 20261228130000_wemabeatz263_suppressed_youtube_public_filter.sql. It defines public.filter_public_youtube_video_ids(text[]) as a SECURITY DEFINER, read-only function with an empty search path. It accepts only caller-supplied valid 11-character YouTube IDs, caps each call at 1,100 IDs, and returns only IDs that are not actively suppressed. It does not return suppression reasons, timestamps, user IDs or the suppression table itself. Execution is granted only to anon and authenticated for this narrow filtering operation.

### Source correction
- functions/api/catalog.js filters both persisted youtube_imports and RSS fallback items through the public allow-list RPC. If the RPC fails, the catalogue request fails closed rather than displaying suppressed records.
- youtube-sync-worker/src/index.js checks active suppression records in bounded batches before the YouTube metadata API fetch and skips those IDs. The sync result reports checked and suppressed counts separately.
- tests/platform.test.js adds regression assertions for catalogue suppression, RPC privacy, and Worker prefilter behaviour.

The production table currently contains zero active suppression rows, so this change preserves every currently published beat. The Admin UI delete/suppression workflow and restore UI remain separate work; this patch ensures any active suppression is respected at both read and recurring-sync boundaries.

## 0.15 Approved downloads aligned with payment approval and buyer-owned Storage RLS (2026-12-28)

### Live root cause
The production RPC public.confirm_order_payment_atomic(uuid) sets order.status = 'approved'. The existing download endpoint accepted only status 'paid', so a confirmed buyer could be denied a download even though the payment and receipt were approved. The endpoint also hard-required SUPABASE_SERVICE_ROLE_KEY while the Pages project has no populated binding under that name. The private beat-masters bucket had admin-only Storage object policies; buyers had no SELECT policy for eligible purchased master objects.

### Database changes
Applied additive migration 20261228140000_wemabeatz263_secure_buyer_downloads.sql. It adds private.can_download_master_object(text), which checks whether the authenticated buyer has an approved/auto-approved/paid order whose licence covers that exact master path; adds public.get_approved_download_path(uuid,text), which returns a master path only for an eligible owned order (or an admin); and adds storage policy buyer_download_beat_masters_select for the private beat-masters bucket. WAV is limited to Premium; MP3 is limited to Basic/Premium. Anonymous callers cannot execute the purchase-path RPC.

### Code changes
functions/api/download.js no longer requires or sends a service-role key. It resolves the eligible purchased path through the authenticated user's JWT, then requests a 120-second signed URL using that same JWT and Storage RLS. The approval check now agrees with the production approval RPC.

Regression tests cover the approved status, caller JWT, private Storage SELECT policy and licence format restrictions. Verify with a real approved test order after deployment; no fake/test purchase was inserted into production.
### Download regression-test adjustment
The legacy test expected a direct nested order row and status = paid, which was the defect being corrected. Replaced it with assertions for the authenticated get_approved_download_path RPC, caller JWT Storage signing, rejection of direct service-role credentials, and short-lived signed URL expiry. This changes the test to match the production approval state machine, including approved and auto_approved orders.

## 0.16 Canonical BeatStars business destination (2026-12-28)

The single source of truth in `src/config.js` previously used the shortened bsta.rs redirect for BeatStars. The user's verified business handle is `Prodby_Wema`; the config now uses `https://www.beatstars.com/Prodby_Wema` so footer, account card and contact surfaces can share the canonical destination. Instagram, TikTok and YouTube destinations remain aligned with the confirmed handles already supplied for the site. A regression test checks the central config values and the footer's BeatStars binding.

This verifies consistency of configured link targets, not the existence of the external social accounts; actual profile redirects must be checked in a normal browser with access to those platforms.
## 0.17 Account purchase status follows payment-approval RPC (2026-12-28)

The purchase confirmation RPC records successfully reviewed purchases with status `approved` (and the auto-approved Free Non-Profit path uses `auto_approved`), while parts of the Account UI and payment-return page only recognised `paid`. That hid licensed-beat counts and download/license document actions after successful Admin approval even though the download authorisation RPC allowed the approved status.

`src/main.js` now recognises `paid`, `approved`, and `auto_approved` for the licensed-beat KPI, completed-order styling, purchased media/document actions and verified payment-return state. Pending and rejected orders remain non-downloadable. A regression test checks the UI status guard.

## 0.18 Authentication diagnosis and sign-up recovery hotfix (2026-12-28)

### Verified root causes and account state

- The mobile screenshot shows Supabase Auth HTTP 400: `Unsupported provider: missing OAuth secret`. This is an Auth provider configuration failure before Google's consent page, not a missing front-end Google button.
- GitHub source confirms the Google button exists above the email divider in both tabs, and `signInWithOAuth` targets `/auth/callback`. The callback exchanges authorization codes or restores returned tokens, then uses the PostgreSQL profile role to route admins to `/admin` and ordinary users to `/account`.
- Supabase Auth logs contain repeated HTTP 400 requests to `/authorize` matching the reported Google attempts.
- The administrator account supplied by the owner exists in `auth.users`, has a confirmed email and password credential, and its `public.profiles` row is `admin` and not suspended. Its `public.user_roles` mapping contains only `admin`.
- The account's current password cannot be verified from the database because Supabase stores a one-way password hash. The app now gives an actionable invalid-credentials message and preserves the Forgot password path.
- Contact cards already use direct `wa.me`, `tel:`, `mailto:`, YouTube, BeatStars, TikTok, Instagram and PayPal hrefs from `src/config.js`.

### Source changes in this hotfix

- `src/main.js`: explicit styling hooks and accessibility attributes on required signup Terms/Privacy links; invalid-password, unconfirmed-email and rate-limit messages; provider-specific OAuth error and callback messaging.
- `src/styles.css`: clear underlined gold Terms/Privacy links and a 20px checkbox target on the mobile signup form.
- `tests/platform.test.js`: regression tests for terms link targets/required state, invalid email sign-in recovery, Google provider errors and Contact-page destinations.
- `docs/GOOGLE-OAUTH-SETUP.md`: exact Google Cloud, Supabase URL/provider, Cloudflare Pages and SMTP setup steps for the connected production project.

### External configuration still required

Supabase's Google provider cannot be completed from repository code: the owner must create a Google OAuth Web client, then paste the Client ID and Client Secret into **Supabase Dashboard → Authentication → Sign In / Providers → Google**. The exact Google redirect URI and URL allowlist are documented in `docs/GOOGLE-OAUTH-SETUP.md`. Supabase custom SMTP and the branded templates also require the dashboard steps in `docs/SUPABASE-AUTH-EMAIL-SETUP.md`.

This source commit does not store, request or expose the owner's Google Client Secret, SMTP password, service-role key or account password. A successful CI run proves source integrity only; real Google consent, external mailbox delivery, email login and the admin browser session remain mandatory manual acceptance tests.

## 0.19 Resumable Admin media upload and Premium stems (2026-12-28)

### Live root causes
- The Admin uploader used one-request Storage uploads for every file and capped MP3/WAV masters at 50 MiB. It had no retained File map, file preview cards, TUS transfer, progress/retry/cancel or trackout-stems field.
- Live Storage already contained private `beat-stems` at 100 MiB with admin INSERT/UPDATE/DELETE RLS, and `public.beats.stems_path` existed. The publish RPC did not persist `stems_path`; buyer download supported only MP3 and WAV.

### Source and database changes
- Added `tus-js-client@^4.3.1` and Supabase direct Storage TUS uploads using 6 MiB chunks, retry delays, previous-upload lookup, authenticated admin JWT plus public API key, and progress showing percent, uploaded/total MiB, speed and ETA with Cancel.
- Added in-memory File retention and per-file cover/audio/archive previews with Remove controls. File requirements are validated against the retained File object so recreating the input does not discard the selection. The form resets only after successful publication.
- Added optional private ZIP/RAR/7Z trackout support. Stems require a WAV master and Premium licence; files larger than 6 MiB use TUS.
- Applied migration `20261228150000_wemabeatz263_resumable_media_and_stems.sql` to raise private master/stem bucket limits to 100 MiB, allow supported media/archive MIME types and persist `stems_path` through `admin_publish_beat`.
- Applied migration `20261228151000_wemabeatz263_premium_stems_download.sql` to extend approved-buyer checks and private Storage RLS so only Premium buyers (or admins) can download from `beat-stems`.

### Remaining proof requirements
CI and Pages must pass before this source patch is considered released. A real Admin upload from a phone and an interrupted large-file transfer on slow mobile data still need device-level validation. Supabase's project-plan upload cap may be lower than the bucket cap; confirm the plan limit before promising files above 100 MiB.


### CI assertion adjustment for the new TUS dependency
The first validation run for commit `31f8ae7d6c6f5f2c313c27b48f2f3579ada43a66` passed 85 of 86 tests. The sole failure was a pre-existing import-order assertion requiring `unified-player.js` to be the first import. The upload patch adds the TUS module import before it; the actual player module and its behavior are unchanged. Updated the assertion to check both imports in their required sequence.

## 0.20 Stems archive extension validation hardened (2026-12-28)

The previous generated SQL escaped a literal dot incorrectly. The live publish function is updated using the unambiguous regular-expression character class `.*[.](zip|rar|7z)$`. The new idempotent migration `20261228152000_wemabeatz263_stems_extension_validation.sql` records that rule. Live tests verify `.zip`, `.rar` and `.7z` match while `.exe` does not.

## 0.21 Canonical YouTube catalogue saleability and master attachment (2026-12-28)

### Live cause
The 170 published canonical YouTube beats have active licence rows and are bulk-eligible, but none has a private MP3/WAV master path. A YouTube video is a public preview, not a licensed downloadable master. The previous create_order RPC did not validate the actual master object in private Storage, so the UI could offer a licence that could not be fulfilled.

### Production database migration already applied
`wemabeatz263_saleable_media_and_youtube_admin` adds `get_public_beat_saleability(uuid[])` returning safe availability booleans; admin-only `admin_list_beat_media_status()`; admin-only audited `admin_attach_beat_media(uuid,text,text,text)` verifying uploaded private objects; and replaces `create_order(...)` so Basic requires an MP3 object, Premium requires MP3 + WAV, and preview-only rows are rejected at the database boundary including bulk orders.

### Source updates
`functions/api/catalog.js` returns `purchasable_basic` and `purchasable_premium` flags and `bulk_eligible` without exposing private paths. Store cards, beat detail, cart and bulk selection now prevent purchase when private masters are absent. Admin attachment controls are the next source change.

All 170 YouTube rows remain previews with existing licence/pricing data preserved. They are not purchasable until actual licensed master files are supplied and attached. No YouTube video is silently converted into the producer's saleable master.


## 0.22 Order-time media fulfilment (2026-12-28)

The live database has been changed so customers can place orders for all 170 published YouTube-linked beats without a pre-existing master file. The Admin must attach the original MP3 for Basic or MP3 + WAV for Premium from the payment-review screen before confirmation. The payment confirmation RPC verifies real private Storage objects and refuses to approve or issue documents if required delivery files are missing. Store cards, licence pages, cart and bulk selections must use active licence rows, not master availability. Added per-order Admin upload controls using resumable TUS uploads to `beat-masters` / `beat-stems`. The 170 published rows, 340 licence rows and bulk eligibility flags remain intact.


CI note for commit `08d8f00188e64ccd102bf114ae2912f4f220aa4c`: 89 of 90 tests passed. The single failed assertion expected a different comment phrase in the new migration; its behaviour assertions and the catalogue-purchase workflow passed. Updated the test to match the actual explanatory SQL comment.
