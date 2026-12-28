# WEMABEATZ263 Google and email authentication release checklist

This guide is specific to the connected production Supabase project:

- Supabase project: `ykryezwminmmwhjmexjy`
- Auth URL: `https://ykryezwminmmwhjmexjy.supabase.co`
- Production website: `https://wemabeatz263.pages.dev`
- App callback: `https://wemabeatz263.pages.dev/auth/callback`
- Google/Supabase provider callback: `https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback`

## Current production diagnosis

The Google sign-in button is present in both Sign in and Create account tabs. The app calls Supabase OAuth and has a callback handler that exchanges PKCE codes, restores token sessions, reads the PostgreSQL profile, and routes administrator profiles to `/admin`.

The supplied mobile screenshot shows the Auth service response:

```json
{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: missing OAuth secret"}
```

Supabase Auth is rejecting the Google provider before the browser can reach Google's consent screen. This is a provider credential configuration problem. It cannot be fixed by changing the Cloudflare Pages JavaScript or by adding the Google secret to a `VITE_*` variable.

The existing administrator account was checked in the connected production database:
- The user row exists for the exact email address supplied.
- Email is confirmed.
- A password credential exists.
- The profile role is `admin`.
- The profile is not suspended.
- The role mapping contains `admin` (not the conflicting `customer` mapping fixed earlier).

A database record cannot reveal whether a password entered in a browser is correct. Use the built-in Forgot password action if the existing password is rejected.

## 1. Create the Google OAuth Web client

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Select or create the Google Cloud project for WEMABEATZ.
3. Open Google Auth Platform / OAuth consent screen. Configure the app name as `WEMABEATZ263`, set a support email, and configure the audience as External if artists outside your Google Workspace need to sign in.
4. Add only the basic identity scopes: `openid`, `email`, and `profile`.
5. If the consent screen is still in Testing, add the Google accounts you will use under Test users. Users outside the test-user list will not be able to complete sign-in while the app remains in Testing.
6. Open Clients / Credentials and create an OAuth Client ID with application type **Web application**.
7. Add this **Authorized JavaScript origin**:

   `https://wemabeatz263.pages.dev`

8. Add this exact **Authorized redirect URI**:

   `https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback`

9. Create the client and copy both the Client ID and Client Secret. Keep the Client Secret private; do not put it in this repository, Cloudflare Pages, a browser variable or a chat message.

## 2. Enable Google in Supabase Auth

1. Open [Supabase Dashboard](https://supabase.com/dashboard/project/ykryezwminmmwhjmexjy).
2. Go to **Authentication → Sign In / Providers → Google** (the menu wording can vary slightly).
3. Enable Google.
4. Paste the Google **Client ID** into the Client ID field.
5. Paste the Google **Client Secret** into the Client Secret field.
6. Save the provider configuration.

The Google Client Secret belongs in this Supabase provider configuration. Do not add it to Cloudflare Pages and do not expose it as a Vite environment variable.

## 3. Set Supabase URL Configuration

Open **Authentication → URL Configuration** in the same project and set:

- **Site URL:** `https://wemabeatz263.pages.dev`
- **Redirect URL:** `https://wemabeatz263.pages.dev/auth/callback`

Add a local callback only if you actively test a local Vite server:

- `http://localhost:5173/auth/callback`

For a Cloudflare preview deployment, add its exact callback URL or a narrowly scoped preview wildcard only if you need OAuth on preview builds. Do not replace the production allowlist with an unrestricted wildcard.

The Google Cloud **Authorized redirect URI** remains the Supabase callback in section 1. It is not the Pages app callback.

## 4. Check Cloudflare Pages production variables

Open Cloudflare → Workers & Pages → `wemabeatz263` → Settings → Variables and Secrets. In the Production environment, confirm:

| Variable | Value / purpose |
|---|---|
| `VITE_SUPABASE_URL` | `https://ykryezwminmmwhjmexjy.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | The project's publishable/anon client key only |
| `VITE_SITE_URL` | `https://wemabeatz263.pages.dev` |
| `VITE_GOOGLE_OAUTH_ENABLED` | `true` |

These are public client/build settings except for the server-side variables below. Do not create a Cloudflare variable containing the Google OAuth Client Secret.

Server-only variables remain separate:
- `SUPABASE_SERVICE_ROLE_KEY` or the supported server secret, only for functions that genuinely need privileged database access.
- `YOUTUBE_API_KEY` and `SYNC_SECRET` for the YouTube background worker.

After changing any `VITE_*` production variable, trigger a new Pages deployment because Vite embeds those values during the build. The app currently already defaults to the verified Supabase URL and publishable client key, and the Google button is enabled in the production source.

## 5. Configure real email delivery

Email/password account creation, confirmation and recovery use Supabase Auth. The branded HTML files in `supabase/templates/` are source files; they are not automatically uploaded into Supabase Auth.

Use the existing detailed guide: [`docs/SUPABASE-AUTH-EMAIL-SETUP.md`](./SUPABASE-AUTH-EMAIL-SETUP.md).

Required production steps:
1. Choose a domain you own and verify it with an SMTP provider such as Resend.
2. Publish the provider's DKIM and SPF records and a DMARC policy.
3. Enable custom SMTP in Supabase Authentication settings.
4. Set the verified sender address and sender name `WEMABEATZ263`.
5. Use Resend SMTP host `smtp.resend.com`, port `465` (SSL) or `587` (STARTTLS), username `resend`, and the dedicated Resend API key as the SMTP password.
6. Paste the six branded Auth templates from `supabase/templates/` into their matching Supabase Auth Email Templates.
7. Send a test confirmation and password-reset email to an external mailbox.

The built-in Supabase SMTP service is restricted to pre-authorised project/team addresses and has a low rate limit. It is not suitable for public customer account verification. Adding a Resend API key to Cloudflare by itself does not configure Supabase Auth SMTP.

Never commit SMTP credentials or place them in any `VITE_*` variable.

## 6. Existing administrator account recovery

The supplied administrator email already exists in this production Auth project and its PostgreSQL profile resolves to role `admin`. Do not sign it up again and do not promote it from the browser.

If the sign-in form rejects the password:
1. Open the website's Sign in modal.
2. Enter the existing administrator email address.
3. Select **Forgot password?**
4. Complete the email reset using the verified WEMABEATZ sender.
5. Return to `/auth/callback`, choose a new password, and sign in.
6. After sign-in, open `/admin`. The application resolves the role from `public.profiles`; the account should open Admin Studio.

The password shared in the support conversation should be rotated to a new private password. Do not send the replacement password to support or place it in the repository.

## 7. Acceptance checks after provider setup

- Google button opens Google's consent screen instead of a Supabase JSON error.
- A new Google account returns to `/auth/callback`, provisions a profile with role `user`, then opens `/account`.
- The existing administrator's Google identity, if linked to the same verified email by Supabase, resolves the existing `admin` profile and opens `/admin`; do not create a second admin profile.
- Existing email/password administrator sign-in works with the reset password.
- A new external email can register, receive the branded confirmation email, confirm the address and return to `/account`.
- Forgot password delivers a reset email and the callback allows a new password to be saved.
- Terms and Privacy links open the correct sections, and the required checkbox blocks sign-up when unticked.
- Contact links open WhatsApp, phone dialler, email app, YouTube, BeatStars, TikTok, Instagram and PayPal destinations.

**Release gate:** the Google provider cannot pass its live sign-in test until the Google Client ID and Client Secret are saved in the Supabase Dashboard. The screenshot's `missing OAuth secret` response is direct evidence that this provider step is currently incomplete.
