import { json, errorJson, readJson } from '../../_shared/http.js';
import { requireD1User } from '../../_shared/d1-auth.js';

const CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const PRIVATE_PREFIXES = new Set(['beat-masters', 'beat-stems', 'payment-proofs', 'wema-documents']);
const PUBLIC_PREFIXES = new Set(['beat-artwork', 'beat-previews']);
const MEDIA_PURPOSES = new Set([...PRIVATE_PREFIXES, ...PUBLIC_PREFIXES]);
const PRIVATE_TTL = 120;

function config(env) {
  return {
    accountId: String(env.R2_ACCOUNT_ID || ''),
    bucketName: String(env.R2_BUCKET_NAME || 'wemabeatz263-media'),
    accessKey: String(env.R2_ACCESS_KEY_ID || ''),
    secretKey: String(env.R2_SECRET_ACCESS_KEY || '')
  };
}

function diagnostic(user) {
  if (['admin', 'super_admin'].includes(user?.role)) {
    return json({
      error: 'Cloudflare R2 is not enabled or the MEDIA_BUCKET binding is missing.',
      code: 'R2_NOT_ENABLED',
      bucket_name: 'wemabeatz263-media',
      required_binding: 'MEDIA_BUCKET'
    }, 503);
  }
  return errorJson('Secure media storage is temporarily unavailable.', 503);
}

function signingDiagnostic(user) {
  if (['admin', 'super_admin'].includes(user?.role)) {
    return json({
      error: 'R2 signing credentials are not configured.',
      code: 'R2_SIGNING_NOT_CONFIGURED',
      required_secrets: ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
      required_variables: ['R2_ACCOUNT_ID', 'R2_BUCKET_NAME']
    }, 503);
  }
  return errorJson('Secure media storage is temporarily unavailable.', 503);
}

function encodePath(path) {
  return '/' + String(path).split('/').map(part => encodeURIComponent(part)).join('/');
}

function encodeQuery(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, character =>
    '%' + character.charCodeAt(0).toString(16).toUpperCase()
  );
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

async function hmac(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key instanceof Uint8Array ? key : new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message)));
}

async function signingKey(secret, date) {
  const dateKey = await hmac(new TextEncoder().encode('AWS4' + secret), date);
  const regionKey = await hmac(dateKey, 'auto');
  const serviceKey = await hmac(regionKey, 's3');
  return hmac(serviceKey, 'aws4_request');
}

async function presignedUrl(env, method, objectKey, extraQuery = {}, expires = PRIVATE_TTL) {
  const settings = config(env);
  if (!settings.accountId || !settings.accessKey || !settings.secretKey) {
    throw Object.assign(new Error('R2 signing credentials are not configured.'), { code: 'R2_SIGNING_NOT_CONFIGURED' });
  }
  const now = new Date();
  const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '');
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const region = 'auto';
  const service = 's3';
  const host = settings.accountId + '.r2.cloudflarestorage.com';
  const uri = encodePath(settings.bucketName + '/' + objectKey);
  const scope = dateStamp + '/' + region + '/' + service + '/aws4_request';
  const query = {
    ...extraQuery,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': settings.accessKey + '/' + scope,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host'
  };
  const canonicalQuery = Object.entries(query)
    .map(([key, value]) => [encodeQuery(key), encodeQuery(value)])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    .map(([key, value]) => key + '=' + value)
    .join('&');
  const canonicalHeaders = 'host:' + host + '\n';
  const canonicalRequest = method + '\n' + uri + '\n' + canonicalQuery + '\n' +
    canonicalHeaders + '\n' + 'host' + '\n' + 'UNSIGNED-PAYLOAD';
  const requestHash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalRequest)));
  const stringToSign = 'AWS4-HMAC-SHA256\n' + amzDate + '\n' + scope + '\n' + requestHash;
  const key = await signingKey(settings.secretKey, dateStamp);
  const signature = hex(await hmac(key, stringToSign));
  return 'https://' + host + uri + '?' + canonicalQuery + '&X-Amz-Signature=' + signature;
}

function safeFilename(value) {
  const base = String(value || 'upload.bin').split(/[\\/]/).pop();
  const safe = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return safe || 'upload.bin';
}

function extension(value) {
  const match = String(value || '').toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  return match ? match[1] : 'bin';
}

