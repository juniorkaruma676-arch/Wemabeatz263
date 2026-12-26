import { json, errorJson, requiredEnv } from '../../_shared/http.js';
import { sbRest } from '../../_shared/supabase.js';
import { parsePaynow, verifyPaynow, isSafePollUrl } from '../../_shared/paynow.js';

export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','PAYNOW_INTEGRATION_KEY']);
    const incoming = parsePaynow(await request.text());
    if (!(await verifyPaynow(incoming, env.PAYNOW_INTEGRATION_KEY))) return errorJson('Invalid Paynow signature.',401);
    const reference = incoming.reference || '';
    const amountText = incoming.amount || '';
    const pollUrl = incoming.pollurl || '';
    if (!reference || !amountText || !pollUrl) return errorJson('Incomplete Paynow callback.',400);
    if (!isSafePollUrl(pollUrl)) return errorJson('Invalid Paynow poll URL.',400);

    const paymentRows = await sbRest(env, `payments?merchant_reference=eq.${encodeURIComponent(reference)}&provider=eq.paynow&select=id,order_id,amount_cents,status&limit=1`);
    const payment = paymentRows?.[0];
    if (!payment) return errorJson('Payment reference not found.',404);
    if (Math.round(Number(amountText)*100) !== Number(payment.amount_cents)) return errorJson('Payment amount does not match the order.',409);

    // Validate the callback then independently poll Paynow before any order is fulfilled.
    const pollResponse = await fetch(pollUrl,{method:'POST'});
    if (!pollResponse.ok) return errorJson('Could not independently verify the Paynow transaction.',502);
    const polled = parsePaynow(await pollResponse.text());
    if (!(await verifyPaynow(polled, env.PAYNOW_INTEGRATION_KEY))) return errorJson('Invalid Paynow poll response signature.',401);
    if (polled.reference !== reference || Math.round(Number(polled.amount)*100) !== Number(payment.amount_cents)) return errorJson('Paynow poll details do not match the order.',409);

    const status = String(polled.status || '').trim().toLowerCase();
    const rpc = await fetch(`${env.SUPABASE_URL.replace(/\/$/,'')}/rest/v1/rpc/apply_paynow_status`,{
      method:'POST',
      headers:{apikey:env.SUPABASE_ANON_KEY,authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,'content-type':'application/json'},
      body:JSON.stringify({
        p_payment_id:payment.id,
        p_reference:reference,
        p_amount_cents:Math.round(Number(polled.amount)*100),
        p_status:status,
        p_provider_reference:polled.paynowreference || null,
        p_payment_channel:polled.paymentchannel || null,
        p_raw_status:polled.status || null
      })
    });
    const result = await rpc.json().catch(()=>({}));
    if (!rpc.ok) return errorJson(result.message || 'Verified Paynow status could not be saved.',502);
    return json({received:true,...result});
  } catch(error) { return errorJson(error.message || 'Payment callback processing failed.',error.status || 500); }
}
