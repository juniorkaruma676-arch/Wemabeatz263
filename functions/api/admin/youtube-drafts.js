import { json, errorJson } from '../../_shared/http.js';
import { requireD1Admin } from '../../_shared/d1-auth.js';

export async function onRequestGet({ request, env }) {
  try {
    await requireD1Admin(request, env);
    const result = await env.DB.prepare(
      "SELECT id,youtube_video_id,title,description,cover_url,published_at,bpm,musical_key,genre,status,created_at FROM beats WHERE youtube_video_id IS NOT NULL AND status='draft' ORDER BY created_at DESC LIMIT 100"
    ).all();
    const drafts = (result.results || []).map(row => ({
      beat_id: row.id,
      video_id: row.youtube_video_id,
      video_url: 'https://www.youtube.com/watch?v=' + row.youtube_video_id,
      clean_title: row.title,
      title: row.title,
      description: row.description,
      thumbnail_url: row.cover_url,
      bpm: row.bpm,
      musical_key: row.musical_key,
      artist_tags: [],
      genre: row.genre,
      status: row.status,
      metadata_source: 'd1_import',
      created_at: row.created_at
    }));
    return json({ drafts }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'YouTube draft queue is unavailable.' : error.message, status);
  }
}