function contentTypeFor(purpose, mediaType, contentType, fileName) {
  const supplied = String(contentType || '').slice(0, 120);
  if (purpose === 'beat-masters' && mediaType === 'mp3' && !/^audio\/(mpeg|mp3)$/i.test(supplied)) {
    throw Object.assign(new Error('The master MP3 must use an audio/mpeg content type.'), { status: 400 });
  }
  if (purpose === 'beat-masters' && mediaType === 'wav' && !/^audio\/(wav|x-wav)$/i.test(supplied)) {
    throw Object.assign(new Error('The WAV master must use an audio/wav content type.'), { status: 400 });
  }
  if (purpose === 'beat-stems' && !/\.(zip|rar|7z)$/i.test(String(fileName || ''))) {
    throw Object.assign(new Error('The stems archive format is invalid.'), { status: 400 });
  }
  if (purpose === 'beat-artwork' && !/^image\/(jpeg|png|webp)$/i.test(supplied)) {
    throw Object.assign(new Error('Artwork must be JPEG, PNG or WebP.'), { status: 400 });
  }
  if (purpose === 'beat-previews' && !/^audio\//i.test(supplied)) {
    throw Object.assign(new Error('Audio previews must use an audio content type.'), { status: 400 });
  }
  return supplied || 'application/octet-stream';
}

function isAdmin(user) {
  return ['admin', 'super_admin'].includes(user.role);
}

async function loadUpload(env, user, recordId) {
  const row = await env.DB.prepare(
    'SELECT id,user_id,order_id,object_key,upload_id,purpose,content_type,file_name,size_bytes,status,beat_id,media_type FROM media_uploads WHERE id = ? LIMIT 1'
  ).bind(recordId).first();
  if (!row) throw Object.assign(new Error('Upload not found.'), { status: 404 });
  if (row.user_id !== user.id && !isAdmin(user)) throw Object.assign(new Error('Upload not found.'), { status: 404 });
  if (row.status !== 'uploading') throw Object.assign(new Error('This upload is no longer active.'), { status: 409 });
  return row;
}

async function startUpload(request, env, user) {
  const body = await readJson(request, 12000);
  const purpose = String(body.purpose || '');
  const mediaType = String(body.media_type || '');
  const size = Number(body.size_bytes);
  const orderId = String(body.order_id || '');
  const beatId = String(body.beat_id || '');
  if (!MEDIA_PURPOSES.has(purpose)) return errorJson('Choose a supported media category.', 400);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE_BYTES) return errorJson('File size must be between 1 byte and 2 GiB.', 400);
  if (PRIVATE_PREFIXES.has(purpose) && !isAdmin(user) && purpose !== 'payment-proofs') {
    return errorJson('Administrator access is required to upload this media.', 403);
  }
  if (purpose === 'payment-proofs') {
    if (!orderId) return errorJson('The order reference is missing.', 400);
    const order = await env.DB.prepare('SELECT id,user_id,status FROM orders WHERE id = ? LIMIT 1').bind(orderId).first();
    if (!order || order.user_id !== user.id || !['pending_payment', 'pending_approval'].includes(order.status)) {
      return errorJson('This order cannot accept a payment proof.', 403);
    }
  }
  if (['beat-masters', 'beat-stems', 'beat-artwork', 'beat-previews'].includes(purpose)) {
    if (!isAdmin(user) || !beatId) return errorJson('Administrator access and a valid beat reference are required.', 403);
    const beat = await env.DB.prepare('SELECT id FROM beats WHERE id = ? LIMIT 1').bind(beatId).first();
    if (!beat) return errorJson('Beat not found.', 404);
  }
  if (purpose === 'beat-masters' && !['mp3', 'wav'].includes(mediaType)) return errorJson('Choose MP3 or WAV master media.', 400);
  if (purpose === 'beat-stems' && mediaType !== 'stems') return errorJson('Choose a stems archive.', 400);
  if (purpose === 'beat-artwork' && mediaType !== 'cover') return errorJson('Choose cover artwork.', 400);
  if (purpose === 'beat-previews' && mediaType !== 'preview') return errorJson('Choose an audio preview.', 400);
  if (!env.MEDIA_BUCKET) return diagnostic(user);

  const settings = config(env);
  const filename = safeFilename(body.file_name);
  const ext = extension(filename);
  const mime = contentTypeFor(purpose, mediaType, body.content_type, filename);
  const uploadRecordId = crypto.randomUUID();
  const objectId = crypto.randomUUID();
  const key = purpose + '/' + (purpose === 'payment-proofs' ? user.id + '/' + orderId + '/' : beatId ? beatId + '/' : '') + objectId + '.' + ext;
  const multipart = await env.MEDIA_BUCKET.createMultipartUpload(key, {
    httpMetadata: { contentType: mime, cacheControl: PUBLIC_PREFIXES.has(purpose) ? 'public, max-age=31536000, immutable' : 'private, no-store' },
    customMetadata: { purpose, uploadedBy: user.id, uploadId: uploadRecordId }
  });
  await env.DB.prepare(
    `INSERT INTO media_uploads(id,user_id,order_id,object_key,upload_id,purpose,content_type,file_name,size_bytes,status,beat_id,media_type)
     VALUES (?,?,?,?,?,?,?,?,?,'uploading',?,?)`
  ).bind(uploadRecordId, user.id, orderId || null, key, multipart.uploadId, purpose, mime, filename, size, beatId || null, mediaType || null).run();
  return json({
    upload_id: uploadRecordId,
    part_size_bytes: CHUNK_BYTES,
    total_parts: Math.ceil(size / CHUNK_BYTES),
    expires_in: 7 * 24 * 60 * 60,
    object_category: purpose,
    public: PUBLIC_PREFIXES.has(purpose),
    bucket: settings.bucketName
  }, 201);
}

