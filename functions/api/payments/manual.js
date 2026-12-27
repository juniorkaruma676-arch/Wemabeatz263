import { json, errorJson, readJson, requiredEnv } from '../../_shared/http.js';
import { requireUser } from '../../_shared/supabase.js';

const PAYMENT_METHODS = new Set(['ecocash','paypal','western_union']);

export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY']);
    const user=await requireUser(request,env);
    const body=await readJson(request);
    const orderId=String(body.order_id||'');
    const paymentMethod=String(body.payment_method||body.provider||'');
    const reference=String(body.customer_reference||'').trim();
    const proofPath=String(body.proof_path||'').trim() || null;

    if(!orderId) return errorJson('The order reference is missing.',400);
    if(!PAYMENT_METHODS.has(paymentMethod)) return errorJson('Choose a supported payment method.',400);
    if(reference.length<3 || reference.length>160) return errorJson('Enter a valid payment reference.',400);
    if(proofPath && (!proofPath.startsWith(user.id+'/'+orderId+'/') || proofPath.includes('..') || proofPath.includes('\\'))) {
      return errorJson('The proof file does not belong to this order.',403);
    }

    const response=await fetch(env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/submit_manual_payment_proof_v2',{
      method:'POST',
      headers:{
        apikey:env.SUPABASE_ANON_KEY,
        authorization:'Bearer '+user.access_token,
        'content-type':'application/json'
      },
      body:JSON.stringify({
        p_order_id:orderId,
        p_payment_method:paymentMethod,
        p_customer_reference:reference,
        p_proof_path:proofPath
      })
    });
    const payload=await response.json().catch(()=>null);
    if(!response.ok) {
      const message=payload?.message||payload?.details||'Payment details could not be submitted. Check the order and try again.';
      return errorJson(message,response.status>=400&&response.status<500?response.status:500);
    }
    return json(payload,201);
  } catch(error) {
    console.error('[WEMABEATZ] Manual payment submission failed:',{
      message:error instanceof Error?error.message:'Unknown error'
    });
    return errorJson(error.message||'Could not submit your payment details.',error.status||500);
  }
}
