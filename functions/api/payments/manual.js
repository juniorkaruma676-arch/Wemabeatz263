import { json, errorJson, readJson, requiredEnv } from '../../_shared/http.js';
import { requireUser, sbRest } from '../../_shared/supabase.js';

const METHODS = new Set(['ecocash_manual', 'paypal_manual', 'western_union_manual']);

export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']);
    const user = await requireUser(request, env);
    const body = await readJson(request);
    const orderId = String(body.order_id || '');
    const provider = String(body.provider || '');
    const proofPath = String(body.proof_path || '');
    const customerReference = String(body.customer_reference || '').trim().slice(0, 120);
    if (!orderId || !METHODS.has(provider)) return errorJson('Select a supported manual payment method.', 400);
    if (!proofPath.startsWith(`${user.id}/${orderId}/`) || proofPath.includes('..')) return errorJson('The proof file does not belong to this order.', 403);
    if (customerReference.length < 3) return errorJson('Enter the payment reference or transaction note.', 400);

    const orders = await sbRest(env, `orders?id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,order_code,total_cents,status&limit=1`);
    const order = orders?.[0];
    if (!order) return errorJson('Order not found for this account.', 404);
    if (!['pending', 'awaiting_customer_payment', 'processing'].includes(order.status)) return errorJson('This order is no longer accepting a manual payment.', 409);

    // Verify that the customer uploaded the object to their own private proof path.
    const encodedPath = proofPath.split('/').map(encodeURIComponent).join('/');
    const proofCheck = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/info/payment-proofs/${encodedPath}`, {
      method: 'HEAD',
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }
    });
    if (!proofCheck.ok) return errorJson('The uploaded payment proof could not be verified. Upload it again.', 422);

    const merchantReference = `MANUAL-${order.order_code}-${crypto.randomUUID().slice(0, 8)}`;
    const paymentRows = await sbRest(env, 'payments?select=id,status', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        order_id: order.id,
        provider,
        status: 'manual_review',
        amount_cents: order.total_cents,
        merchant_reference: merchantReference,
        customer_reference: customerReference,
        proof_path: proofPath
      })
    });
    await sbRest(env, `orders?id=eq.${encodeURIComponent(order.id)}&status=neq.paid`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'processing', payment_method: provider, payment_reference: customerReference })
    });
    return json({ payment_id: paymentRows?.[0]?.id, order_code: order.order_code, status: 'manual_review' }, 201);
  } catch (error) {
    return errorJson(error.message || 'Could not submit your manual payment proof.', error.status || 500);
  }
}
