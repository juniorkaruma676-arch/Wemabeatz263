# WEMABEATZ D1 manual payment pipeline

D1 commerce routes use server-side D1 session cookies and role checks. Prices, terms and purchase availability are resolved from D1 records rather than values supplied by the browser.

- GET /api/commerce/payment-instructions returns EcoCash, PayPal and Western Union instructions.
- POST /api/commerce/orders validates published D1 beats, active licence rows, legal name, signature and accepted terms.
- POST /api/commerce/orders/:id/payment requires a supported payment method, reference/MTCN and a completed private R2 proof upload tied to the buyer's pending order.
- GET /api/commerce/orders returns the buyer's orders, items, Account Inbox and notifications.
- GET /api/commerce/admin/orders and PUT /api/commerce/admin/payment-instructions are admin-only.
- POST /api/commerce/admin/orders/:id/approve validates the pending order and proof, requires the MP3 master (and WAV for Premium), issues sequential receipt and licence numbers, writes the printable documents to Account Inbox, maps approved downloads, marks Exclusive beats sold, creates a purchase notification and records audit history in a nonce-guarded D1 batch.
- POST /api/commerce/admin/orders/:id/reject requires a reason and creates the buyer Inbox, notification and audit records.

The D1 approval path refuses to approve missing proof or missing required masters. The R2 account opt-in and bucket binding are still required for this D1 upload path. Existing Supabase checkout remains active while the entire frontend data layer is migrated.
