# WEMABEATZ — New music commerce platform

A clean rebuild for Prod. WemaBeatz. This is a multi-file application, not a single HTML mock-up.

## Stack

- Vite + vanilla JavaScript frontend (Cloudflare Pages)
- Cloudflare Pages Functions for authenticated server endpoints
- Supabase Auth, Postgres with Row Level Security, and Supabase Storage
- Separate Cloudflare Worker with an hourly Cron Trigger for YouTube uploads/statistics sync
- Paynow hosted checkout + signed callback and independently verified status polling
- jsPDF client-side ticket and per-beat licence document generation

## Important launch conditions

This repository is implementation code, not a live deployment. The project has not been connected to your Cloudflare/Supabase/Google/Paynow accounts, and no live customer payment has been tested. Configure the provider accounts, apply the SQL migration, add secrets, and run the test/deployment steps below before accepting orders.

Do not use a demo/sandbox Paynow integration for real customers. Do not paste private credentials into GitHub or `VITE_` variables.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- GitHub account
- Cloudflare account
- Supabase account
- Google Cloud project for YouTube Data API v3; Google OAuth is optional until you enable it in Supabase Auth
- Paynow Zimbabwe merchant account for automated hosted checkout (optional; manual EcoCash/PayPal/Western Union flows remain available)

## Local setup

1. Copy `.env.example` to `.env`.
2. Fill only the browser-safe `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`, and public YouTube values.
3. Run `npm install`.
4. Run `npm test`.
5. Run `npm run build`.
6. Run `npm run dev` for local UI work.

Server secrets are not read from the Vite build. Configure them in Cloudflare Pages > Settings > Variables and Secrets.

## Supabase setup

1. Create a new Supabase project. Choose a strong database password and keep it in a password manager.
2. Open SQL Editor and run `supabase/migrations/0001_wemabeatz.sql` in one execution. Run against a fresh project; do not run blindly over an existing production schema.
3. In Project Settings > API, copy the Project URL and publishable/anon key into local `.env` and Cloudflare Pages build variables. Copy the service-role/secret key only to Cloudflare server-side secrets and the YouTube Worker.
4. In Authentication > URL Configuration, set the Site URL to `https://YOUR-PROJECT.pages.dev` (or your custom domain) and add the production and local callback URLs.
5. In Authentication > Providers, enable Google only after the OAuth client is configured.
6. In Authentication > Email, enable email confirmation. Supabase's default email service is rate-limited; configure a custom SMTP provider before production use. Configure an OTP template that renders `{{ .Token }}` if you want numeric OTP codes rather than confirmation links.
7. Sign up with the intended administrator email through the website and verify it. Then grant the role in SQL Editor:

```sql
insert into public.user_roles(user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('Wematakudzwa@gmail.com')
on conflict do nothing;
```

8. Sign out and back in. Visit `/admin`. The website does not embed administrator passwords or grant admin access from browser storage.

Storage buckets (`beat-covers`, `beat-previews`, `beat-masters`, `payment-proofs`, `avatars`) and their basic policies are created by the migration. Current bucket caps in the schema are 50 MB per master file, 36 MB previews, 8 MB covers, and 12 MB payment proofs. Supabase Free's overall storage quota is lower than a full professional music catalogue; plan capacity before uploading large WAVs/stems.

## Google sign-in setup

1. Create/select a Google Cloud project.
2. Configure the OAuth consent screen and create an OAuth 2.0 Web client.
3. Copy the callback URL shown by Supabase Authentication > Providers > Google. Add it as an Authorized redirect URI in Google Cloud.
4. Add the site origin (for example `https://YOUR-PROJECT.pages.dev`) to Authorized JavaScript origins if requested by the Google OAuth setup.
5. Enable Google in Supabase Auth and enter the Google Client ID and Client Secret there. Never put the client secret in `.env`, `src/config.js`, or GitHub.
6. Test sign-up, first sign-in, returning sign-in, cancellation and the verified email/profile link behaviour.

## Cloudflare Pages deployment