async function signPart(request, env, user) {
  const body = await readJson(request, 4000);
  const uploadId = String(body.upload_id || '');
  const partNumber = Number(body.part_number);
  if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) return errorJson('A valid upload and part number are required.', 400);
  const row = await loadUpload(env, user, uploadId);
  const expected = Math.ceil(row.size_bytes / CHUNK_BYTES);
  if (partNumber > expected) return errorJson('The requested part is outside this upload.', 400);
  if (!env.MEDIA_BUCKET) return diagnostic(user);
  let url;
  try {
    url = await presignedUrl(env, 'PUT', row.object_key, {
      partNumber: String(partNumber),
      uploadId: row.upload_id
    }, 900);
  } catch (error) {
    if (error.code === 'R2_SIGNING_NOT_CONFIGURED') return signingDiagnostic(user);
    throw error;
  }
  return json({ url, method: 'PUT', expires_in: 900, part_number: partNumber });
}

async function recordPart(request, env, user) {
  const body = await readJson(request, 4000);
  const uploadId = String(body.upload_id || '');
  const partNumber = Number(body.part_number);
  const etag = String(body.etag || '').replace(/^"|"$/g, '');
  const size = Number(body.size_bytes);
  if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000 || !etag || etag.length > 200) {
    return errorJson('Upload part details are invalid.', 400);
  }
  const row = await loadUpload(env, user, uploadId);
  const expected = Math.ceil(row.size_bytes / CHUNK_BYTES);
  const expectedSize = partNumber < expected ? CHUNK_BYTES : row.size_bytes - CHUNK_BYTES * (expected - 1);
  if (partNumber > expected || size !== expectedSize) return errorJson('The uploaded part size does not match the expected chunk size.', 400);
  await env.DB.prepare(
    `INSERT INTO media_upload_parts(upload_id,part_number,etag,size_bytes) VALUES (?,?,?,?)
     ON CONFLICT(upload_id,part_number) DO UPDATE SET etag=excluded.etag,size_bytes=excluded.size_bytes,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`
  ).bind(uploadId, partNumber, etag, size).run();
  return json({ saved: true, part_number: partNumber });
}

