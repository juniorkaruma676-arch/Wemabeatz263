import { json, errorJson, readJson } from '../_shared/http.js';
import { requireD1User } from '../_shared/d1-auth.js';

export async function onRequest({ request, env }) {
  const path = new URL(request.url).pathname;
  try {
    const user = await requireD1User(request, env);
    if (request.method === 'GET' && path === '/api/engagement') {
      const result = await env.DB.prepare(
        'SELECT beat_id,kind FROM user_beat_engagement WHERE user_id = ? ORDER BY created_at DESC'
      ).bind(user.id).all();
      const favorites = [];
      const likes = [];
      for (const row of result.results || []) {
        if (row.kind === 'favorite') favorites.push(row.beat_id);
        if (row.kind === 'like') likes.push(row.beat_id);
      }
      return json({ favorites, likes });
    }
    if (request.method === 'POST' && path === '/api/engagement') {
      const body = await readJson(request, 4000);
      const kind = String(body.kind || '');
      const beatId = String(body.beat_id || '');
      const active = body.active === true;
      if (!['favorite', 'like'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(beatId)) {
        return errorJson('Choose a valid beat and engagement action.', 400);
      }
      const beat = await env.DB.prepare(
        "SELECT id FROM beats WHERE id = ? AND status = 'published' LIMIT 1"
      ).bind(beatId).first();
      if (!beat) return errorJson('This beat is not available for engagement.', 404);
      if (active) {
        await env.DB.prepare(
          'INSERT OR IGNORE INTO user_beat_engagement(user_id,beat_id,kind) VALUES(?,?,?)'
        ).bind(user.id, beatId, kind).run();
      } else {
        await env.DB.prepare(
          'DELETE FROM user_beat_engagement WHERE user_id = ? AND beat_id = ? AND kind = ?'
        ).bind(user.id, beatId, kind).run();
      }
      return json({ ok: true, beat_id: beatId, kind, active });
    }
    return errorJson('Engagement endpoint not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Account engagement is temporarily unavailable.' : error.message, status);
  }
}
