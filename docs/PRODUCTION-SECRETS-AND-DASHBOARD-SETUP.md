# WEMABEATZ263 production service setup

This guide lists the account-side configuration that cannot be completed from the repository. Do not put credentials in source control or Vite-prefixed variables.

## 1. Cloudflare R2 activation

R2 is currently blocked: the connected Cloudflare account returns API error 10042 until R2 is enabled once in the Cloudflare Dashboard.
After enabling it, create the private bucket below, bind it to Pages, and add the CORS policy before using multipart uploads.

1. Open https://dash.cloudflare.com/ and select the WEMABEATZ account.
2. Open **R2 Object Storage** from the left navigation.
3. Select **Get started / Enable R2** and complete the one-time activation and billing confirmation.
4. Create a bucket named `wemabeatz263-media`. Keep public bucket access disabled.
5. Open the bucket's **Settings → CORS Policy** and add this policy. Keep private prefixes private; the Pages Function only serves the artwork/preview prefixes publicly.

```json
[
  {
    "AllowedOrigins": ["https://wemabeatz263.pages.dev"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

6. Create an R2 S3 API token with read/write access limited to this bucket.
7. Add the binding in the Pages production project after the bucket exists:

```toml
[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "wemabeatz263-media"
```

8. In **Workers & Pages → wemabeatz263 → Settings → Variables and Secrets → Production**, add:
   - `R2_ACCOUNT_ID` (text): Cloudflare account ID.
   - `R2_BUCKET_NAME` (text): `wemabeatz263-media`.
   - `R2_ACCESS_KEY_ID` (secret): the R2 S3 Access Key ID.
   - `R2_SECRET_ACCESS_KEY` (secret): the matching R2 S3 Secret Access Key.

The storage route returns `R2_NOT_ENABLED` to administrators until the binding exists. Buyers/guests receive a generic unavailable response. Do not make the bucket public.

## 2. Google OAuth 2.0

1. Open https://console.cloud.google.com/ and select or create the Google Cloud project used by WemaBeatz.
2. Open **Google Auth Platform → Branding** (or **APIs & Services → OAuth consent screen** if the legacy interface is shown). Set the app name to `WemaBeatz263`, the support email to `wemabeatz263@gmail.com`, and add the verified support email as the developer contact.
3. Open **Audience**. Use External for customer sign-in; keep the app in Testing until test users and configuration have been checked, then publish the consent screen when ready.
4. Open **Clients → Create client → Web application** (or **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**).
5. Add this exact **Authorized JavaScript origin**:

```text
https://wemabeatz263.pages.dev
```

6. Add this exact **Authorized redirect URI**:

```text
https://wemabeatz263.pages.dev/api/auth/callback
```

7. Create the client and copy its Client ID and Client Secret.
8. In Cloudflare Pages **Settings → Variables and Secrets → Production**, add these as **secrets**:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`

The callback code uses OpenID Connect `openid email profile`, authorization code, PKCE S256, a short-lived D1 state record and a secure state cookie. It only accepts a Google-verified email address.

## 3. Resend branded email

Resend cannot authenticate a sender on `gmail.com` just because the reply-to address is a Gmail account. You must own a domain and verify it with Resend. Use a dedicated sending subdomain such as `mail.<your-owned-domain>` to isolate transactional-email reputation.

1. Open https://resend.com/ and create/sign in to the WemaBeatz Resend account.
2. Open **Domains → Add Domain** and enter your owned sending subdomain (example: `mail.example.com`). Do not enter `gmail.com` or `pages.dev`.
3. If your domain uses Cloudflare DNS, the simplest option is **Sign in to Cloudflare** from the Resend domain setup to add the provider-generated records.
4. For manual setup, open the domain in Resend and copy the exact records it displays. In Cloudflare DNS add the provider-generated DKIM record(s), the return-path MX record and SPF TXT record exactly as given. Do not use example DKIM keys or example MX targets from an article; each domain/region has generated values.
5. Add a DMARC TXT record at `_dmarc` for the root sending domain. A safe initial monitoring policy is `v=DMARC1; p=none; rua=mailto:<address-you-monitor>`; replace the placeholder with an address you control. Keep any existing valid SPF record and merge authorisations rather than publishing multiple SPF TXT records at the same name.
6. Return to Resend and use **Verify DNS Records**. Confirm sending is enabled before using the address in production.
7. Open https://resend.com/api-keys, create a production API key with permission to send email, and copy it once.
8. In Cloudflare Pages **Settings → Variables and Secrets → Production**, add:
   - `RESEND_API_KEY` (secret): the API key.
   - `EMAIL_FROM` (text): e.g. `WemaBeatz263 <accounts@mail.example.com>`, replacing the example with your verified sender domain.
   - `EMAIL_REPLY_TO` (text, optional): `wemabeatz263@gmail.com`.
9. Save the settings and trigger a new production deployment (for example, merge the Phase 1 branch or use **Deployments → Retry deployment** on the latest production deployment). Pages Functions receive updated environment values on the next deployment.
10. After that deployment succeeds, open the site and submit a real signup using an inbox you control. Confirm the Resend dashboard records the message and verify it arrives. Do not test with made-up or non-existent recipient addresses.

The deployed email module uses inline dark-and-gold HTML, plain-text alternatives, the exact production website and the confirmed YouTube, Instagram, TikTok and BeatStars links. Email delivery is not live until the Resend key, a verified sender domain, `EMAIL_FROM` and a new production deployment are complete.

## 4. Values already configured in the production Pages project

Verify these under **Workers & Pages → wemabeatz263 → Settings → Variables and Secrets → Production**:

```text
SITE_URL=https://wemabeatz263.pages.dev
ADMIN_EMAIL=wemabeatz263@gmail.com
```

The `DB` binding is already attached to the production D1 database `wemabeatz263-production`.

## 5. Do not switch the current app to D1 authentication yet

D1 auth, token, session, OAuth, storage and commerce endpoints are deployed in parallel, and two existing Supabase users have been imported without deleting either source account. Their old password hashes are not portable to PBKDF2, so both D1 identities are flagged for a secure password reset. The existing customer-facing frontend still uses Supabase Auth and Supabase RLS-backed profile/order/admin/engagement calls. Keep that login path active until the frontend and every dependent private data route are migrated and production E2E tests pass; replacing only the login form would leave users authenticated to D1 but unable to load their account data.
