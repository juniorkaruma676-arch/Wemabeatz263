import { json, errorJson, requiredEnv } from '../../_shared/http.js';
import { requireAdmin } from '../../_shared/supabase.js';

function resolveSyncEndpoint(env) {
  const rawUrl = String(env.YOUTUBE_SYNC_URL || '').trim();
  if (!rawUrl) throw new Error('YOUTUBE_SYNC_URL is not configured in the Cloudflare Pages environment.');
  const secret = env.YOUTUBE_SYNC_SECRET || env.SYNC_SECRET;
  if (!secret) throw new Error('YOUTUBE_SYNC_SECRET (or the existing server-side SYNC_SECRET binding) is missing.');
  let url;
  try { url = new URL(rawUrl); }
  catch { throw new Error('YOUTUBE_SYNC_URL is not a valid URL.'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.username || url.password) {
    throw new Error('YOUTUBE_SYNC_URL must be an HTTPS Cloudflare Workers endpoint.');
  }
  return { url: url.toString(), secret };
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAdmin(request,env);
    requiredEnv(env,['SUPABASE_URL','SUPABASE_ANON_KEY']);
    const endpoint = resolveSyncEndpoint(env);
    const response = await fetch(endpoint.url,{
      method:'POST',
      headers:{
        'x-sync-secret':endpoint.secret,
        'content-type':'application/json'
      },
      body:'{}',
      signal:AbortSignal.timeout(20000)
    });
    const result = await response.json().catch(error=>{
      console.warn('[WEMABEATZ] YouTube sync worker returned non-JSON data:',error.message);
      return null;
    });
    if (!response.ok) {
      const status = response.status === 403 ? 502 : response.status >= 500 ? 502 : response.status;
      return errorJson(result?.error || 'YouTube sync service could not complete the request. Check its Worker configuration and retry.',status);
    }
    if (!result || result.ok !== true) return errorJson('YouTube sync returned an incomplete response. Check Worker logs before retrying.',502);
    return json(result);
  } catch(error) {
    console.error('[WEMABEATZ] Admin YouTube sync failed:',{
      message:error instanceof Error?error.message:'Unknown sync error',
      status:error?.status||null
    });
    return errorJson(error.message || 'YouTube sync unavailable.',error.status || 500);
  }
}
