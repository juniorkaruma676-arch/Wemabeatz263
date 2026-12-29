import { json, errorJson, readJson } from '../../_shared/http.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function onRequestPost({ request, env }) {
  try {
    const origin = request.headers.get('origin');
    if (origin && new URL(origin).origin !== new URL(request.url).origin) {
      return errorJson('Cross-origin play-count requests are not accepted.', 403);
    }
    if (!env.DB) return errorJson('Play counts are temporarily unavailable.', 503);

    const body = await readJson(request, 4000);
    const beatId = String(body.beat_id || '').trim();
    const visitorId = String(body.visitor_id || '').trim();
    if (!UUID_PATTERN.test(beatId) || !UUID_PATTERN.test(visitorId)) {
      return errorJson('Choose a valid beat and visitor identifier.', 400);
    }

    const beat = await env.DB.prepare(
      "SELECT id FROM beats WHERE id = ? AND status = 'published' LIMIT 1"
    ).bind(beatId).first();
    if (!beat) return errorJson('This beat is not available for playback.', 404);

    const now = new Date().toISOString();
    const recorded = await env.DB.prepare(
      `INSERT INTO beat_play_visitors(beat_id, visitor_id, last_played_at)
       VALUES (?, ?, ?)
       ON CONFLICT(beat_id, visitor_id) DO UPDATE
         SET last_played_at = excluded.last_played_at
         WHERE julianday(excluded.last_played_at) - julianday(beat_play_visitors.last_played_at) >= 0.25
       RETURNING beat_id`
    ).bind(beatId, visitorId, now).first();

    if (recorded) {
      await env.DB.prepare(
        "UPDATE beats SET play_count = play_count + 1, updated_at = ? WHERE id = ? AND status = 'published'"
      ).bind(now, beatId).run();
    }

    const count = await env.DB.prepare(
      'SELECT play_count FROM beats WHERE id = ? LIMIT 1'
    ).bind(beatId).first();
    return json({ ok: true, play_count: Number(count?.play_count || 0) }, 200, {
      'cache-control': 'no-store'
    });
  } catch (error) {
    console.error('[WEMABEATZ] D1 play-count request failed:', error?.message || error);
    return errorJson('The play count could not be updated right now.', 503);
  }
}
