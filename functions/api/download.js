import { errorJson, requiredEnv } from '../_shared/http.js';
import { requireUser, sbRestAsUser, userRequestHeaders } from '../_shared/supabase.js';

export async function onRequestGet({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY']);
    const user = await requireUser(request,env);
    const url = new URL(request.url);
    const itemId = url.searchParams.get('order_item');
    const type = url.searchParams.get('type') || 'mp3';
    if (!itemId || !['mp3','wav'].includes(type)) return errorJson('Select a valid purchased file.',400);
    const rows = await sbRestAsUser(env, 'rpc/get_approved_download_path', user, {
      method: 'POST',
      body: JSON.stringify({ p_order_item_id: itemId, p_type: type })
    });
    const item = rows?.[0];
    if (!item) return errorJson('This download is not available for your account.',403);
    const path = item.storage_path;
    if (!path) return errorJson(`A ${type.toUpperCase()} master was not included with this purchase.`,404);
    const signed = await fetch(`${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1/object/sign/beat-masters/${path.split('/').map(encodeURIComponent).join('/')}`,{
      method:'POST',headers:userRequestHeaders(env,user),body:JSON.stringify({expiresIn:120})
    });
    const raw = await signed.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch (parseError) {
      console.warn('[WEMABEATZ] Supabase Storage returned an invalid signed-download response:', {
        status:signed.status,
        message:parseError instanceof Error ? parseError.message : 'Invalid JSON'
      });
    }
    if (!signed.ok || !data?.signedURL) {
      console.error('[WEMABEATZ] Buyer-authorized download signing failed:', {
        status:signed.status,
        message:typeof data?.message === 'string' ? data.message.slice(0,240) : 'No signed URL returned'
      });
      return errorJson('Secure download could not be prepared. Please try again or contact WEMABEATZ support.',502);
    }
    const target = data.signedURL.startsWith('http') ? data.signedURL : `${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1${data.signedURL}`;
    return Response.json({signed_url:target,expires_in:120},{headers:{'cache-control':'no-store'}});
  } catch(error) {
    console.error('[WEMABEATZ] Buyer-authorized download failed:', {
      status:Number(error?.status)||null,
      message:error instanceof Error ? error.message : 'Unknown download error'
    });
    const status = Number(error?.status) || 500;
    const message = status === 401
      ? 'Sign in to download your purchased files.'
      : status === 403
        ? 'This download is not available for your account.'
        : status === 404
          ? 'The purchased audio file is unavailable.'
          : 'Secure download could not be prepared. Please try again or contact WEMABEATZ support.';
    return errorJson(message,status);
  }
}
