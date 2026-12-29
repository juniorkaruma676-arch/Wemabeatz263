# WEMABEATZ263 — Google sign-in and sign-up

## The implementation already in this repository

WEMABEATZ uses **Google OAuth directly through Cloudflare Pages Functions and Cloudflare D1**. It does not use Firebase Authentication or Supabase Auth for the Google login flow.

- Google button on both Sign in and Create account tabs: `src/main.js`
- Start endpoint: `GET /api/auth/google`
- Google callback: `GET /api/auth/callback`
- D1 identity tables: `users`, `oauth_accounts`, `sessions`, `google_oauth_states`
- Production website: `https://wemabeatz263.pages.dev`

The server creates a WEMABEATZ account automatically on the first Google sign-in. The next Google sign-in logs into that same account. Google supplies the verified email address, so **Google sign-in/sign-up does not need Resend, EMAIL_FROM, SMTP, or a custom email sender**.

A new Google account must accept the WEMABEATZ Terms and Privacy checkbox on the Create account tab. Existing users can use the Sign in tab without that signup checkbox.

## One-time Google Cloud configuration

1. Open [Google Cloud Console — OAuth clients](https://console.cloud.google.com/auth/clients).
2. Select the Google Cloud project for WEMABEATZ.
3. Create a **Web application** OAuth client, or edit the existing WEMABEATZ Web application client.
4. Set the app name under Google Auth Platform → Branding to `WEMABEATZ263`.
5. Add this exact Authorized JavaScript origin:

   `https://wemabeatz263.pages.dev`

6. Add this exact Authorized redirect URI:

   `https://wemabeatz263.pages.dev/api/auth/callback`

   Do not use the Firebase `/__/auth/handler` URL, the old Supabase `/auth/v1/callback` URL, or the frontend `/auth/callback` route. This deployed Cloudflare code exchanges the Google authorization code at `/api/auth/callback`.

7. Save the OAuth client and copy its Client ID and Client Secret.

Google requires the redirect URI sent by the app to match one of the client's authorized redirect URIs exactly, including the scheme and path:
[Google's official web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server).

## Cloudflare Production secrets

Open Cloudflare → Workers & Pages → `wemabeatz263` → Settings → Variables and Secrets → **Production**.

Set these two values as encrypted **Secrets**:

| Name | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | Client ID from the WEMABEATZ Web application OAuth client |
| `GOOGLE_CLIENT_SECRET` | Client Secret from that same OAuth client |

Do not use `VITE_GOOGLE_CLIENT_SECRET`, do not put either value in source code, and do not paste a secret into chat.

Save the settings and trigger a new Production deployment.

## Email settings are separate and optional for Google

`RESEND_API_KEY` and `EMAIL_FROM` are used only by the email/password verification and password-reset mailer. They are not read by the Google OAuth start or callback handlers. Do not block Google login while configuring Resend or buying a domain.

## Verify without exposing credentials

Open:

`https://wemabeatz263.pages.dev/api/auth/health`

The JSON response reports boolean checks only:

- `d1`
- `google_client_id_set`
- `google_client_secret_set`
- `site_url`
- `resend_set`
- `email_from_set`

For Google login, the required checks are `d1: true`, `google_client_id_set: true`, `google_client_secret_set: true`, and `site_url: true`. Resend and EMAIL_FROM are not Google login requirements.

Then open `https://wemabeatz263.pages.dev/account`:

1. Select **Sign in** or **Create account**.
2. Select **Continue with Google**.
3. Choose a Google account.
4. A first-time Google account is created in D1 and sent to `/account`; an existing account is signed in. The configured administrator is sent to `/admin`.

If the Google chooser identifies a Firebase project such as `fx-dawgz-institution.firebaseapp.com`, check that the button is using the WEMABEATZ Cloudflare route and the WEMABEATZ OAuth client. A Firebase `__/auth/handler` callback belongs to Firebase Authentication and is not this app's callback.
