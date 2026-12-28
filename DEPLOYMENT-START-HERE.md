# WEMABEATZ263 — Production deployment and operations guide

This runbook describes the existing multi-file WEMABEATZ263 application. Do not replace the repository with a single HTML file: the frontend, Cloudflare Pages Functions, Supabase migrations, Storage policies and YouTube Worker are separate parts of the application.

## Connected services

- GitHub repository: juniorkaruma676-arch/Wemabeatz263, branch main
- Cloudflare Pages project: wemabeatz263
- Production website: https://wemabeatz263.pages.dev
- Supabase project: ykryezwminmmwhjmexjy
- YouTube channel: https://www.youtube.com/@Prod.Wemabeatz263
- YouTube sync Worker: wemabeatz-youtube-sync

## 1. GitHub and build

1. Keep the complete repository structure.
2. Cloudflare Pages build preset is Vite.
3. Build command: npm run build.
4. Output directory: dist.
5. Run npm test and npm run build before merging/deploying.
6. Confirm the corresponding GitHub Actions run passes before considering a commit ready for production.

## 2. Supabase

Project URL: https://ykryezwminmmwhjmexjy.supabase.co

1. Open Supabase Dashboard and verify the project is healthy.
2. Keep the already-applied migration history. Do not run the canonical bootstrap over a populated production database.
3. Apply only new timestamped additive migrations in version order and verify each migration is recorded.
4. The clean-install bootstrap is supabase/migrations/001_wemabeatz263_full_schema.sql.
5. Preserve RLS and Storage policies. Do not make payment proofs, master audio, stems, receipts or generated documents public.
6. Confirm Storage plan/global upload cap before enabling any promised large-media upload limit.
7. Configure Auth → URL Configuration:
   - Site URL: https://wemabeatz263.pages.dev
   - Redirect URL: https://wemabeatz263.pages.dev/auth/callback
   - Add only the preview/local redirect URLs that are actually required.
8. Configure Auth → Providers → Google with the real OAuth Client ID and Client Secret from Google Cloud Console. Never paste the client secret into this repository or public browser config.
9. Keep email verification enabled and configure a verified sender domain/SMTP provider for reliable production email.

## 3. Google Cloud OAuth

In Google Cloud Console → APIs & Services → Credentials:

- Create or use an OAuth 2.0 Web Client.
- Authorized JavaScript origin: https://wemabeatz263.pages.dev
- Authorized redirect URI: https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback

The Google redirect URI is Supabase's provider callback. Supabase then redirects the user to the application's /auth/callback route. These are two different URLs. Do not substitute the application callback for the Supabase provider callback.

After saving the client in Supabase, test:
- new customer registration and email confirmation
- Google sign-in for an ordinary account
- Google sign-in for the configured administrator
- sign-out, recovery email and password update
- expired/denied OAuth flow and a safe redirect back to the application

## 4. Cloudflare Pages settings

Build-time public variables, separately configured for Production and Preview:

- VITE_SUPABASE_URL
- VITE_SUPABASE_ANON_KEY
- VITE_SITE_URL
- VITE_YOUTUBE_CHANNEL_URL
- VITE_YOUTUBE_CHANNEL_HANDLE
- VITE_GOOGLE_OAUTH_ENABLED=true or false

Server-only Pages Function variables/secrets:

- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY where supported by the server code
- SITE_URL
- YOUTUBE_SYNC_URL
- YOUTUBE_SYNC_SECRET
- YOUTUBE_API_KEY only for server-side YouTube metadata lookups
- RESEND_API_KEY only after outbound mail is configured

Rules:

- Never put a service-role/secret key in a VITE_ variable.
- Never commit credential values to GitHub.
- Use distinct Preview and Production secrets.
- Do not expose raw secret values in logs or diagnostic output.

## 5. Google Auth callback and app routes

