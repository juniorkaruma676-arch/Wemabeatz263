import { json, errorJson, readJson, requiredEnv } from '../../_shared/http.js';
import { requireUser, sbRest } from '../../_shared/supabase.js';
import { paynowHash, parsePaynow, verifyPaynow, isSafePollUrl, isSafeCheckoutUrl } from '../../_shared/paynow.js';

export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','PAYNOW_INTEGRATION_ID','PAYNOW_INTEGRATION_KEY','SITE_URL']);
    const user = await requireUser(request, env);
    const body = await readJson(request);
    const orderId = String(body.order_id || '');
    const orders = await sbRest(env, `orders?id=eq.${encodeURIComponent(orderId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id,order_code,total_cents,status&limit=1`);
    const order = orders?.[0];
    if (!order) return errorJson('Order not found.',404);
    if (order.status !== 'pending') return errorJson('This order is not awaiting a new payment.',409);
    const reference = `WBZ-${order.order_code}-${crypto.randomUUID().slice(0,8)}`.slice(0,90);
    const amount = (Number(order.total_cents)/100).toFixed(2);
    const fields = {
      id: String(env.PAYNOW_INTEGRATION_ID),
      reference,
      amount,
      additionalinfo: `WEMABEATZ order ${order.order_code}`,
      returnurl: `${env.SITE_URL.replace(/\/$/,'')}/payment-return?order=${encodeURIComponent(order.id)}`,
      resulturl: `${env.SITE_URL.replace(/\/$/,'')}/api/webhooks/paynow`,
      authemail: user.email || '',
      status: 'Message',
      merchanttrace: reference.slice(0,32)
    };
    fields.hash = await paynowHash(fields, env.PAYNOW_INTEGRATION_KEY);
    const form = new URLSearchParams();
    Object.entries(fields).forEach(([k,v])=>form.set(k,v));
    await sbRest(env, 'payments', { method:'POST', headers:{Prefer:'return=minimal'}, body:JSON.stringify({order_id:order.id,provider:'paynow',status:'pending',amount_cents:order.total_cents,merchant_reference:reference}) });
    const response = await fetch('https://www.paynow.co.zw/interface/initiatetransaction', {
      method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:form.toString()
    });
    const reply = parsePaynow(await response.text());
    const pick = (...keys) => { for (const key of keys) { const found = Object.keys(reply).find(k => k.toLowerCase() === key.toLowerCase()); if (found) return reply[found]; } return ''; };
    const status = pick('status');
    const browserUrl = pick('browserurl');
    const pollUrl = pick('pollurl');
    const responseHash = pick('hash');
    if (!response.ok || String(status).toLowerCase() !== 'ok' || !browserUrl || !pollUrl) {
      const failure = pick('error') || status || 'Paynow initiation failed';
      await sbRest(env, `payments?merchant_reference=eq.${encodeURIComponent(reference)}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:'failed',raw_status:failure})});
      return errorJson(failure || 'Paynow could not start this payment. Please try again or choose another method.',502);
    }
    // Do not redirect customers or poll arbitrary URLs returned by an upstream response.
    if (!isSafeCheckoutUrl(browserUrl) || !isSafePollUrl(pollUrl)) {
      await sbRest(env, `payments?merchant_reference=eq.${encodeURIComponent(reference)}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:'failed',raw_status:'Paynow returned an unexpected checkout URL'})});
      return errorJson('Paynow returned an unexpected checkout destination. Contact support before retrying.',502);
    }
    // Verify every response value in the exact order returned by Paynow (excluding hash).
    if (!(await verifyPaynow(reply, env.PAYNOW_INTEGRATION_KEY))) {
      await sbRest(env, `payments?merchant_reference=eq.${encodeURIComponent(reference)}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:'failed',raw_status:'Invalid Paynow initiation response signature'})});
      return errorJson('The payment provider response could not be verified. Contact support before retrying.',502);
    }
    await sbRest(env, `payments?merchant_reference=eq.${encodeURIComponent(reference)}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:'created',poll_url:pollUrl})});
    await sbRest(env, `orders?id=eq.${encodeURIComponent(order.id)}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({payment_method:'paynow',payment_reference:reference,status:'awaiting_customer_payment'})});
    return json({redirect_url:browserUrl,reference,order_code:order.order_code},200);
  } catch (error) { return errorJson(error.message || 'Could not start Paynow payment.',error.status || 500); }
}
