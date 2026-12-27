import { json, errorJson, requiredEnv } from '../../_shared/http.js';
import { requireAdmin, sbRest } from '../../_shared/supabase.js';

function storageHeaders(env) {
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Supabase server key is not configured.');
  const headers = {
    apikey: key,
    'content-type': 'application/json'
  };
  if (/^eyJ/.test(key)) headers.authorization = 'Bearer ' + key;
  return headers;
}

export async function onRequestGet({ request, env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
    await requireAdmin(request, env);
    const paymentId = new URL(request.url).searchParams.get('payment_id');
    if (!paymentId) return errorJson('Payment ID is required.', 400);

    const rows = await sbRest(env, `payments?id=eq.${encodeURIComponent(paymentId)}&select=id,proof_path,status&limit=1`);
    const payment = rows?.[0];
    if (!payment?.proof_path || !['manual_review', 'paid', 'failed'].includes(payment.status)) {
      return errorJson('Payment proof not found.', 404);
    }

    const path = payment.proof_path.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(
      `${env.SUPABASE_URL.replace(/\\/$/, '')}/storage/v1/object/sign/payment-proofs/${path}`,
      {
        method: 'POST',
        headers: storageHeaders(env),
        body: JSON.stringify({ expiresIn: 180 })
      }
    );
    const signed = await response.json().catch(() => ({}));
    if (!response.ok || !signed.signedURL) {
      return errorJson('Could not create a temporary proof preview.', 502);
    }
    const url = signed.signedURL.startsWith('http')
      ? signed.signedURL
      : `${env.SUPABASE_URL.replace(/\\/$/, '')}/storage/v1${signed.signedURL}`;
    return json({ url, expires_in: 180 }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    return errorJson(error.message || 'Could not open payment proof.', error.status || 500);
  }
}
