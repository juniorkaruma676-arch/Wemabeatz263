import { json, errorJson, requiredEnv } from '../../_shared/http.js';
import { requireAdmin } from '../../_shared/supabase.js';
export async function onRequestPost({ request, env }) {
  try {
    await requireAdmin(request,env);
    requiredEnv(env,['YOUTUBE_SYNC_URL','YOUTUBE_SYNC_SECRET']);
    const response = await fetch(env.YOUTUBE_SYNC_URL,{method:'POST',headers:{'x-sync-secret':env.YOUTUBE_SYNC_SECRET,'content-type':'application/json'},body:'{}'});
    const result = await response.json().catch(()=>({}));
    if (!response.ok) return errorJson(result.error || 'YouTube sync service failed.',502);
    return json(result);
  } catch(error) { return errorJson(error.message || 'YouTube sync unavailable.',error.status || 500); }
}
