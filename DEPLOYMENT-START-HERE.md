# WEMABEATZ — Deploy the rebuild from zero

This is the deployment runbook for the new multi-file platform. Do **not** replace the project with only `index.html`: the API routes, database migration, private downloads, Paynow verification and YouTube Worker are separate files by design.

## Before you start

Create or access these accounts:

1. GitHub — source repository.
2. Cloudflare — Pages site and the scheduled YouTube Worker.
3. Supabase — Auth, PostgreSQL database and private/public object storage.
4. Google Cloud — Google OAuth and YouTube Data API v3.
5. Paynow Zimbabwe — merchant integration and sandbox/production credentials, when approved.

A small first deployment may fit free tiers, but payment fees, mail delivery, database/storage usage and commercial traffic can create charges. Do not treat a free tier as guaranteed permanent free hosting.

## Step 1 — Create a fresh GitHub repository

1. Download and extract `WEMABEATZ-NEW-PLATFORM.zip`.
2. Create a new empty repository, for example `wemabeatz-platform`.
3. Upload the **contents** of the extracted folder, preserving every folder (`src`, `functions`, `public`, `supabase`, `youtube-sync-worker`, `tests`, `docs`).
4. Do not upload `.env` files, `.dev.vars`, API keys, passwords or service-role credentials.
5. The repository root must contain `package.json`, `index.html`, `vite.config.js` and `wrangler.toml`.

## Step 2 — Supabase project (already connected)

The Supabase project `ykryezwminmmwhjmexjy` is already connected to this deployment. The initial WEMABEATZ263 schema migration `wemabeatz263_platform_schema` has been applied successfully. The existing generic tables that conflicted with the new schema were renamed with a `legacy_` prefix; they were empty when checked. Do **not** rerun the migration on this project.

1. Open the existing project in Supabase. Use a strong unique database password and store it in a password manager.
2. Open **SQL Editor**.
3. Open `supabase/migrations/0001_wemabeatz.sql` from this repository, copy its entire contents and run it once against the new empty project.
4. Confirm the tables, functions, RLS policies and five storage buckets were created. Do not rerun the full migration blindly on an existing production database; take a backup and use a reviewed migration plan for an existing project.
5. Open **Project Settings → API**. Keep the project URL, publishable/anon key and service-role key available for the correct configuration steps. The service-role key is server-only and must never be prefixed with `VITE_`.

### Supabase Auth settings

1. In **Authentication → URL Configuration**, set the Site URL to `https://wemabeatz263.pages.dev` (or the final custom domain).
2. Add the production callback/redirect URLs used by the app, including `https://wemabeatz263.pages.dev/**`.
3. Enable email sign-up and email confirmations.
4. Configure a real SMTP provider and branded sender. The built-in default email service is not intended as a dependable production mail service. Configure SPF, DKIM and DMARC for a domain you control where possible.
5. In **Authentication → Providers → Google**, enable Google only after the Google OAuth client has been created in Step 3.

### Create the initial administrator role

1. Register the admin email as a normal customer through the website after the first deployment, or create the user through Supabase Auth.
2. Find the new user's UUID in **Authentication → Users**.
3. In SQL Editor, run this query, replacing the email with the actual administrator email:

```sql
insert into public.user_roles(user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('YOUR_ADMIN_EMAIL')
on conflict do nothing;
```

4. Sign out and sign in again. Open `/admin`.
5. The role is checked by Supabase RLS and server-side functions; changing browser storage cannot grant admin access.

## Step 3 — Configure Google OAuth

1. Create/select a project in Google Cloud Console.
2. Configure the OAuth consent screen and create an OAuth 2.0 Web application client.
3. In Supabase **Authentication → Providers → Google**, copy the callback URL shown by Supabase.
4. Add that exact URL to Google's Authorized redirect URIs. Add your Cloudflare site origin to Authorized JavaScript origins if requested.
5. Paste the Google Client ID and Client Secret into Supabase's Google provider configuration, not into this repository.
6. Enable the provider and test new sign-in, returning sign-in, consent denial and callback.

