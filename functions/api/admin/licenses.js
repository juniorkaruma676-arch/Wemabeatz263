import { json, errorJson } from '../../_shared/http.js';
import { requireD1Admin } from '../../_shared/d1-auth.js';

export async function onRequestGet({ request, env }) {
  try {
    await requireD1Admin(request, env);
    const result = await env.DB.prepare(
      "SELECT license_code AS code,license_name AS name,MIN(price_cents) AS price_cents,MAX(terms_version) AS version,MIN(terms_text) AS terms,MAX(is_active) AS is_active,COUNT(*) AS beat_count FROM beat_licenses GROUP BY license_code,license_name ORDER BY price_cents"
    ).all();
    return json({ licenses: (result.results || []).map(row => ({ ...row, is_active: Boolean(row.is_active) })) }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Licence information is temporarily unavailable.' : error.message, status);
  }
}