1. Push this entire project to a new GitHub repository. Keep the folder structure intact; do not upload only `index.html`.
2. In Cloudflare Dashboard > Workers & Pages > Create > Pages > Connect to Git, select the repository.
3. Framework preset: Vite. Build command: `npm run build`. Build output directory: `dist`. Root directory: `/`.
4. Add build-time variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`, `VITE_YOUTUBE_CHANNEL_URL`, and `VITE_YOUTUBE_CHANNEL_HANDLE` for Production and Preview as appropriate.
5. Add server-side Pages Function secrets (not prefixed with `VITE_`):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SITE_URL`
   - `PAYNOW_INTEGRATION_ID` and `PAYNOW_INTEGRATION_KEY` (only after merchant access)
   - `YOUTUBE_SYNC_URL` and `YOUTUBE_SYNC_SECRET`
6. Deploy. Confirm `/`, `/store`, `/bulk`, `/account`, `/admin`, `/api/catalog`, and a beat route all load.
7. Configure the Pages Function secrets separately for Preview and Production. Never copy production secrets into a public build variable.

`wrangler.toml` is included for the Pages output directory and compatibility settings. Cloudflare Pages detects the root `functions/` folder for server routes.

## YouTube automatic import

YouTube Data API does not provide the downloaded source audio/master file. This implementation imports public channel videos, metadata, thumbnails, publication dates, view/like/comment counts, and uses hourly snapshots to calculate a basic trend score. Imported-only videos are **preview-only**. To sell a beat, publish a manual product with an uploaded private MP3 master and active licence; you can link its YouTube video ID so it appears once with YouTube stats.

1. In Google Cloud Console enable **YouTube Data API v3**.
2. Create an API key restricted to YouTube Data API v3. Do not expose this key in the browser; it belongs only in the Worker secret store.
3. From `youtube-sync-worker/`, run `npx wrangler deploy` after installing Wrangler (`npm install --save-dev wrangler` in that worker folder or use `npx wrangler`).
4. Set Worker secrets: `YOUTUBE_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SYNC_SECRET`.
5. Set Worker variable `YOUTUBE_CHANNEL_HANDLE=prod.wemabeatz263`. If handle resolution fails, set `YOUTUBE_CHANNEL_ID` to the channel's canonical UC… ID.
6. Copy the Worker URL into Pages secret `YOUTUBE_SYNC_URL`, and set the same random high-entropy value as `YOUTUBE_SYNC_SECRET` on Pages and `SYNC_SECRET` on Worker.
7. Wait for the hourly schedule or use Admin > YouTube imports > Sync now. Confirm imported videos appear in Discover and New Beats.

Trending is an indicative ranking from recent view growth plus likes/comments; it is not a YouTube-endorsed ranking. The first 24–26 hours establish a baseline.

## Paynow automated payment

1. Apply for a Paynow Zimbabwe merchant/integration account and production credentials through Paynow.
2. Configure the integration ID and key as Cloudflare Pages secrets `PAYNOW_INTEGRATION_ID` and `PAYNOW_INTEGRATION_KEY`.
3. Ensure the Paynow result URL is reachable at `https://YOUR-SITE/api/webhooks/paynow` and set `SITE_URL` to the canonical origin.
4. Start with the Paynow sandbox, verify the returned hash, callback and independent poll response, then request/activate production credentials with Paynow.
5. Never mark an order paid from the browser redirect. The current code verifies the callback and a second status poll before issuing the ticket.

Paynow may return `Awaiting Delivery`: the customer payment is verified, while Paynow may keep funds in suspense pending merchant delivery acknowledgement. The current digital-delivery policy treats the order as paid after that verified status so the customer can access files. Confirm Paynow's current merchant settlement/delivery procedure with support before going live; this code does not pretend that funds have settled to your bank.

## EcoCash, PayPal and Western Union

- **EcoCash direct push:** not automatically configured. A `tel:*151#` USSD link only opens the customer's EcoCash menu; browser code cannot prefill a PIN, initiate a trusted merchant push or debit a wallet. To automate, apply for EcoCash Online Payments merchant access and credentials, then add/verify the official merchant API flow server-side. Paynow may expose EcoCash as a checkout channel depending on your Paynow merchant's enabled methods.
- **PayPal:** the current PayPal.me link is a manual payment path with proof/review. It does not verify transactions automatically. Apply for a supported PayPal Checkout/merchant integration before automating and verify Zimbabwe account eligibility and settlement options.
- **Western Union:** manual instructions and proof/review are deliberate. Never auto-approve a screenshot.