async function completeUpload(request, env, user) {
  const body = await readJson(request, 30000);
  const uploadId = String(body.upload_id || '');
  const row = await loadUpload(env, user, uploadId);
  if (!env.MEDIA_BUCKET) return diagnostic(user);
  const expectedCount = Math.ceil(row.size_bytes / CHUNK_BYTES);
  const records = await env.DB.prepare(
    'SELECT part_number,etag,size_bytes FROM media_upload_parts WHERE upload_id = ? ORDER BY part_number'
  ).bind(uploadId).all();
  const parts = (records.results || []).map(part => ({
    partNumber: Number(part.part_number),
    etag: String(part.etag)
  }));
  if (parts.length !== expectedCount || parts.some((part, index) => part.partNumber !== index + 1)) {
    return errorJson('The upload is incomplete. Upload every part before completing.', 409);
  }
  const upload = env.MEDIA_BUCKET.resumeMultipartUpload(row.object_key, row.upload_id);
  let object;
  try {
    object = await upload.complete(parts);
  } catch (error) {
    console.error('[WEMABEATZ] R2 multipart completion rejected:', { upload_id: row.id });
    return errorJson('Cloud storage could not complete this upload. Retry the final step.', 502);
  }
  await env.DB.prepare(
    `UPDATE media_uploads SET status='completed',completed_at=? WHERE id=? AND status='uploading'`
  ).bind(new Date().toISOString(), row.id).run();

  if (row.purpose === 'payment-proofs') {
    await env.DB.prepare(
      'UPDATE orders SET proof_object_key = ? WHERE id = ? AND user_id = ? AND status IN (\'pending_payment\', \'pending_approval\')'
    ).bind(row.object_key, row.order_id, row.user_id).run();
  } else if (['beat-masters', 'beat-stems', 'beat-artwork', 'beat-previews'].includes(row.purpose)) {
    await env.DB.prepare(
      `INSERT INTO beat_media(id,beat_id,media_type,object_key,content_type,size_bytes,uploaded_by)
       VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(beat_id,media_type) DO UPDATE SET object_key=excluded.object_key,
       content_type=excluded.content_type,size_bytes=excluded.size_bytes,uploaded_by=excluded.uploaded_by,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`
    ).bind(crypto.randomUUID(), row.beat_id, row.media_type, row.object_key, row.content_type, row.size_bytes, row.user_id).run();
    if (row.purpose === 'beat-artwork') {
      const publicUrl = '/api/storage/public?key=' + encodeURIComponent(row.object_key);
      await env.DB.prepare('UPDATE beats SET cover_url=?,updated_at=? WHERE id=?')
        .bind(publicUrl, new Date().toISOString(), row.beat_id).run();
    }
    if (row.purpose === 'beat-previews') {
      const publicUrl = '/api/storage/public?key=' + encodeURIComponent(row.object_key);
      await env.DB.prepare('UPDATE beats SET preview_url=?,updated_at=? WHERE id=?')
        .bind(publicUrl, new Date().toISOString(), row.beat_id).run();
    }
  }
  return json({ completed: true, size_bytes: row.size_bytes, etag: object.httpEtag || null });
}

async function abortUpload(request, env, user) {
  const body = await readJson(request, 4000);
  const row = await loadUpload(env, user, String(body.upload_id || ''));
  if (!env.MEDIA_BUCKET) return diagnostic(user);
  const upload = env.MEDIA_BUCKET.resumeMultipartUpload(row.object_key, row.upload_id);
  try {
    await upload.abort();
  } catch (error) {
    console.error('[WEMABEATZ] R2 multipart abort reported a failure:', { upload_id: row.id });
    return errorJson('Cloud storage could not cancel this upload.', 502);
  }
  await env.DB.prepare(`UPDATE media_uploads SET status='aborted' WHERE id=? AND status='uploading'`).bind(row.id).run();
  return json({ cancelled: true });
}

async function signPaymentProof(request, env, user) {
  if (!isAdmin(user)) return errorJson('Administrator access required.', 403);
  const body = await readJson(request, 5000);
  const orderId = String(body.order_id || '');
  const order = await env.DB.prepare(
    'SELECT id,status,proof_object_key FROM orders WHERE id=? LIMIT 1'
  ).bind(orderId).first();
  if (!order || !order.proof_object_key || !['pending_approval', 'approved', 'rejected'].includes(order.status)) {
    return errorJson('Payment proof is not available for this order.', 404);
  }
  if (!env.MEDIA_BUCKET) return diagnostic(user);
  let url;
  try {
    url = await presignedUrl(env, 'GET', order.proof_object_key, {}, PRIVATE_TTL);
  } catch (error) {
    if (error.code === 'R2_SIGNING_NOT_CONFIGURED') return signingDiagnostic(user);
    throw error;
  }
  return json({ signed_url: url, expires_in: PRIVATE_TTL });
}

