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

## 2. Runtime identity and legacy Supabase data

The current website authentication, user profiles, sessions, account permissions, admin operations and commerce APIs run through **Cloudflare Pages Functions + Cloudflare D1**.

- Production Pages project: `wemabeatz263`
- D1 database: `wemabeatz263-production`
- D1 binding name: `DB`
- Current architecture and migration record: `docs/D1-AUTH-CUTOVER.md`

Supabase is retained only for legacy public catalogue/analytics reads where still used by the frontend. Do not configure Supabase Auth Google provider or Supabase SMTP as part of the current login flow. Do not delete the existing Supabase project, tables or RLS policies; they still contain legacy/public data and may be needed by existing reads.

## 3. Google Cloud OAuth

The current Google integration is a Cloudflare-native authorization-code + PKCE flow. It does not use Firebase Authentication or Supabase Auth.

In Google Cloud Console → Google Auth Platform → Clients:

- OAuth client type: **Web application**
- App branding: **WEMABEATZ263**
- Authorized JavaScript origin: `https://wemabeatz263.pages.dev`
- Authorized redirect URI: `https://wemabeatz263.pages.dev/api/auth/callback`

The redirect URI must match exactly. Do not use `https://fx-dawgz-institution.firebaseapp.com/__/auth/handler`, the retired Supabase callback, or the old frontend `/auth/callback` route.

In Cloudflare Pages Production, store the matching client's values as encrypted Secrets named `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Never expose the client secret in browser variables, GitHub or chat.

The browser calls `GET /api/auth/google`; the Pages Function verifies state and PKCE at `GET /api/auth/callback`, fetches the Google profile and creates or signs in the matching D1 account. First-time Google signup requires acceptance of the WEMABEATZ Terms and Privacy checkbox. No Resend or custom sender email is required for Google sign-in/sign-up.

Open `https://wemabeatz263.pages.dev/api/auth/health` to check the D1 and Google-secret presence flags without exposing credential values.

## 4. Cloudflare Pages settings

Production Pages Function bindings and values:

- D1 database binding: `DB`
- `SITE_URL=https://wemabeatz263.pages.dev`
- `ADMIN_EMAIL=wemabeatz263@gmail.com`
- `SUPABASE_URL` and `SUPABASE_ANON_KEY` only for any remaining legacy public Supabase reads.

Server-only encrypted Secrets:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `RESEND_API_KEY` only if enabling email/password verification and password-reset delivery.
- `SUPABASE_SECRET_KEY` only for any remaining server code that requires it.
- `YOUTUBE_API_KEY` and `SYNC_SECRET` for server-side YouTube sync/metadata operations.

Google Client ID/Secret must be stored as secrets and must never be exposed with a `VITE_` prefix. Resend is separate from Google authentication; Google signup and sign-in do not need `RESEND_API_KEY` or `EMAIL_FROM`.

Set each environment deliberately. Production identity secrets and the production D1 binding must not be copied into Preview.

## 5. Google Auth callback and app routes

- Google start: `GET /api/auth/google`
- Google callback: `GET /api/auth/callback`
- Auth health: `GET /api/auth/health`
- Account page: `/account`
- Admin page: `/admin`

The Google code uses a secure state cookie, a short-lived D1 state record and PKCE S256. Keep `public/_routes.json` routing `/api` and `/api/*` to Pages Functions. Keep the native Pages SPA fallback; do not add a catch-all rewrite to `/index.html`.

Verify direct refresh and deep links for `/`, `/discover`, `/store`, `/bulk`, `/beat/<slug>`, `/account` and `/admin`.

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

The application resolves administrative access from the role stored in the D1 `users` table. The configured `ADMIN_EMAIL` is used by the Google callback to establish the configured owner account's `super_admin` role. Do not grant admin privileges from a browser parameter or a client-side form.

Verify the owner signs in with the intended Google identity, reaches `/admin`, and an ordinary customer is denied access to protected Admin APIs. Enable MFA for GitHub, Cloudflare and Google accounts. Rotate any credential that has previously been exposed and use a unique password.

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


## 11. Optional email verification and password recovery

Google sign-in and sign-up are independent of Resend and do not require a custom email sender, verified sending domain or SMTP configuration.

The separate email/password signup and password-reset functions use the Resend mailer. They require both `RESEND_API_KEY` and a valid `EMAIL_FROM` value from a sender domain that Resend has verified. Until then, leave those email-dependent flows unavailable; do not block Google sign-in because Resend is not configured.

Do not claim email verification or password-reset delivery works until a real message has been received and followed in an external inbox.



Use the complete template and SMTP activation guide in docs/SUPABASE-AUTH-EMAIL-SETUP.md.

- The template files are ready in supabase/templates/.
- Verify a domain you own with your email provider and publish SPF, DKIM and DMARC records.
- Set Supabase Auth custom SMTP in the Supabase Dashboard; do not set the SMTP password in Cloudflare Pages or GitHub.
- Set the sender name to WEMABEATZ263 and use a sender address on that verified domain.
- Paste the six files into their matching Supabase Auth Email Templates: confirmation, recovery, magic link, email change, invite and reauthentication.
- Keep the production Site URL and auth callback allowlist exactly aligned to the deployed host.
- Test delivery with external inboxes and check both Supabase Auth logs and the provider's bounce/defer logs.

The templates are not live until these Dashboard steps have been completed. Do not advertise custom WEMABEATZ email verification as active until an external mailbox receives and successfully follows a real confirmation email.
