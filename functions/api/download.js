import { errorJson, requiredEnv } from '../_shared/http.js';
import { requireUser, sbRest } from '../_shared/supabase.js';

export async function onRequestGet({ request, env }) {
  try {
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']);
    const user = await requireUser(request,env);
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
      method:'POST',headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,'content-type':'application/json'},body:JSON.stringify({expiresIn:120})
    });
    const data = await signed.json().catch(()=>({}));
    if (!signed.ok || !data.signedURL) return errorJson('Secure download could not be prepared.',502);
    const target = data.signedURL.startsWith('http') ? data.signedURL : `${env.SUPABASE_URL.replace(/\/$/,'')}/storage/v1${data.signedURL}`;
    return Response.json({signed_url:target,expires_in:120},{headers:{'cache-control':'no-store'}});
  } catch(error) { return errorJson(error.message || 'Download failed.',error.status || 500); }
}