async function signDownload(request,env,user) {
  const body=await readJson(request,5000);
  const orderItemId=String(body.order_item_id||'');
  const mediaType=String(body.media_type||'mp3');
  if(!orderItemId||!['mp3','wav','stems'].includes(mediaType))return errorJson('Choose a valid purchased file.',400);
  const row=await env.DB.prepare(
    `SELECT oi.id AS order_item_id,oi.order_id,o.user_id,o.status,o.workflow_status,o.payment_verification_status,
            o.approved_at,om.object_key
       FROM order_items oi
       JOIN orders o ON o.id=oi.order_id
       JOIN order_item_media om ON om.order_item_id=oi.id AND om.media_type=?
      WHERE oi.id=? LIMIT 1`
  ).bind(mediaType,orderItemId).first();
  const permitted=Boolean(row&&row.status==='approved'&&
    row.payment_verification_status==='VERIFIED'&&
    ['APPROVED','COMPLETED'].includes(row.workflow_status)&&
    (row.user_id===user.id||isAdmin(user)));
  if(!permitted)return errorJson('This download is not available for your account.',403);
  if(!env.MEDIA_BUCKET)return diagnostic(user);
  let url;
  try{
    url=await presignedUrl(env,'GET',row.object_key,{},PRIVATE_TTL);
  }catch(error){
    if(error.code==='R2_SIGNING_NOT_CONFIGURED')return signingDiagnostic(user);
    throw error;
  }
  const now=new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO download_authorisations(
       id,user_id,order_id,order_item_id,media_format,object_key,authorised_at,expires_at,download_count,last_download_at,metadata_json
     ) VALUES(?,?,?,?,?,?,?, ?,1,?,?)`
  ).bind(
    crypto.randomUUID(),row.user_id,row.order_id,row.order_item_id,mediaType,row.object_key,
    now,new Date(Date.now()+PRIVATE_TTL*1000).toISOString(),now,
    JSON.stringify({expires_in_seconds:PRIVATE_TTL,issued_to_admin:row.user_id!==user.id})
  ).run();
  return json({signed_url:url,expires_in:PRIVATE_TTL,download_authorised:true});
}

async function publicMedia(request, env) {
  if (!env.MEDIA_BUCKET) return errorJson('Public media is temporarily unavailable.', 503);
  const url = new URL(request.url);
  const key = String(url.searchParams.get('key') || '');
  const prefix = key.split('/')[0];
  if (!PUBLIC_PREFIXES.has(prefix) || key.includes('..') || key.includes('\\')) return errorJson('Media not found.', 404);
  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) return errorJson('Media not found.', 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(object.body, { headers });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    if (path === '/api/storage/public' && request.method === 'GET') return await publicMedia(request, env);
    const user = await requireD1User(request, env);
    if (!user) return errorJson('Sign in to access secure media storage.', 401);
    if (!env.MEDIA_BUCKET && !isAdmin(user)) return errorJson('Secure media storage is temporarily unavailable.', 503);
    if (path === '/api/storage/status' && request.method === 'GET') {
      if (!isAdmin(user)) return errorJson('Administrator access required.', 403);
      return env.MEDIA_BUCKET
        ? json({ enabled: true, bucket: config(env).bucketName, multipart: true })
        : diagnostic(user);
    }
    if (path === '/api/storage/multipart/start' && request.method === 'POST') return await startUpload(request, env, user);
    if (path === '/api/storage/multipart/sign-part' && request.method === 'POST') return await signPart(request, env, user);
    if (path === '/api/storage/multipart/record-part' && request.method === 'POST') return await recordPart(request, env, user);
    if (path === '/api/storage/multipart/complete' && request.method === 'POST') return await completeUpload(request, env, user);
    if (path === '/api/storage/multipart/abort' && request.method === 'POST') return await abortUpload(request, env, user);
    if (path === '/api/storage/sign-download' && request.method === 'POST') return await signDownload(request, env, user);
    if (path === '/api/storage/admin/sign-proof' && request.method === 'POST') return await signPaymentProof(request, env, user);
    return errorJson('Storage endpoint not found.', 404);
  } catch (error) {
    console.error('[WEMABEATZ] Secure storage request failed:', {
      path,
      status: error?.status || 500,
      code: error?.code || null
    });
    const status = Number(error?.status) || 500;
    const message = status >= 500 ? 'Secure media storage could not complete the request.' : error.message;
    return errorJson(message, status);
  }
}
