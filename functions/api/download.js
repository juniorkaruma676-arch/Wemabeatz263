import { errorJson, requiredEnv } from '../_shared/http.js';
import { requireUser, sbRest, serviceKey } from '../_shared/supabase.js';

function storageHeaders(key) {
  const headers = { apikey:key, 'content-type':'application/json' };
  if (/^eyJ/.test(key)) headers.authorization = 'Bearer ' + key;
  return headers;
}

export async function onRequestGet({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY']);
    const user = await requireUser(request,env);
    const key = serviceKey(env);
    if (!key) {
      console.error('[WEMABEATZ] Signed download is unavailable: set SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY as a Cloudflare Pages server secret.');
      return errorJson('Secure downloads are temporarily unavailable. Please contact WEMABEATZ support.',503);
    }
    const url = new URL(request.url);
    const itemId = url.searchParams.get('order_item');
    const type = url.searchParams.get('type') || 'mp3';
    if (!itemId || !['mp3','wav'].includes(type)) return errorJson('Select a valid purchased file.',400);
    const rows = await sbRest(env, `order_items?id=eq.${encodeURIComponent(itemId)}&select=id,order_id,beat_id,license_code,orders!inner(id,user_id,status,ticket_code),beats!inner(id,master_mp3_path,master_wav_path)&limit=1`);
    const item = rows?.[0];
    if (!item || item.orders?.user_id !== user.id || item.orders?.status !== 'paid') return errorJson('This download is not available for your account.',403);
    if (type === 'wav' && item.license_code !== 'premium') return errorJson('WAV downloads require a Premium licence.',403);
    if (!['basic','premium'].includes(item.license_code)) return errorJson('This licence does not include downloadable masters.',403);
    const path = type === 'wav' ? item.beats.master_wav_path : item.beats.master_mp3_path;
    if (!path) return errorJson(`A ${type.toUpperCase()} master was not included with this purchase.`,404);
    const signed = await fetch(`${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1/object/sign/beat-masters/${path.split('/').map(encodeURIComponent).join('/')}`,{
      method:'POST',headers:storageHeaders(key),body:JSON.stringify({expiresIn:120})
    });
    const raw = await signed.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; }
    catch (parseError) { console.warn('[WEMABEATZ] Supabase Storage returned a non-JSON signed-download response:', { status:signed.status, message:parseError instanceof Error ? parseError.message : 'Invalid response' }); }
    if (!signed.ok || !data?.signedURL) {
      console.error('[WEMABEATZ] Supabase Storage could not create a signed download URL:', { status:signed.status, message:typeof data?.message === 'string' ? data.message.slice(0,300) : 'No signed URL returned' });
      return errorJson('Secure download could not be prepared. Please try again or contact WEMABEATZ support.',502);
    }
    const target = data.signedURL.startsWith('http') ? data.signedURL : `${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1${data.signedURL}`;
    return Response.json({signed_url:target,expires_in:120},{headers:{'cache-control':'no-store'}});
  } catch(error) {
    console.error('[WEMABEATZ] Secure download request failed:', { status:error?.status||null, message:error instanceof Error ? error.message : 'Unknown error' });
    const status = Number(error?.status) || 500;
    const message = status === 401 ? 'Sign in to download your purchased files.' : status === 403 ? 'This download is not available for your account.' : status === 404 ? 'The requested purchased file is not available.' : 'Secure download could not be prepared. Please try again or contact WEMABEATZ support.';
    return errorJson(message,status);
  }
}
