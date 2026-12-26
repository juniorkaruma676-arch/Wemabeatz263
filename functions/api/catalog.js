import { json, errorJson, requiredEnv } from '../_shared/http.js';
import { sbRest } from '../_shared/supabase.js';

export async function onRequestGet({ env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
    const [beats, youtube] = await Promise.all([
      sbRest(env, 'beats?status=eq.published&select=id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,youtube_video_id,source,status,is_featured,play_count,like_count,published_at,created_at,beat_licenses(id,license_code,price_cents,is_active,license_templates(code,name,description,terms,version,is_active))&order=published_at.desc.nullslast', {}, env.SUPABASE_ANON_KEY),
      sbRest(env, 'youtube_imports?privacy_status=eq.public&select=video_id,title,description,thumbnail_url,published_at,view_count,like_count,comment_count,trending_score,video_url&order=published_at.desc&limit=100', {}, env.SUPABASE_ANON_KEY)
    ]);
    const normalized = (beats || []).map((beat) => ({
      ...beat,
      licenses: (beat.beat_licenses || []).filter((x) => x.is_active && x.license_templates?.is_active).map((x) => ({
        id: x.id,
        code: x.license_code,
        name: x.license_templates.name,
        description: x.license_templates.description,
        price_cents: x.price_cents,
        terms_version: x.license_templates.version
      })),
      min_price_cents: (beat.beat_licenses || []).filter((x) => x.is_active && x.license_templates?.is_active).reduce((min,x) => min == null ? x.price_cents : Math.min(min,x.price_cents), null)
    }));
    return json({ status: 'ready', beats: normalized, youtube: youtube || [], generated_at: new Date().toISOString() }, 200, {
      'cache-control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300'
    });
  } catch (error) {
    const unconfigured = /configuration is incomplete/.test(error.message);
    return errorJson(unconfigured ? 'Store database is not configured yet.' : 'The catalogue is temporarily unavailable.', unconfigured ? 503 : 502);
  }
}
