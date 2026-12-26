import { json, errorJson, readJson, requiredEnv } from '../../_shared/http.js';
import { requireUser, sbRest } from '../../_shared/supabase.js';
import { parsePaynow, verifyPaynow, isSafePollUrl } from '../../_shared/paynow.js';

function normalizedStatus(value) {
  const status = String(value || '').trim().toLowerCase();
  if (status === 'paid' || status === 'delivered') return 'paid';
  if (status === 'awaiting delivery') return 'awaiting_delivery';
  if (status === 'created') return 'created';
  if (status === 'sent') return 'sent';
  if (['cancelled', 'failed', 'disputed', 'refunded'].includes(status)) return status;
  return 'pending';
}

async function applyVerifiedStatus(env, payment, polled, status) {
  const payload = {
    p_payment_id: payment.id,
    p_reference: String(polled.reference || ''),
    p_amount_cents: Math.round(Number(polled.amount) * 100),
    p_status: status,
    p_provider_reference: polled.paynowreference || null,
    p_payment_channel: polled.paymentchannel || null,
    p_raw_status: polled.status || null
  };
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/apply_paynow_status`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'The verified payment status could not be saved.');
  return data;
}

export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYNOW_INTEGRATION_KEY']);
    const user = await requireUser(request, env);
    const body = await readJson(request);
    const orderId = String(body.order_id || '');
    if (!orderId) return errorJson('Order ID is required.', 400);

    const orders = await sbRest(env, `orders?id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,status,order_code,ticket_code,total_cents&limit=1`);
    const order = orders?.[0];
    if (!order) return errorJson('Order not found for this account.', 404);
    if (order.status === 'paid') return json({ verified: true, order_status: 'paid', ticket_code: order.ticket_code });

    const payments = await sbRest(env, `payments?order_id=eq.${encodeURIComponent(orderId)}&provider=eq.paynow&select=id,order_id,amount_cents,merchant_reference,poll_url,status,created_at&order=created_at.desc&limit=1`);
    const payment = payments?.[0];
    if (!payment?.poll_url || !isSafePollUrl(payment.poll_url)) {
      return json({ verified: false, order_status: order.status, payment_status: payment?.status || 'not_started' });
    }

    const pollResponse = await fetch(payment.poll_url, { method: 'POST' });
    if (!pollResponse.ok) return json({ verified: false, order_status: order.status, payment_status: payment.status, message: 'The provider status is not available yet. Try again shortly.' });
    const polled = parsePaynow(await pollResponse.text());
    if (!(await verifyPaynow(polled, env.PAYNOW_INTEGRATION_KEY))) return errorJson('The payment provider status signature was invalid.', 502);
    if (polled.reference !== payment.merchant_reference || Math.round(Number(polled.amount) * 100) !== Number(payment.amount_cents)) {
      return errorJson('The provider response does not match this order.', 409);
    }

    const status = normalizedStatus(polled.status);
    const result = await applyVerifiedStatus(env, payment, polled, status);
    return json({ verified: result?.order_status === 'paid', ...result });
  } catch (error) {
    return errorJson(error.message || 'Could not refresh payment status.', error.status || 500);
  }
}
