# Cloudflare D1 authentication cutover

## Infrastructure created

- D1 database: `wemabeatz263-production`
- Database ID: `2f351f49-c1ef-4b0d-aca9-240ecb3f93e8`
- Jurisdiction: EU
- Pages Functions binding: `DB`
- Binding is attached to the Production environment only. Preview is intentionally not pointed at production identity data.

## Schema foundation

`migrations/0001_wemabeatz_auth.sql` defines users, sessions, hashed email-verification and password-reset tokens, Google OAuth PKCE state, site settings, rate limits, audit logs and profile-change requests.

Passwords are intended to be derived with Web Crypto PBKDF2-SHA256 and a cryptographically random salt. Raw bearer/session, email-verification and password-reset tokens must never be persisted; only SHA-256 token hashes belong in D1.

## Cutover status

This schema is a foundation, not a completed authentication cutover. The existing live app still uses Supabase Auth and Supabase RLS-backed data APIs. Those routes must be migrated together with role checks, customer account reads, orders, payment proof, admin approval, licences, downloads and notification delivery before the Supabase Auth dependency is removed. Until then, existing accounts and checkout must keep using the current verified path.

The database is empty at creation. No customer records or roles were copied, and no D1 authentication endpoint is enabled by this schema migration alone.

## Required provider configuration for the later cutover

- Google OAuth Web Client ID and secret, registered with redirect URI `https://wemabeatz263.pages.dev/api/auth/callback`.
- Optional `RESEND_API_KEY` and verified sender domain for branded verification and password-reset email delivery.
- `ADMIN_EMAIL=wemabeatz263@gmail.com` as a server-only variable.

Do not add any of these secrets to Vite-prefixed variables, source files or Git history.