The Pages SPA fallback in public/_redirects must remain:

    /* /index.html 200

Verify direct refresh and deep links for /, /discover, /store, /bulk, /beat/<slug>, /account, /admin and /auth/callback. Admin pages and RPCs must continue to rely on PostgreSQL role checks; hiding a link in the browser is not an authorization control.

## 6. YouTube Worker

The Worker reads public uploads and public metadata/statistics. It does not download source audio or establish resale rights.

1. Enable YouTube Data API v3.
2. Restrict the API key to YouTube Data API v3.
3. Deploy from youtube-sync-worker/ using Wrangler.
4. Configure Worker secret bindings:
   - YOUTUBE_API_KEY
   - SUPABASE_URL
   - SUPABASE_SERVICE_ROLE_KEY or supported SUPABASE_SECRET_KEY
   - SYNC_SECRET
5. Configure YOUTUBE_CHANNEL_HANDLE=prod.wemabeatz263.
6. Set Pages YOUTUBE_SYNC_URL to the deployed Worker URL.
7. Set Pages YOUTUBE_SYNC_SECRET equal to Worker SYNC_SECRET.
8. Verify the hourly cron trigger and test one manual Admin Studio sync.
9. Check public import count and latest import timestamp in public.youtube_imports.
10. The Worker still needs to consult public.suppressed_youtube_ids before future channel sync can guarantee deleted entries are not re-created.

## 7. Manual checkout and payment approval

The application uses manual proof-of-payment approval. The customer-facing methods are distinct from the internal manual_offline database adapter.

Live settings are stored in public.site_settings under manual_payment_methods. Checkout renders only a method whose enabled flag is true and whose required receiver data is present.

Current production configuration:
- EcoCash is enabled.
- PayPal is disabled until a verified receiver email or payment URL is supplied.
- Western Union is disabled until a verified receiver name and location are supplied.

Workflow:

1. Buyer selects beat(s), licence tier or bulk package.
2. Buyer reviews the applicable terms, enters legal name and typed signature, and accepts.
3. Order is created server-side using database beat/licence/package pricing.
4. Buyer pays outside the website and enters the transaction reference. A proof image/PDF may optionally be uploaded to the private payment-proofs bucket.
5. submit_manual_payment_proof_v2 checks the buyer/order, selected method, reference and proof-object ownership. It records payment_method separately from provider=manual_offline and moves the order to pending_payment_review.
6. Administrator independently checks the real merchant account/transaction and calls confirm_order_payment_atomic or reject_order_atomic with a reason.
7. Successful approval creates immutable receipt/licence snapshots, writes audit and inbox records and updates the order within the database transaction.

An EcoCash USSD link only opens the customer's handset menu. It does not prefill a PIN or initiate a trusted merchant push. Never auto-approve from a screenshot, browser redirect or customer-provided claim alone.

## 8. Storage and large media

Private buckets include beat-masters, beat-stems, payment-proofs and wema-documents. Public artwork/previews are separate.

- Do not commit large audio/WAV/stem/ZIP assets to GitHub.
- Do not bundle large media into Pages static assets.
- Use Supabase Storage resumable TUS for uploads above the normal direct-upload threshold or a verified R2 multipart/presigned architecture.
- Display upload progress, speed, retry/cancel and selected-file details in Admin Studio.
- Verify the plan-level storage limit; a bucket file_size_limit alone does not guarantee the whole project plan permits that object size.

A customer download can be signed only after order/ownership/licence checks and only if the underlying private media object exists.

## 9. Admin account and security

1. Register the owner/admin account through the normal Supabase Auth process.
2. Confirm the correct auth user ID in Supabase Dashboard.
3. Promote that exact user to super_admin using a reviewed SQL operation; do not guess by email display or expose personal details publicly.
4. Verify public.profiles.role and the active suspension state.
5. Test an ordinary customer's denial of the Admin route and protected RPCs.
6. Enable MFA for GitHub, Cloudflare, Supabase and Google accounts.
7. Rotate any credential that has previously been exposed and use a unique password.

## 10. Release checks

Before sign-off, verify:

- GitHub Actions tests and production build pass for the deployed commit.
- Latest Pages Production deployment is successful and matches that commit.
- Supabase health checks, Auth, storage, RLS, Realtime and migration history are healthy.
- Google OAuth works in a real browser for ordinary and admin roles.
- The public Store displays canonical products with correct prices and licence links.
- Bulk package server totals match database values.
- Real proof submission and administrator confirmation/rejection work end-to-end.
- Receipt, licence and private download links are delivered to the buyer account.
- Player source exclusion, clock, seek, volume and stop controls work on Android Chrome and iPhone Safari.
- 360px, tablet, desktop and large-screen layouts have no clipping or horizontal overflow.

Do not call the release production-verified until the external provider and real-device steps above have been performed.


## 11. Branded email verification and password recovery

Use the complete template and SMTP activation guide in docs/SUPABASE-AUTH-EMAIL-SETUP.md.

- The template files are ready in supabase/templates/.
- Verify a domain you own with your email provider and publish SPF, DKIM and DMARC records.
- Set Supabase Auth custom SMTP in the Supabase Dashboard; do not set the SMTP password in Cloudflare Pages or GitHub.
- Set the sender name to WEMABEATZ263 and use a sender address on that verified domain.
- Paste the six files into their matching Supabase Auth Email Templates: confirmation, recovery, magic link, email change, invite and reauthentication.
- Keep the production Site URL and auth callback allowlist exactly aligned to the deployed host.
- Test delivery with external inboxes and check both Supabase Auth logs and the provider's bounce/defer logs.

The templates are not live until these Dashboard steps have been completed. Do not advertise custom WEMABEATZ email verification as active until an external mailbox receives and successfully follows a real confirmation email.
