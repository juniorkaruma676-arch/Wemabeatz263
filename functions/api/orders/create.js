import { json, errorJson, readJson, requiredEnv } from '../../_shared/http.js';
import { requireUser } from '../../_shared/supabase.js';
export async function onRequestPost({ request, env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
    const user = await requireUser(request, env);
    const body = await readJson(request);
    if (body.accepted !== true) return errorJson('You must accept the licence and website terms.');
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) return errorJson('Select between 1 and 50 beats.');
    const payload = {
      p_items: body.items.map((item) => ({ beat_id: item.beat_id, license_id: item.license_id })),
      p_buyer_name: String(body.buyer_name || '').trim(),
      p_buyer_signature_name: String(body.buyer_signature_name || '').trim(),
      p_terms_version: String(body.terms_version || ''),
      p_bulk_pack_code: body.bulk_pack_code || null
    };
    const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/create_order`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${user.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return errorJson(data.message || 'Could not create the order. Check the selected beats and licences.', 400);
    return json(data, 201);
  } catch (error) { return errorJson(error.message || 'Could not create order.', error.status || 500); }
}
