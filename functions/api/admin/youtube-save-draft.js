import { json, errorJson } from '../../_shared/http.js';
import { requireAdmin, sbRestAsUser } from '../../_shared/supabase.js';

function text(value, max, label, required = false) {
  const result = String(value ?? '').trim();
  if (required && !result) throw new Error(label + ' is required.');
  if (result.length > max) throw new Error(label + ' is too long.');
  return result;
}

function normalizeTags(value, maxItems = 6) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))]
    .slice(0, maxItems)
    .map(item => item.slice(0, 48));
}

export async function onRequestPost({ request, env }) {
  try {
    const user = await requireAdmin(request, env);
    const body = await request.json().catch(() => ({}));
    const video = body.video || body;
    const videoId = text(video.video_id, 11, 'YouTube video ID', true);
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return errorJson('The YouTube video ID is invalid.', 400);

    const existing = await sbRestAsUser(
      env,
      'youtube_store_queue?video_id=eq.' + encodeURIComponent(videoId) + '&select=status&limit=1',
      user
    );
    if (existing?.[0]?.status === 'published') {
      return errorJson('This YouTube video is already linked to a published store beat.', 409);
    }

    const title = text(body.clean_title || video.clean_title || video.title, 120, 'Beat title', true);
    const genre = text(body.genre || video.genre || 'Traphall', 40, 'Genre', true);
    if (genre.length < 2) return errorJson('Genre must contain at least two characters.', 400);

    const bpmValue = body.bpm ?? video.bpm ?? null;
    const bpm = bpmValue === '' || bpmValue === null || bpmValue === undefined ? null : Number(bpmValue);
    if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) {
      return errorJson('BPM must be a whole number between 40 and 240.', 400);
    }

    const thumbnail = text(video.thumbnail_url, 2048, 'Thumbnail URL');
    if (thumbnail) {
      let parsed;
      try { parsed = new URL(thumbnail); } catch { return errorJson('Thumbnail URL is invalid.', 400); }
      if (parsed.protocol !== 'https:' || !['i.ytimg.com','img.youtube.com'].includes(parsed.hostname)) {
        return errorJson('Thumbnail must be served from YouTube artwork hosts.', 400);
      }
    }

    const payload = {
      video_id: videoId,
      video_url: 'https://www.youtube.com/watch?v=' + videoId,
      title: text(video.title, 300, 'Original video title', true),
      clean_title: title,
      description: text(video.description, 5000, 'Description'),
      thumbnail_url: thumbnail || null,
      published_at: video.published_at || null,
      duration_iso: text(video.duration_iso, 32, 'Video duration') || null,
      duration_seconds: video.duration_seconds === null || video.duration_seconds === undefined
        ? null : Number(video.duration_seconds),
      bpm,
      musical_key: text(body.musical_key ?? video.musical_key, 20, 'Musical key') || null,
      artist_tags: normalizeTags(body.artist_tags ?? video.artist_tags),
      genre,
      mood_tags: normalizeTags(body.mood_tags),
      metadata_source: ['youtube_data_api','youtube_imports','youtube_oembed'].includes(video.metadata_source)
        ? video.metadata_source : 'youtube_oembed',
      raw_metadata: {
        view_count: Number(video.view_count || 0),
        like_count: Number(video.like_count || 0),
        metadata_source: video.metadata_source || 'youtube_oembed'
      },
      status: 'draft',
      beat_id: null,
      created_by: user.id,
      reviewed_at: null
    };

    const result = await sbRestAsUser(
      env,
      'youtube_store_queue?on_conflict=video_id',
      user,
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(payload)
      }
    );

    return json({
      ok: true,
      status: 'draft',
      video_id: videoId,
      title,
      draft: result?.[0] || null,
      note: 'Draft saved. Supply authorised master audio and active licence records before publishing it for sale.'
    }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    return errorJson(error.message || 'Could not save the YouTube draft.', error.status || 500);
  }
}