## Step 4 — Cloudflare Pages (already connected and deployed)

A Pages project named `wemabeatz263` is already connected to GitHub repository `juniorkaruma676-arch/Wemabeatz263`, branch `main`. Its build command is `npm run build`, output folder is `dist`, and the first production build/deployment completed successfully. The canonical address is `https://wemabeatz263.pages.dev`.

The configured build values include the Supabase project URL, public browser key, production site URL, YouTube channel handle and Node.js 22. Use the following settings only if you need to recreate the Pages project:

1. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git**.
2. Select the WEMABEATZ263 GitHub repository.
3. Use:
   - Framework preset: `Vite`
   - Root directory: `/`
   - Build command: `npm install && npm run build` (or `npm run build` after Cloudflare dependency installation)
   - Build output directory: `dist`
4. Add the following **build-time public variables** for Production and Preview:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_SITE_URL`
   - `VITE_YOUTUBE_CHANNEL_URL`
   - `VITE_YOUTUBE_CHANNEL_HANDLE`
5. Add these **Pages Functions secrets/bindings** separately. Never put these values in `src/config.js`, a `VITE_` variable or GitHub:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SITE_URL`
   - `PAYNOW_INTEGRATION_ID` (only after merchant access)
   - `PAYNOW_INTEGRATION_KEY` (only after merchant access)
   - `YOUTUBE_SYNC_URL` (after Worker deployment)
   - `YOUTUBE_SYNC_SECRET` (same high-entropy secret set on Worker)
6. Deploy the site. Cloudflare Pages detects the root `functions/` directory and deploys the API routes with the site.
7. Check `/`, `/discover`, `/store`, `/bulk`, `/about`, `/placements`, `/services`, `/contact`, `/account`, `/admin`, `/api/catalog` and an individual beat URL.

## Step 5 — Configure automatic YouTube imports

1. In Google Cloud Console enable **YouTube Data API v3**.
2. Create an API key restricted to YouTube Data API v3. Do not add the key to Vite or browser code.
3. Open `youtube-sync-worker/` in a terminal and deploy the Worker using Wrangler:

```bash
npx wrangler deploy
```

4. In the Worker secret settings, add:
   - `YOUTUBE_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SYNC_SECRET`
5. Set the Worker variable `YOUTUBE_CHANNEL_HANDLE=prod.wemabeatz263`. If handle lookup fails, set `YOUTUBE_CHANNEL_ID` to the channel's canonical ID.
6. Copy the deployed Worker URL to Pages secret `YOUTUBE_SYNC_URL`.
7. Set the exact same random high-entropy value in Pages `YOUTUBE_SYNC_SECRET` and Worker `SYNC_SECRET`.
8. The included Worker schedule is hourly. Use Admin → YouTube imports → Sync now for a manual run.

**YouTube limitation:** the import creates a website entry with an embedded YouTube preview, thumbnail, publish date and public statistics. It does not download a WAV/MP3 master or grant resale rights. A YouTube-only entry is not purchasable. To sell it, the admin must upload the actual master audio, set a cover, add an active licence and publish it as a manual product linked to that YouTube video ID.

## Step 6 — Configure Paynow

1. Apply for a Paynow Zimbabwe merchant/integration account.
2. Start with sandbox credentials and test all result/callback flows.
3. Add `PAYNOW_INTEGRATION_ID` and `PAYNOW_INTEGRATION_KEY` as Cloudflare Pages secrets.
4. Set the result/webhook URL to `https://YOUR_DOMAIN/api/webhooks/paynow` in the merchant configuration where required.
5. Set `SITE_URL` to the canonical https origin.
6. Verify the returned hash and the independent server-side status poll before enabling production credentials.
7. Ask Paynow to confirm which payment methods are enabled on the merchant account and how `Awaiting Delivery`/merchant acknowledgement affects settlement.

The order is not marked paid because a customer returns to the site. The server checks the signed provider response and a second status lookup before issuing the ticket/licence. Confirm the settlement and delivery-acknowledgement procedure with Paynow before accepting real funds.

