# Cloudflare D1 authentication cutover

## Production architecture

The website's browser authentication is owned by Cloudflare Pages Functions and the production D1 database. The browser does not sign in through Supabase Auth and does not persist Supabase access tokens.

- Production site: `https://wemabeatz263.pages.dev`
- Pages project: `wemabeatz263`
- D1 database: `wemabeatz263-production`
- D1 database ID: `2f351f49-c1ef-4b0d-aca9-240ecb3f93e8`
- Pages Functions binding: `DB`
- Public site origin: `SITE_URL=https://wemabeatz263.pages.dev`
- Administrative bootstrap email: `ADMIN_EMAIL=wemabeatz263@gmail.com`

The D1 database is bound in Production. Preview is not connected to the production identity database.

## Browser authentication contract

- `POST /api/auth/register` validates full name, email, password length and terms acceptance; stores a PBKDF2-SHA256 password hash with a random 16-byte salt; creates a D1 session; and returns HTTP 201 with `ok`, the sanitized user and redirect path.
- `POST /api/auth/login` verifies credentials and account state, creates a D1 session and returns HTTP 200 with `ok`, the sanitized user and redirect path.
- `POST /api/auth/logout` removes the D1 session and clears its cookie.
- `GET /api/auth/me` is the strict identity endpoint: HTTP 200 with an authenticated user, or HTTP 401 with `authenticated:false` and `user:null`.
- `GET /api/auth/session` is the browser startup/session-state endpoint: HTTP 200 with `authenticated:true|false` and the sanitized user or `null`.
- `GET /api/auth/health` checks D1 connectivity and reports only booleans for Google and Resend variable presence. It never returns secret values.
- Password verification and reset use hashed, expiring, one-time tokens. D1 stores token hashes, not raw token values.
- Session cookies are `HttpOnly; Secure; SameSite=Lax` and session tokens are stored as SHA-256 hashes in D1.
- Google OAuth starts at `GET /api/auth/google`, uses state and PKCE S256, and returns through `GET /api/auth/callback`. The exact redirect URI is `https://wemabeatz263.pages.dev/api/auth/callback`.

## Account, administrator and commerce integration

The D1 session helper is the identity source for Pages API authorization. The account and administrator interfaces use the D1 endpoints for profile changes, favourites/likes, notifications, customer orders, administrator order review, collaboration enquiries, licence inventory, beat inventory and YouTube draft storage.

Checkout and private media delivery use the D1 commerce and storage APIs. Admin beat publishing creates a D1 draft, uploads artwork/previews and private masters through Cloudflare R2 multipart storage, then publishes only after the required media and active licence records are present. Private masters, stems and payment proofs are not public.

Legacy endpoints that required Supabase bearer tokens have been retired with HTTP 410 responses. The public Supabase data client remains for legacy public catalogue/analytics reads only; browser Auth persistence is disabled and the auth UI does not call Supabase Auth.

## D1 migrations

Migrations 0001–0006 are recorded as applied. The 0007 play-deduplication table and index were applied directly to production D1 and read back successfully; the idempotent migration file is committed so Wrangler migration history can be brought into sync. The later account-data additions are:

- `0005_d1_user_engagement.sql`: account favourites and likes.
- `0006_d1_admin_inventory_collaboration.sql`: administrator feature flags and collaboration requests.

The pre-existing production data was retained during the cutover. The last verified inventory was 2 D1 users, 170 published beats and 340 active licence rows. No customer orders were present at migration time.

## Remaining production service activations

The code paths are deployed, but these external services still require account-side setup before their dependent features can complete end to end:

1. **Cloudflare R2:** R2 is not yet enabled on this Cloudflare account (API returned error 10042). Activate R2 in the Cloudflare Dashboard, create bucket `wemabeatz263-media`, bind it as `MEDIA_BUCKET` in Pages Production, and add the required R2 credentials/CORS policy. Until this is done, media uploads and private downloads must fail safely rather than pretending files were saved.
2. **Resend email:** Production health last reported `resend_set:false` and `email_from_set:false`. Add `RESEND_API_KEY` and `EMAIL_FROM` using a sender address on a verified domain with the required DNS records. Until this is done, D1 registration can create a session and verification token, but verification and password-reset emails cannot be delivered.

Google Client ID and Client Secret are present in the Production runtime; the health endpoint confirms presence without exposing values. Confirm the Google Cloud OAuth client retains this exact authorized redirect URI:

```
https://wemabeatz263.pages.dev/api/auth/callback
```

Do not add provider secrets to Vite-prefixed variables, source files or Git history. Preview should not receive production identity secrets or the production D1 binding.
