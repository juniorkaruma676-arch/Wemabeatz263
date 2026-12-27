# WEMABEATZ263 — Implementation status

This file records source/database implementation evidence and separates it from real-browser/provider verification. A source change or successful SQL dry-run is not, by itself, proof that the live customer journey works on every device.

## Live foundation

- Production site: https://wemabeatz263.pages.dev
- GitHub: juniorkaruma676-arch/Wemabeatz263, main
- Supabase project: ykryezwminmmwhjmexjy
- Cloudflare Pages project: wemabeatz263
- YouTube sync Worker: wemabeatz-youtube-sync
- Existing Supabase migration history is preserved. The canonical schema bootstrap is separate from additive timestamped production migrations.

## Implemented and database-verified

- Canonical YouTube-linked catalogue: 170 published beat rows.
- Active Basic and Premium licence rows: 170 each at 2,999 and 4,999 cents.
- All 170 imported records have unique slugs and are bulk-eligible.
- BPM and key parsers populate values only where reliable metadata is present; missing fields remain blank rather than guessed.
- Private collaborator royalty-split data has admin-only database access; the public credit RPC does not return split percentage.
- YouTube suppression and account inbox tables/RLS exist. The recurring Worker still needs to consult the suppression table before automatic re-import can be guaranteed.
- Profile immutability triggers, identity-change request workflow and atomic admin approval functions exist.
- Manual proof submission RPC stores internal provider=manual_offline separately from the buyer-selected payment method.
- Live payment settings currently enable EcoCash only. PayPal and Western Union are disabled until verified receiver configuration is supplied.
- Rollback-only tests verified EcoCash submission → pending_payment_review → administrator confirmation → approved, with exactly one receipt, licence agreement and Inbox message.
- Rollback-only tests verified rejected payment state, failed payment record and customer Inbox notice.
- Disabled PayPal submission was rejected without changing the order or creating a payment.
- RLS/royalty tests verified public users cannot directly select collaborator rows or royalty split data; the narrow public credits RPC returns only public fields.
- The obsolete hosted-payment Pages routes/helper and live status RPC have been removed. Old applied migration source files remain for migration-history integrity; they are not active checkout routes.

## Implemented in frontend/server source; real-device tests still required

- Google OAuth button appears above email/password on both auth tabs; app callback exchanges PKCE and routes based on the database profile role.
- Production and Preview Google OAuth build flags have been enabled.
- ModalLockManager uses multi-element DOM query iteration, ref-counted owners, body/html freeze, background inert/aria-hidden and scroll restoration. The root iterable crash that affected search/auth/cart/checkout was traced to attempting to iterate the single Element returned by the one-element selector helper.
- Store cards display a starting price and one View licences action; beat pages resolve by slug, UUID or YouTube video ID; Bulk selection considers published items with active matching licences.
- Player source handling is consolidated around one YouTube IFrame API owner plus the legacy HTML-audio Song source; controls and mini-player dismissal are implemented.
- Cart line prices and subtotal are rendered; checkout/clear actions are disabled for an empty cart.
- The manual payment compatibility API now forwards the authenticated buyer token to the owner-scoped RPC and does not need a service-role key for that customer proof submission.

## Outstanding release blockers / incomplete areas

1. Real browser verification of Google OAuth, email confirmation, recovery and deep-link callback is still required. Supabase Auth URL allowlist and provider credentials must be checked in the dashboard.
2. Physical Android Chrome and iPhone Safari verification remains open for the modal lock, focus trapping, Song/Video source exclusion, seek, progress, cart and checkout.
3. The latest frontend commit must have a green GitHub Actions run and successful matching Cloudflare Pages Production deployment before it is called deployed.
4. The Admin YouTube sync Worker has not yet been changed to consult suppressed_youtube_ids.
5. The new collaborator table/RPC still needs Admin UI CRUD, split review, deletion suppression/restore and safe storage cleanup UI.
6. Master audio/stem uploads need retained File state, selected-file preview cards and resumable TUS/R2 upload with retry/cancel/progress. Do not promise 100MB+ until project plan limits are confirmed.
7. YouTube-only catalogue records have no direct master audio files; secure download must stay locked until a real source file is uploaded and attached.
8. Receipt and licence PDFs, signed download delivery, Account Inbox UI, realtime frontend subscriptions, notification broadcast UI and favourites completeness need full end-to-end testing.
9. PayPal and Western Union are disabled until real recipient details are verified and saved. EcoCash USSD is a handset menu shortcut, not an automatic debit/push.
10. SMTP/custom sender, verified email delivery, resend of verification emails, transactional purchase mail and bounce/rate-limit handling need provider setup and tests.
11. Admin Analytics, CSV export, collaborator split ledger, full media CMS and complete admin user-management remain incomplete or not fully production-verified.
12. Whole-repository link/API/class/route cross-check and all 30 acceptance tests still need completion.
13. Homepage contrast/hero seam, duplicate Top/New releases, raw YouTube description sanitization, producer photo gap, bulk button alignment, full licence usage caps, reveal speed, placements subtitles, splash screen frequency, footer Explore links and HTML accessibility issues from the latest QA list remain open unless separately recorded as fixed in BUILD_LEDGER.md.

## Manual payment method operations

- EcoCash: currently enabled using the verified WEMABEATZ recipient configured in public.site_settings. Verify the merchant recipient before taking live payments.
- PayPal: leave disabled until the account's receiver email/payment URL and Zimbabwe settlement availability have been independently checked.
- Western Union: leave disabled until the exact recipient name and payout location have been verified.
- Never mark paid based on a proof screenshot alone. Confirm the transaction independently before calling the approval RPC.

## Current release assessment

**Not final sign-off.** Substantial database and source work is present, and rollback-only tests validate key security/payment transactions. The website still needs green CI/deployment readback for the latest batch and real-browser/device/provider acceptance before it can be called fully production-verified.