## Step 7 — EcoCash, PayPal and Western Union

- **EcoCash:** the included manual route can open the customer's EcoCash USSD menu. A website link cannot prefill the EcoCash PIN, initiate a trusted merchant push or debit a wallet. For automatic push, obtain official EcoCash Online Payments merchant access and integrate the approved API server-side; alternatively use EcoCash through Paynow if your merchant account has that channel enabled.
- **PayPal:** the current PayPal.me address is a manual payment path and proof/review. It is not an automatic verified Checkout integration. Obtain a merchant Checkout account and verify Zimbabwe eligibility/settlement before implementing the API.
- **Western Union:** manual reference and proof review is intentional; uploaded screenshots must never be treated as automatically verified.

## Step 8 — Upload beats and start selling

1. Sign in with the admin role.
2. Open Admin → Beats.
3. Upload cover artwork, audio preview and the actual MP3 master.
4. Upload the WAV master as well if offering Premium.
5. Add the title, featured artist, genre, BPM, key, description and optional YouTube video ID.
6. Set `.99` prices and publish.
7. Verify preview playback, checkout amount, successful test payment, ticket and downloadable licence before announcing the beat.
8. Keep original WAV/stems in private storage. Do not paste master URLs into social posts.

## Step 9 — Local checks and CI

Use Node.js 22 or newer:

```bash
npm install
npm test
npm run build
```

A GitHub Actions workflow in `.github/workflows/ci.yml` runs the tests and Vite build on pushes and pull requests. Merge only after the workflow is green.

## Step 10 — Production acceptance test

Before public launch, test on an actual Android phone and an iPhone Safari session, plus desktop Chrome/Firefox:

- Email confirmation, Google OAuth, sign-out, reset password, session expiry
- Public YouTube imports, manual catalogue, search, filter and sort
- Audio preview, YouTube embed, queue, pause, seek and mobile playback
- Basic MP3 and Premium WAV access, cross-account denial, expired signed link
- Bulk selection exact count and the server-calculated total
- Paynow sandbox success, pending, cancel, bad hash, duplicate callback and independent status check
- Manual proof submission, admin approval/rejection and audit record
- One-time ticket code, unchanged re-download, buyer-specific licence PDF
- Admin-only upload/edit/feature/unpublish/republish controls
- Collaboration form, notifications, all social/contact links and all deep-link refreshes

## Security before launch

- Change the admin password shared in the project conversation. It has been exposed and must not be reused.
- Use unique, strong passwords and enable MFA on Cloudflare, GitHub, Supabase, Google and payment-provider accounts.
- Set separate Preview and Production secrets.
- Restrict the YouTube API key to YouTube Data API v3.
- Keep the Supabase service-role key and Paynow integration key server-only.
- Take a database backup before applying later migrations or making schema changes.
- Have the licensing terms and consumer disclosures reviewed by a Zimbabwean legal professional.

## Current deployment and remaining production setup

The WEMABEATZ263 site is deployed on Cloudflare Pages and linked to GitHub. The Supabase project is connected, the database migration is applied, and the public client configuration is set in Cloudflare Pages. The initial production build completed successfully. This is a live deployed website, but it is **not yet a production-ready sales platform** until the server-only credentials and external providers below are configured.

Still required: `SUPABASE_SERVICE_ROLE_KEY` as a Cloudflare Pages secret; Supabase Auth Site URL/redirect allow-list and email delivery; Google OAuth client credentials; YouTube Data API key and Worker secrets; Paynow merchant integration ID/key. These credentials are not available from the connected integrations in this session and must be created/retrieved in their respective provider dashboards. Never commit them to GitHub or put them in `VITE_` variables. Direct EcoCash merchant push, automated PayPal verification, Paynow delivery acknowledgement, formal royalty accounting, realtime support chat, browser push, full visual CMS/media library, admin MFA enforcement and handwritten/qualified electronic signatures still require additional work or provider access. The typed buyer/seller names in PDF agreements are not a qualified electronic signature.
