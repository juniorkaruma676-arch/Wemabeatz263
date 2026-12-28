import { json, errorJson } from '../../_shared/http.js';
import { requireD1Admin } from '../../_shared/d1-auth.js';

function text(value, max, label, required = false) {
  const result = String(value ?? '').trim();
  if (required && !result) throw Object.assign(new Error(label + ' is required.'), { status: 400 });
  if (result.length > max) throw Object.assign(new Error(label + ' is too long.'), { status: 400 });
  return result;
}

function normalizeTags(value, maxItems = 6) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))]
    .slice(0, maxItems)
    .map(item => item.slice(0, 48));
}

function slugify(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'youtube-release';
}

export async function onRequestPost({ request, env }) {
  try {
    const user = await requireD1Admin(request, env);
    const body = await request.json().catch(() => ({}));
    const video = body.video || body;
    const videoId = text(video.video_id, 11, 'YouTube video ID', true);
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return errorJson('The YouTube video ID is invalid.', 400);
    const title = text(body.clean_title || video.clean_title || video.title, 120, 'Beat title', true);
    const genre = text(body.genre || video.genre || 'Traphall', 40, 'Genre', true);
    if (genre.length < 2) return errorJson('Genre must contain at least two characters.', 400);
    const bpmValue = body.bpm ?? video.bpm ?? null;
    const bpm = bpmValue === '' || bpmValue === null || bpmValue === undefined ? null : Number(bpmValue);
    if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) return errorJson('BPM must be a whole number between 40 and 240.', 400);
    const thumbnail = text(video.thumbnail_url, 2048, 'Thumbnail URL');
    if (thumbnail) {
      let parsed;
      try { parsed = new URL(thumbnail); } catch { return errorJson('Thumbnail URL is invalid.', 400); }
      if (parsed.protocol !== 'https:' || !['i.ytimg.com','img.youtube.com'].includes(parsed.hostname)) {
        return errorJson('Thumbnail must be served from YouTube artwork hosts.', 400);
      }
    }
    const existing = await env.DB.prepare('SELECT id,status FROM beats WHERE youtube_video_id=? LIMIT 1').bind(videoId).first();
    if (existing?.status === 'published') return errorJson('This YouTube video is already linked to a published store beat.', 409);
    const description = text(video.description, 5000, 'Description');
    const musicalKey = text(body.musical_key ?? video.musical_key, 20, 'Musical key') || null;
    const now = new Date().toISOString();
    if (existing) {
      await env.DB.prepare(
        'UPDATE beats SET title=?,description=?,cover_url=?,bpm=?,musical_key=?,genre=?,updated_at=? WHERE id=? AND status=?'
      ).bind(title, description, thumbnail || null, bpm, musicalKey, genre, now, existing.id, 'draft').run();
    } else {
      const id = crypto.randomUUID();
      let slug = slugify(title) + '-' + videoId.toLowerCase();
      const slugExists = await env.DB.prepare('SELECT id FROM beats WHERE slug=? LIMIT 1').bind(slug).first();
      if (slugExists) slug += '-' + id.slice(0, 8);
      await env.DB.prepare(
        'INSERT INTO beats(id,slug,youtube_video_id,title,producer,genre,bpm,musical_key,description,cover_url,status,bulk_eligible,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(id, slug, videoId, title, 'Prod.Wemabeatz', genre, bpm, musicalKey, description, thumbnail || null, 'draft', 0, now, now).run();
    }
    const saved = await env.DB.prepare('SELECT id,slug,title,status,youtube_video_id FROM beats WHERE youtube_video_id=? LIMIT 1').bind(videoId).first();
    await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), user.id, 'youtube.draft_saved', 'beat', saved.id, JSON.stringify({ video_id: videoId, title })).run();
    return json({
      ok: true,
      status: 'draft',
      video_id: videoId,
      title,
      draft: saved,
      note: 'Draft saved in D1. Attach authorised master audio and active licence records before publishing it for sale.'
    }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Could not save the YouTube draft.' : error.message, status);
  }
}
