# WEMABEATZ R2 media storage

The R2 upload API is committed and deployed, but the production account currently returns Cloudflare error 10042: R2 has not yet been enabled from the Dashboard. The route is feature-gated and returns `R2_NOT_ENABLED` to administrators while buyers and guests receive a generic storage-unavailable message.

## Bucket and prefixes

Create one private bucket named `wemabeatz263-media`. The API owns these object prefixes:

- Private: `beat-masters/`, `beat-stems/`, `payment-proofs/`, `wema-documents/`
- Public: `beat-artwork/`, `beat-previews/`

## Multipart upload protocol

1. An authenticated user starts `POST /api/storage/multipart/start`. Only an owner can attach a payment proof to their own pending order; administrators manage production masters, stems, previews and artwork.
2. The server creates a Cloudflare R2 multipart upload and records the object key and ownership in D1.
3. The browser requests a 15-minute presigned URL for each 8 MiB part using `POST /api/storage/multipart/sign-part`.
4. The browser uploads each part directly to the R2 S3 endpoint and reports the ETag using `POST /api/storage/multipart/record-part`.
5. `POST /api/storage/multipart/complete` validates the recorded part count/order and completes the R2 multipart object. `POST /api/storage/multipart/abort` cancels an upload.
6. Approved order item downloads are issued by `POST /api/storage/sign-download` as 120-second presigned GET URLs. The server checks the approved order owner or administrator role before signing.

The direct-browser multipart route requires an R2 S3 API token and an R2 bucket CORS policy that permits PUT from `https://wemabeatz263.pages.dev` and exposes the `ETag` response header. Do not enable public bucket access for private masters, stems, payment proofs or documents.

## Temporary fallback

Until R2 is enabled and bound as `MEDIA_BUCKET`, the existing Supabase TUS upload path remains available to the current Admin Studio. It is not removed or silently replaced; this prevents uploads from breaking while R2 is not provisioned.

## Wrangler binding to add after bucket creation

```toml
[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "wemabeatz263-media"
```

Do not deploy that binding until the R2 bucket exists. The API signing variables are `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`.
