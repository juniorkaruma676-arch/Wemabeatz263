# WEMABEATZ263 — WemaBeatz music store

The WEMABEATZ263 website connects Zimbabwean creativity with Jamaican energy through modern Traphall production. The producer bio is: “Connecting Zimbabwean creativity with Jamaican energy through modern Traphall production. Born and bred in Mhangura. Producing since 2019.”

Production site: https://wemabeatz263.pages.dev  
Official YouTube: https://www.youtube.com/@Prod.Wemabeatz263

## Application stack

- Vite and vanilla JavaScript frontend deployed to Cloudflare Pages.
- Cloudflare Pages Functions for authenticated API endpoints.
- Supabase Auth, PostgreSQL, Row Level Security, Realtime and private/public Storage.
- A separate Cloudflare Worker with an hourly Cron Trigger for public YouTube channel metadata and statistics sync.
- Database-authoritative beat catalogue, licence pricing, orders, manual payment proof, atomic administrator approval and account documents.

## Current production state

The site is deployed on Cloudflare Pages and connected to GitHub and Supabase. The production domain is the Pages origin above. Production and Preview have the public Google OAuth build flag enabled. Google sign-in still requires the Supabase Auth redirect allowlist and an actual browser consent round-trip to be verified.

The canonical catalogue currently contains 170 published YouTube-linked beat records. Each has an active Basic licence at $29.99 and Premium licence at $49.99; all 170 are marked eligible for the bulk selector. Exclusive Rights remain quote-based. YouTube metadata does not provide a downloaded master file: imported videos have public video previews and thumbnails, but no MP3/WAV/stems master until the administrator uploads and attaches the authorised files. Never promise a master download where no private source file exists.

Checkout is manual-proof-only. The current live payment configuration enables EcoCash. PayPal and Western Union are deliberately hidden until the administrator supplies verified receiver details and enables them in the database. An EcoCash USSD link opens the customer's handset menu; it does not initiate an automatic merchant push or debit a wallet.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- GitHub account with access to this repository
- Cloudflare account
- Supabase account
- Google Cloud project for YouTube Data API v3 and Google OAuth

## Local development

1. Clone this repository.
2. Copy .env.example to .env.
3. Set the browser-safe VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and VITE_SITE_URL values.
4. Run npm install.
5. Run npm test.
6. Run npm run build.
7. Run npm run dev for local development.

Only public Supabase URL/anon key and other deliberately public build values belong in VITE_ variables. Never put service-role/secret keys, YouTube server keys or SMTP credentials in browser configuration.

## Cloudflare Pages configuration

Build settings:

- Framework: Vite
- Build command: npm run build
- Build output directory: dist
- Root directory: /

Public build variables (set separately for Production and Preview):

- VITE_SUPABASE_URL
- VITE_SUPABASE_ANON_KEY
- VITE_SITE_URL
- VITE_YOUTUBE_CHANNEL_URL
- VITE_YOUTUBE_CHANNEL_HANDLE
- VITE_GOOGLE_OAUTH_ENABLED

Server-only Pages Function variables/secrets:

- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY or the supported server-side SUPABASE_SECRET_KEY
- SITE_URL
- YOUTUBE_SYNC_URL
- YOUTUBE_SYNC_SECRET
- YOUTUBE_API_KEY only where a Pages Function needs server-side YouTube API lookup
- RESEND_API_KEY only after outbound email is configured

Never expose server-side keys in client JavaScript, HTML or public VITE_ variables. Configure Production and Preview independently. Pages discovers the root functions/ directory automatically.

## Supabase authentication and Google OAuth

The application OAuth callback is:

https://wemabeatz263.pages.dev/auth/callback

Add that application callback to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs. Set the canonical production Site URL to https://wemabeatz263.pages.dev. Add preview/local callback addresses only when they are needed.

In Google Cloud Console → APIs & Services → Credentials, configure the OAuth 2.0 Web Client with:

- Authorized JavaScript origin: https://wemabeatz263.pages.dev
- Authorized redirect URI: https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback

The Google provider redirect URI above is the Supabase Auth callback; the app callback is a separate final redirect after Supabase finishes OAuth. Configure the actual Google Client ID and Client Secret in Supabase Auth → Providers → Google. Do not place either secret in the frontend or GitHub. Test new-user signup, email verification, Google login, sign-out, password recovery and role-based /admin routing in a real browser.

## Branded Auth email and SMTP setup

The six WEMABEATZ-branded Supabase Auth HTML templates and SMTP activation checklist are in [docs/SUPABASE-AUTH-EMAIL-SETUP.md](./docs/SUPABASE-AUTH-EMAIL-SETUP.md). They are source files only: live delivery requires a verified sending domain and custom SMTP configured in Supabase Dashboard.

