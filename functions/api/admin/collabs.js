import { json, errorJson, readJson } from '../../_shared/http.js';
import { requireD1Admin } from '../../_shared/d1-auth.js';

export async function onRequest({ request, env }) {
  try {
    const admin = await requireD1Admin(request, env);
    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    if (request.method === 'GET' && path === '/api/admin/collabs') {
      const result = await env.DB.prepare(
        'SELECT id,name,email,country,request_type,details,consent_accepted_at,consent_version,status,created_at FROM collaboration_requests ORDER BY created_at DESC LIMIT 100'
      ).all();
      return json({ requests: result.results || [] }, 200, { 'cache-control': 'no-store' });
    }
    const match = path.match(/^\/api\/admin\/collabs\/([0-9a-f-]{36})$/i);
    if (request.method === 'PUT' && match) {
      const body = await readJson(request, 4000);
      const status = String(body.status || '');
      if (!['new','reviewing','responded','closed'].includes(status)) return errorJson('Choose a valid enquiry status.', 400);
      const result = await env.DB.prepare('UPDATE collaboration_requests SET status=?,updated_at=? WHERE id=?')
        .bind(status, new Date().toISOString(), match[1]).run();
      if (Number(result.meta?.changes || 0) !== 1) return errorJson('Collaboration enquiry not found.', 404);
      await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), admin.id, 'collaboration.status_changed', 'collaboration_request', match[1], JSON.stringify({ status })).run();
      return json({ ok: true, status });
    }
    return errorJson('Administrator collaboration endpoint not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Administrator enquiries are temporarily unavailable.' : error.message, status);
  }
}
