import { json, errorJson } from '../../_shared/http.js';
import { requireAdmin, sbRestAsUser } from '../../_shared/supabase.js';

export function extractVideoId(input) {
  const raw = String(input || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Paste a valid YouTube video URL or 11-character video ID.');
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const allowed = ['youtube.com','m.youtube.com','music.youtube.com','youtu.be','youtube-nocookie.com'];
  if (!allowed.includes(host)) throw new Error('Only YouTube video links are supported.');

  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
  else if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
  else {
    const parts = url.pathname.split('/').filter(Boolean);
    if (['shorts','embed','live','v'].includes(parts[0])) id = parts[1] || '';
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
    throw new Error('That YouTube link does not contain a valid video ID.');
  }
  return id;
}

export function durationSeconds(iso) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(String(iso || ''));
  if (!match) return null;
  return Math.round((Number(match[1] || 0) * 3600) + (Number(match[2] || 0) * 60) + Number(match[3] || 0));
}

export function cleanTitle(title) {
  const original = String(title || '').trim();
  let value = original
    .replace(/\[[^\]]*(?:FREE|DOWNLOAD|TYPE\s*BEAT|202[0-9])[^\]]*\]/gi, ' ')
    .replace(/\bFREE(?:\s+FOR\s+(?:PROFIT|NON\s+PROFIT))?\b/gi, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\b[A-Z0-9_.-]+(?:\s*x\s*[A-Z0-9_.-]+)+\s+TYPE\s*BEAT\b/gi, ' ')
    .replace(/\bTYPE\s*BEAT\b/gi, ' ')
    .replace(/\bBPM\s*[:=-]?\s*\d{2,3}\b/gi, ' ')
    .replace(/\bKEY\s*[:=-]?\s*[A-G](?:#|b)?\s*(?:MAJOR|MINOR|MAJ|MIN|M)?\b/gi, ' ')
    .replace(/\s*[|•–—]\s*/g, ' ')
    .replace(/["“”']/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-_.]+|[\s\-_.]+$/g, '')
    .trim();
  return value.length >= 2 ? value : original;
}

export function parseBpm(text) {
  const source = String(text || '');
  const patterns = [
    /\bBPM\s*[:=-]?\s*(\d{2,3})\b/i,
    /\b(\d{2,3})\s*BPM\b/i
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    const value = match ? Number(match[1]) : null;
    if (value && value >= 40 && value <= 240) return value;
  }
  return null;
}

export function parseKey(text) {
  const source = String(text || '');
  const labelled = /\bKEY\s*[:=-]?\s*([A-G](?:#|b)?\s*(?:MAJOR|MINOR|MAJ|MIN|M)?)\b/i.exec(source);
  if (labelled) return labelled[1].replace(/\s+/g, ' ').trim();
  const compact = /\b([A-G](?:#|b)?m)\b/.exec(source);
  return compact ? compact[1] : null;
}

export function parseArtists(title) {
  const text = String(title || '');
  const match = /([A-Za-z0-9_.-]{2,32}(?:\s*(?:x|&|vs\.?|feat\.?)\s*[A-Za-z0-9_.-]{2,32}){1,3})\s+type\s*beat/i.exec(text);
  if (!match) return [];
  return match[1].split(/\s*(?:x|&|vs\.?|feat\.?)\s*/i)
    .map(value => value.trim())
    .filter(value => value.length >= 2 && !/^(free|official|prod)$/i.test(value))
    .slice(0, 6);
}

function chooseThumbnail(thumbnails) {
  const choices = ['maxres','standard','high','medium','default'];
  for (const key of choices) {
    const url = thumbnails?.[key]?.url;
    if (url) return url;
  }
  return null;
}

function normalizeMetadata(source, id, metadata) {
  const title = String(metadata.title || '').trim();
  if (title.length < 2) throw new Error('YouTube did not provide a usable video title.');
  const description = String(metadata.description || '').slice(0, 5000);
  const combined = title + '\n' + description;
  const publishedAt = metadata.publishedAt || null;
  const duration = metadata.duration || null;
  const thumbnail = metadata.thumbnail || null;
  const artistTags = parseArtists(title + '\n' + description);
  return {
    video_id: id,
    video_url: 'https://www.youtube.com/watch?v=' + id,
    title,
    clean_title: cleanTitle(title),
    description,
    thumbnail_url: thumbnail || ('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'),
    published_at: publishedAt,
    duration_iso: duration,
    duration_seconds: durationSeconds(duration),
    bpm: parseBpm(combined),
    musical_key: parseKey(combined),
    artist_tags: artistTags,
    genre: 'Traphall',
    metadata_source: source,
    view_count: Number(metadata.viewCount || 0),
    like_count: Number(metadata.likeCount || 0),
    raw_metadata: metadata.raw || {}
  };
}

async function fetchFromYouTubeApi(env, id) {
  const key = String(env.YOUTUBE_API_KEY || '').trim();
  if (!key) return null;
  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part','snippet,contentDetails,statistics,status');
  url.searchParams.set('id',id);
  url.searchParams.set('key',key);
  const response = await fetch(url.toString(), { headers: { accept: 'application/json' } });
  if (!response.ok) return null;
  const data = await response.json();
  const item = data.items?.[0];
  if (!item || item.status?.privacyStatus !== 'public') return null;
  return normalizeMetadata('youtube_data_api', id, {
    title: item.snippet?.title,
    description: item.snippet?.description,
    publishedAt: item.snippet?.publishedAt,
    duration: item.contentDetails?.duration,
    thumbnail: chooseThumbnail(item.snippet?.thumbnails),
    viewCount: item.statistics?.viewCount,
    likeCount: item.statistics?.likeCount,
    raw: item
  });
}

async function fetchFromImportedDatabase(env, id, user) {
  const rows = await sbRestAsUser(
    env,
    'youtube_imports?video_id=eq.' + encodeURIComponent(id) + '&privacy_status=eq.public&select=video_id,title,description,thumbnail_url,published_at,view_count,like_count,video_url&limit=1',
    user
  );
  const item = rows?.[0];
  if (!item) return null;
  return normalizeMetadata('youtube_imports', id, {
    title: item.title,
    description: item.description,
    publishedAt: item.published_at,
    thumbnail: item.thumbnail_url,
    viewCount: item.view_count,
    likeCount: item.like_count,
    raw: item
  });
}

async function fetchFromOembed(id) {
  const videoUrl = 'https://www.youtube.com/watch?v=' + id;
  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('url',videoUrl);
  endpoint.searchParams.set('format','json');
  const response = await fetch(endpoint.toString(), { headers: { accept: 'application/json' } });
  if (!response.ok) return null;
  const item = await response.json();
  return normalizeMetadata('youtube_oembed', id, {
    title: item.title,
    description: '',
    thumbnail: item.thumbnail_url,
    raw: item
  });
}

export async function onRequestPost({ request, env }) {
  try {
    const user = await requireAdmin(request, env);
    let body;
    try {
      body = await request.json();
    } catch (parseError) {
      console.warn('[WEMABEATZ] Admin YouTube lookup received invalid JSON:', parseError instanceof Error ? parseError.message : 'Invalid request body');
      return errorJson('Provide a valid request with a YouTube URL or video ID.', 400);
    }
    const id = extractVideoId(body.url || body.video_id);
    const attempts = [
      ['YouTube Data API', () => fetchFromYouTubeApi(env, id)],
      ['Saved YouTube catalogue', () => fetchFromImportedDatabase(env, id, user)],
      ['YouTube oEmbed', () => fetchFromOembed(id)]
    ];
    const failedSources = [];
    let video = null;
    for (const [source, load] of attempts) {
      if (video) break;
      try {
        video = await load();
      } catch (sourceError) {
        const message = sourceError instanceof Error ? sourceError.message : 'Unknown metadata error';
        failedSources.push(source);
        console.warn('[WEMABEATZ] ' + source + ' metadata lookup failed; trying the next source.', {
          videoId:id,
          message
        });
      }
    }
    if (!video) {
      console.error('[WEMABEATZ] No YouTube metadata source returned this public video.', {
        videoId:id,
        failedSources
      });
      return errorJson('Could not read this video from YouTube. Confirm it is public, check the YouTube API and server configuration, then retry.', 502);
    }
    return json({ video }, 200, { 'cache-control': 'no-store' });
  } catch (error) {
    return errorJson(error.message || 'Could not inspect the YouTube video.', error.status || 500);
  }
}
