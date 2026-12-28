import { errorJson, requiredEnv } from '../_shared/http.js';
import { requireUser, sbRestAsUser, userRequestHeaders } from '../_shared/supabase.js';

export async function onRequestGet({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY']);
    const user = await requireUser(request,env);
    const url = new URL(request.url);
    const itemId = url.searchParams.get('order_item');
    const type = url.searchParams.get('type') || 'mp3';
    if (!itemId || !['mp3','wav','stems'].includes(type)) return errorJson('Select a valid purchased file.',400);
    const rows = await sbRestAsUser(env, 'rpc/get_approved_download_path', user, {
      method: 'POST',
      body: JSON.stringify({ p_order_item_id: itemId, p_type: type })
    });
    const item = rows?.[0];
    if (!item) return errorJson('This download is not available for your account.',403);
    const path = item.storage_path;
    if (!path) return errorJson(type === 'stems' ? 'A stems archive was not included with this Premium purchase.' : `A ${type.toUpperCase()} master was not included with this purchase.`,404);
    const bucket = type === 'stems' ? 'beat-stems' : 'beat-masters';
    const signed = await fetch(`${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1/object/sign/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,{
      method:'POST',headers:userRequestHeaders(env,user),body:JSON.stringify({expiresIn:120})
    });
    const data = await signed.json().catch(()=>({}));
    if (!signed.ok || !data.signedURL) return errorJson('Secure download could not be prepared.',502);
    const target = data.signedURL.startsWith('http') ? data.signedURL : `${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1${data.signedURL}`;
    return Response.json({signed_url:target,expires_in:120},{headers:{'cache-control':'no-store'}});
  } catch(error) { return errorJson(error.message || 'Download failed.',error.status || 500); }
}