## Beat upload and sales rules

1. Upload a cover, preview, and private MP3 master from Admin > Beats.
2. Basic is created only when the private MP3 exists. Premium is offered only when a private WAV exists too.
3. Confirm prices end in `.99`, title, genre, BPM, key and YouTube video ID if linked.
4. Publish. YouTube-only imports do not get a buy button until a manual product/licence/master is created.
5. Exclusive rights are inquiry-only in this first release. A separately negotiated agreement must record any rights transfer, royalties, previous leases and publishing splits.

## Tickets, agreements and royalties

When a server-verified payment makes an order `paid`, Postgres issues the unique `WBZ-YYYYMMDD-XXXXXXXXXXXX` ticket code once and stores an immutable snapshot of each licence's terms. The ticket and licence PDFs can be downloaded from the buyer account. The PDFs show typed buyer and producer signatory names and timestamps; they are not a qualified digital-signature service. Have a Zimbabwean legal professional review licensing/consumer terms before accepting orders. The standard Basic/Premium licences do not promise a percentage royalty split. Any custom publishing/master royalty split must be written in a separate beat-specific addendum signed by the parties.

## Free-tier reality

A small starter deployment can be hosted on Cloudflare Pages and Supabase Free, but this is not a guarantee of permanently free commercial operation. Supabase Free includes limited database/storage quotas and projects can be paused after inactivity; large WAV/stems quickly exceed free storage. YouTube/Paynow/payment provider fees, custom SMTP, a custom domain, backups, storage egress and higher traffic may cost money. Do not run a revenue-producing store on a free tier without an independent backup and a paid capacity plan when needed.

## Tests and release checklist

A GitHub Actions workflow at `.github/workflows/ci.yml` runs `npm test` and `npm run build` on pushes and pull requests. The source-level test suite currently contains 12 checks.

```bash
npm install
npm test
npm run build
```

Then verify in a real browser and real provider sandbox:

- New account, email verification, Google login, sign out and password reset
- Public catalogue, YouTube imports, manual beat upload, preview play and player pause/seek
- Basic MP3 and Premium WAV access, cross-account denial and expired signed URL
- Bulk package exact item count and server-side package pricing
- Paynow test payment, invalid hash, duplicate callback, pending/cancelled/paid status and independently verified return
- EcoCash/PayPal/Western Union manual proof and admin approval/rejection
- Ticket uniqueness, immutable licence PDFs and orders only unlock after paid
- Admin role denial for normal customer and private proof visibility
- Mobile Safari/Chrome and slow network states

## Scope of this release

Implemented in this project: main public pages, catalogue/search/filter, manual product upload, YouTube import worker, email/password Supabase Auth, optional Google Auth, customer profile/order/ticket/licence views, bulk packages, Paynow server flow, manual proof workflow, private master download links, collaboration enquiries, admin overview/orders/enquiries/licences/YouTube sync, member card and ticket/licence PDFs.

Not implemented or not yet production-verified: full drag-and-drop CMS and media library; replacing original files or permanently deleting existing beats (metadata/price editing, feature toggles, and safe unpublish/republish are implemented); complete user/customer admin management; admin MFA enforcement; real-time messaging; browser push; a separate royalty-split ledger/accounting system; automated EcoCash direct push; automated PayPal verification; automated delivery acknowledgements to Paynow; mobile end-to-end browser testing; production credentials/merchant certification. The code must not be described as production-ready until external services are configured and this checklist passes.

For the detailed from-zero GitHub, Supabase, Google OAuth, Cloudflare Pages, YouTube Worker and Paynow setup, follow [`DEPLOYMENT-START-HERE.md`](./DEPLOYMENT-START-HERE.md). The repository file map is in [`docs/FILE-BY-FILE.md`](./docs/FILE-BY-FILE.md).
