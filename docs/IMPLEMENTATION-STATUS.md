# WEMABEATZ release status

## Implemented in source

- Clean Vite frontend with responsive WEMABEATZ brand styling and supplied brand assets.
- Public catalogue endpoint and combined manual/YouTube discovery feed.
- Home, Discover, Store, Bulk, About, Placements, Services, Contact, Collaboration, Terms, Royalties, Account, Tickets, Admin, product and payment-return views.
- Supabase email/password registration/login, OTP email verification, Google OAuth handoff when provider is enabled, reset email and update password flow.
- Customer profile, favourite/like interactions, order history, tickets and licence PDFs.
- Server-side order creation using database prices and immutable agreement snapshots.
- Unique once-issued purchase ticket code on paid-order transition.
- Basic/Premium file gating and private master signed URLs.
- Manual EcoCash, PayPal and Western Union proof review.
- Paynow hosted checkout, signed initiation/callback verification, independent polling and idempotent database status handling.
- Hourly YouTube uploads playlist sync with public video metadata and view snapshots.
- Admin manual beat publishing, metadata/price editing, feature toggles, safe unpublish/republish, order/proof review, collaboration enquiry status, licences view, and manual YouTube sync.

## Awaiting user/provider configuration

- Supabase project and migration deployment.
- Google Cloud OAuth credentials and Supabase provider setup.
- Custom SMTP and sender-domain authentication.
- YouTube Data API key and Worker secrets/deployment.
- Paynow merchant credentials and sandbox/production tests.
- Administrator role assignment after account registration.
- Production domain and secret bindings.

## Explicitly incomplete

- Direct EcoCash Online Payments push integration/certification.
- Automated PayPal Checkout and verified webhook.
- Automated Paynow delivery acknowledgement/settlement action (provider procedure needs merchant confirmation).
- Full visual CMS editing and full media library management; metadata/price editing and safe visibility/featured controls for existing manual beats are implemented, while file replacement and permanent deletion are not.
- Full admin user-management, audit log UI and enforced admin MFA.
- Real-time support messaging and browser push notifications.
- Stems delivery, royalty accounting/collection and custom publishing split ledger.
- Signed handwritten signature capture or qualified electronic-signature certification. Current documents use typed signatory names.
- Live production E2E tests and Android/iPhone device testing.

## Test status

- `npm test`: 12 passing automated tests in the current source tree.
- `node --check`: all JavaScript modules pass syntax validation.
- `npm run build`: not verified in this build environment because dependencies could not be installed from the npm registry (`vite` was not present locally). GitHub Actions is configured to install dependencies, run tests and run the production build.

## Release assessment

**Not yet production-ready.** Automated source tests can run locally, but this repository is not deployed or connected to real provider accounts. Payments must not be accepted until credentials, webhooks, database policies, storage and live sandbox tests are completed.