## YouTube channel sync

YouTube Data API does not provide the downloaded source audio/master file. The current catalogue maps public channel videos to canonical published beat records with URL-safe slugs, thumbnail metadata, public YouTube previews and active Basic/Premium pricing. A YouTube-linked catalogue record is licensable, but it does not contain a downloadable MP3/WAV/stems master until the administrator uploads and attaches the authorised source files. Do not promise a master download until the real private source file is present.

1. Enable YouTube Data API v3 in Google Cloud.
2. Restrict the API key to YouTube Data API v3.
3. Deploy the Worker from youtube-sync-worker/ with Wrangler.
4. Configure Worker secrets YOUTUBE_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or supported SUPABASE_SECRET_KEY), and SYNC_SECRET.
5. Configure YOUTUBE_CHANNEL_HANDLE=prod.wemabeatz263.
6. Set the Pages YOUTUBE_SYNC_URL to the deployed Worker URL.
7. Set the same high-entropy value for Pages YOUTUBE_SYNC_SECRET and Worker SYNC_SECRET.
8. Verify the hourly schedule and test Admin Studio → YouTube imports → Sync channel now.

The canonical beat catalogue and the private draft-import queue are separate concepts: published channel imports appear in the store catalogue; manually pasted videos saved to the admin draft queue remain private until reviewed/published.

## Manual payment workflow

1. Buyer selects published beat(s), licence tier or eligible bulk pack.
2. Buyer reviews the licence terms, enters their verified legal name and electronic name signature, and accepts the terms.
3. Checkout reads the public manual_payment_methods object from public.site_settings. It renders only methods which are enabled and have the required receiver information.
4. Buyer pays outside the site and submits the transaction reference; an optional image/PDF can be uploaded to the private payment-proofs bucket.
5. The owner-scoped submit_manual_payment_proof_v2 RPC validates the buyer, order and proof path, records the selected customer payment_method separately from the internal manual_offline provider adapter, and changes the order to pending_payment_review.
6. An administrator independently verifies payment and confirms with confirm_order_payment_atomic(order_id), or rejects through reject_order_atomic(order_id, reason).
7. Approval produces the receipt/licence snapshots, audit record and Account Inbox message in the approval transaction.

The live project currently enables EcoCash only. PayPal requires a verified receiver email or payment URL. Western Union requires a verified receiver name and location. Do not enable either until those details are supplied and checked. Proof screenshots and browser redirects are not independent evidence of funds.

## Media and downloads

- beat-artwork is public-read with administrator write access.
- beat-previews is public-read with administrator write access.
- beat-masters and beat-stems are private.
- payment-proofs is private and owner/admin scoped.
- wema-documents is private and intended for generated customer documents.

The presence of a Storage bucket limit does not prove the Supabase project plan permits the same maximum object size. Confirm the project's global storage upload limit before enabling large WAV/stem uploads. Files larger than the normal upload threshold should use resumable TUS or a tested R2 multipart flow; do not commit large media to GitHub or bundle it into Pages assets.

A paid customer must have an eligible order line and the actual master/stem object must exist before a signed download can be issued.

## Database migrations

The canonical clean-install bootstrap is supabase/migrations/001_wemabeatz263_full_schema.sql. The live production project has an existing applied migration history, so deploy additive timestamped migrations in order rather than re-running the bootstrap over a populated database.

Recent additive changes include:

- V2 canonical YouTube catalogue and pricing.
- YouTube metadata/title refinements.
- Separate customer payment-method and manual proof RPC.
- Removal of the unused legacy hosted-payment status RPC.

Applied migration history is retained for auditability. Historical migration source files may mention removed legacy providers; the active frontend checkout, Pages routes, helper modules, environment placeholders and live legacy RPC have been removed.

## Automated verification

Run npm test and npm run build. GitHub Actions runs those checks for each commit. Database integration tests used temporary records within BEGIN/ROLLBACK transactions so no test orders or payments remain in production.

Still required before final sign-off:

- Real Google OAuth consent and callback browser test.
- Actual Android Chrome and iPhone Safari tests for the modal lock, Store, cart, checkout and player.
- End-to-end live buyer proof submission with a genuine EcoCash transaction and separate administrator confirmation.
- Verify receipt/licence downloads and signed master download only after actual master files are uploaded.
- Verify every route/link, API call, storage policy and admin CRUD operation across the repository.
- Confirm enabled payment receiver settings and delivery/email provider configuration.

## Contact and brand assets

The public site configuration in src/config.js holds WEMABEATZ brand and public contact information. Change public values there only when the owner supplies new official details. Secret values belong in Cloudflare/Supabase secret settings, never in Git.
