# WEMABEATZ263 branded Supabase Auth emails

This directory contains ready-to-paste WEMABEATZ-branded HTML templates for Supabase Auth. The templates are committed as source files; they are **not live until they are pasted into Supabase Auth → Email Templates** and a verified custom SMTP sender is configured.

## Included templates

| File | Supabase template | Subject |
|---|---|---|
| supabase/templates/confirmation.html | Confirm sign up | Confirm your WEMABEATZ account |
| supabase/templates/recovery.html | Reset password | Reset your WEMABEATZ password |
| supabase/templates/magic-link.html | Magic link | Your secure WEMABEATZ sign-in link |
| supabase/templates/email-change.html | Change email address | Confirm your new WEMABEATZ email address |
| supabase/templates/invite.html | Invite user | You’ve been invited to WEMABEATZ |
| supabase/templates/reauthentication.html | Reauthentication | Your WEMABEATZ verification code |

The HTML uses only Supabase-supported variables:
- {{ .ConfirmationURL }} for the exact secure one-time Auth action.
- {{ .Email }} for the account email in templates that support it.
- {{ .NewEmail }} only in the Change Email Address template.
- {{ .Token }} only in the Reauthentication/OTP template.

Do not replace these with manually constructed token URLs. The confirmation link carries the correct token hash, type and allowed redirect for the current Auth action.

## 1. Verify a sending domain

Use a domain that WEMABEATZ owns and can edit DNS for. Do not attempt to send production Auth mail from the Cloudflare Pages hostname or impersonate an unrelated provider mailbox.

Recommended pattern:
- Authentication sending domain: auth.your-owned-domain
- Sender name: WEMABEATZ263
- Sender address: no-reply@auth.your-owned-domain
- Reply/support destination: the official WEMABEATZ contact page

In Resend:
1. Add the owned sending domain.
2. Publish the exact DNS records Resend supplies for domain verification, DKIM and SPF.
3. Add the DMARC record recommended for that domain.
4. Wait until the provider reports the sending domain verified.
5. Create a dedicated API key for SMTP use. Do not paste it into GitHub or this repository.

The Resend SMTP values shown in its current documentation are:
- Host: smtp.resend.com
- Port: 465 (SSL) or 587 (STARTTLS)
- Username: resend
- Password: the dedicated Resend API key

Never commit the key. Store it only in Supabase Auth SMTP settings.

## 2. Configure Supabase Auth SMTP

In Supabase Dashboard:
1. Open the WEMABEATZ263 project.
2. Go to Authentication → Settings / SMTP Settings (the exact label may change).
3. Enable custom SMTP.
4. Enter the verified From email address on the domain you own.
5. Enter sender name WEMABEATZ263.
6. Set host smtp.resend.com, port 465, username resend, and paste the dedicated SMTP API key as the password.
7. Save and send a test email to an external inbox that is not on the Supabase team.
8. Check delivery, spam folder, Resend logs and Supabase Auth logs before enabling customer email verification for production.

Supabase's default built-in SMTP is for testing, not customer delivery. Current Supabase documentation says it is restricted to pre-authorized team addresses and currently limited to 2 emails per hour. Dashboard-configured custom SMTP increases the documented email rate limit to 30 messages per hour; confirm the current project Auth rate-limit settings after saving SMTP. If you configure custom SMTP via Management API rather than the Dashboard, explicitly check/update rate_limit_email_sent as the documented behavior may retain the default limit.

A custom sender is required to reliably deliver signup confirmations to real WEMABEATZ customers. Adding RESEND_API_KEY to Cloudflare Pages alone does **not** configure Supabase Auth's SMTP sender.

## 3. Set the application callback allowlist

Supabase Dashboard → Authentication → URL Configuration:
- Site URL: https://wemabeatz263.pages.dev
- Redirect URL: https://wemabeatz263.pages.dev/auth/callback

Keep the Google OAuth provider's Authorized Redirect URI as the Supabase Auth callback, not the application callback:
- https://ykryezwminmmwhjmexjy.supabase.co/auth/v1/callback

The exact allowlist must include every preview/local callback that is actually used. Do not use a broad wildcard for production unless there is a justified requirement.

## 4. Paste and enable the templates

Open Authentication → Email Templates. For each template, copy the complete HTML file listed in the table above into the matching Supabase template content field and copy the subject line exactly.

Recommended order:
1. Confirm sign up
2. Reset password
3. Magic link
4. Change email address
5. Invite user
6. Reauthentication

Keep email confirmation enabled. If confirmation is disabled, Supabase confirms users on signup and does not send the confirmation message; a custom confirmation template will therefore not be used.

If the project is on the Free plan and was created on or after June 3, 2026, Supabase's current documentation says custom template editing through the Dashboard/Management API may require custom SMTP, a Send Email Hook or a plan upgrade. Configure custom SMTP first, then paste the templates.

## 5. End-to-end verification

Use external test mailboxes, not only team members:
1. Register an ordinary user with a new email.
2. Confirm the email arrives from the verified WEMABEATZ sender and the subject is correct.
3. Open the confirmation button and verify return to https://wemabeatz263.pages.dev/auth/callback.
4. Confirm the profile is provisioned with role user and the UI resolves to /account.
5. Reset the password and confirm the recovery link returns to the app without losing the flow.
6. Test expired, already-used and malformed confirmation links; the app must show a useful error without creating a second profile.
7. Test a Google OAuth account separately. Google sign-in is not a substitute for verifying email/password confirmation delivery.
8. Check Supabase Auth logs, provider delivery logs, bounce/deferred events and spam placement.
9. Test resend behavior and verify the project rate limit is suitable for launch.

## 6. Operational notes

- Do not put SMTP credentials in VITE_ variables, HTML, client JavaScript, SQL migrations or GitHub.
- Keep Auth mail separate from marketing/newsletter mail so a marketing complaint does not damage account-verification delivery.
- Use a dedicated authentication sender/domain and monitor bounces, spam complaints and deferrals.
- If delivery fails, inspect Supabase Auth logs and SMTP provider logs together. Do not silently suppress the delivery error or tell customers that an account is verified when confirmation is still pending.
