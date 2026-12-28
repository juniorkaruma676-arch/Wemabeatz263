import { json, errorJson, requiredEnv } from '../_shared/http.js';
import { sbRest } from '../_shared/supabase.js';

function decodeXml(value) {
  return String(value || '')
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/i, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, number) => {
      try { return String.fromCodePoint(parseInt(number, 10)); } catch { return ''; }
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function xmlTag(entry, name) {
  const safeName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = entry.match(new RegExp('<' + safeName + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + safeName + '>', 'i'));
  if (!match) return '';
  const content = match[1]
    .replaceAll('<![CDATA[', '')
    .replaceAll(']]>', '')
    .replace(/<[^>]+>/g, '')
    .trim();
  return decodeXml(content);
}

function xmlThumbnailUrl(entry) {
  const tag = entry.match(/<media:thumbnail\b([^>]*)>/i);
  if (!tag) return '';
  const attribute = tag[1].match(/\burl\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  return attribute ? decodeXml(attribute[1] || attribute[2] || '') : '';
}

/**
 * Convert the public YouTube Atom feed to the same safe shape used by
 * youtube_imports. RSS-only items are previews; they do not have licences,
 * prices or downloadable master files.
 */
const PUBLIC_PREVIEW_DESCRIPTION = 'Official video preview. Check this page for WEMABEATZ availability, licence pricing and terms.';

function normalizeCandidate(value) {
  return String(value || '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’|~:–—-]+|[\s"'“”‘’|~:–—-]+$/g, '')
    .replace(/\s+#\S+(?:\s+#\S+)*$/g, '')
    .replace(/\s+(?:19|20)\d{2}\s*$/g, '')
    .trim();
}

function isBoilerplateTitle(value) {
  const text = String(value || '').trim();
  return !text ||
    /^(?:free|download|official|instrumental|dancehall(?:\s+riddim)?(?:\s+instrumental)?|trap(?:\s+dancehall)?(?:\s+riddim)?(?:\s+instrumental)?|(?:[a-z0-9_.-]+\s+)?type\s*beat|prod\.?\s*wemabeatz|prod\.?\s*[a-z0-9_.-]+)$/i.test(text) ||
    /\b(?:type\s*beat|instrumental|riddim)\b/i.test(text) ||
    /^(?:19|20)\d{2}$/.test(text);
}

/**
 * Extract a distinct release name from WemaBeatz-style YouTube titles.
 * It deliberately does not read the description: raw YouTube descriptions
 * can contain unrelated links, personal contact details and SEO keyword spam.
 */
export function cleanPublicBeatTitle(rawTitle) {
  const original = String(rawTitle || '').replace(/\s*\|\s*/g, ' | ').replace(/\s+/g, ' ').trim();
  if (!original) return 'WEMABEATZ Production';

  const quoted = original.match(/["“]([^"”]{2,90})["”]/);
  if (quoted) {
    const candidate = normalizeCandidate(quoted[1]);
    if (!isBoilerplateTitle(candidate)) return candidate.slice(0, 120);
  }

  const brackets = [...original.matchAll(/\[([^\]]{2,90})\]/g)]
    .map(match => normalizeCandidate(match[1]))
    .filter(candidate => !/^(?:free|download|official|19\d{2}|20\d{2}|flmobile)$/i.test(candidate) && !isBoilerplateTitle(candidate));
  if (brackets.length) return brackets[brackets.length - 1].slice(0, 120);

  const pipeParts = original.split('|').map(normalizeCandidate).filter(Boolean);
  for (let index = pipeParts.length - 1; index >= 0; index -= 1) {
    const candidate = pipeParts[index]
      .replace(/\b(?:19|20)\d{2}\b/g, ' ')
      .replace(/\b(?:skippa|valiant|alkaline|type)\s+type\s*beat\b/ig, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!isBoilerplateTitle(candidate)) return candidate.slice(0, 120);
  }

  const tildeParts = original.split(/\s+(?:~|–|—|:)\s+/).map(normalizeCandidate);
  if (tildeParts.length > 1) {
    for (let index = tildeParts.length - 1; index >= 1; index -= 1) {
      const candidate = tildeParts[index];
      if (!isBoilerplateTitle(candidate)) return candidate.slice(0, 120);
    }
  }

  const withoutPrefix = original
    .replace(/^\s*\[(?:free|download|official)[^\]]*\]\s*/i, '')
    .replace(/\b(?:free|download)\b/ig, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\s*#\S+/g, ' ')
    .replace(/\s*\|\s*.*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleaned = normalizeCandidate(withoutPrefix);
  return cleaned.slice(0, 120) || 'WEMABEATZ Production';
}

export function resolvePublicBeatTitle(beat, sourceVideo) {
  const sourceType = String(beat?.source_type || '').toLowerCase();
  const isYouTubeSynced = sourceType === 'youtube' || sourceType === 'hybrid' || (!sourceType && Boolean(beat?.youtube_video_id));
  if (!isYouTubeSynced) return String(beat?.title || 'Untitled beat');
  return cleanPublicBeatTitle(sourceVideo?.title || beat?.title);
}

export function sanitizePublicYouTubeVideo(video) {
  return {
    ...video,
    title: cleanPublicBeatTitle(video?.title),
    description: PUBLIC_PREVIEW_DESCRIPTION
  };
}

export function parseYouTubeAtomFeed(xml) {
  const entries = String(xml || '').match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  const videos = [];
  for (const entry of entries) {
    const videoId = xmlTag(entry, 'yt:videoId');
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) continue;
    const title = xmlTag(entry, 'title') || 'WEMABEATZ YouTube upload';
    const published = xmlTag(entry, 'published') || null;
    const description = xmlTag(entry, 'media:description').slice(0, 5000);
    const thumbnail = xmlThumbnailUrl(entry) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    videos.push({
      video_id: videoId,
      title,
      description,
      thumbnail_url: thumbnail,
      published_at: published,
      view_count: 0,
      like_count: 0,
      comment_count: 0,
      trending_score: 0,
      video_url: `https://www.youtube.com/watch?v=${videoId}`,
      privacy_status: 'public',
      source: 'youtube'
    });
  }
  return videos.slice(0, 15);
}

async function fetchPublicChannelFeed(handle) {
  const channelHandle = String(handle || 'prod.wemabeatz263').trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9._-]{3,60}$/.test(channelHandle)) return [];
  const headers = {
    'user-agent': 'Mozilla/5.0 (compatible; WEMABEATZCatalogue/1.0)',
    'accept-language': 'en-US,en;q=0.8'
  };
  try {
    const channelResponse = await fetch(`https://www.youtube.com/@${encodeURIComponent(channelHandle)}/videos`, {
      headers,
      cf: { cacheTtl: 1800, cacheEverything: true }
    });
    if (!channelResponse.ok) return [];
    const page = await channelResponse.text();
    const channelId =
      page.match(/<meta\s+itemprop=["']channelId["']\s+content=["'](UC[A-Za-z0-9_-]{20,})["']/i)?.[1] ||
      page.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/)?.[1] ||
      page.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/)?.[1] ||
      page.match(/"browseId"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/)?.[1];
    if (!channelId) return [];

    const feedResponse = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
      headers: { ...headers, accept: 'application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.8' },
      cf: { cacheTtl: 300, cacheEverything: true }
    });
    if (!feedResponse.ok) return [];
    return parseYouTubeAtomFeed(await feedResponse.text());
  } catch (error) {
    console.warn('[WEMABEATZ] Public YouTube feed fallback unavailable:', error?.message || error);
    return [];
  }
}

export async function onRequestGet({ env }) {
  try {
    requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
    const [beats, databaseVideos, licenseTemplates] = await Promise.all([
      sbRest(env, 'beats?status=eq.published&select=id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,youtube_video_id,source_type,status,is_featured,play_count,like_count,published_at,created_at,beat_licenses(id,license_code,price_cents,is_active,license_templates(code,name,description,terms,version,is_active))&order=published_at.desc.nullslast', {}, env.SUPABASE_ANON_KEY),
      sbRest(env, 'youtube_imports?privacy_status=eq.public&select=video_id,title,description,thumbnail_url,published_at,view_count,like_count,comment_count,trending_score,video_url&order=published_at.desc&limit=1000', {}, env.SUPABASE_ANON_KEY),
      sbRest(env, 'license_templates?is_active=eq.true&select=code,name,description,terms,price_cents,version,is_exclusive,is_active&order=price_cents.asc.nullslast', {}, env.SUPABASE_ANON_KEY)
    ]);

    // YouTube RSS makes public channel uploads discoverable even before the
    // scheduled statistics-sync Worker is configured. Never invent catalogue
    // records: every fallback row comes from the channel's public Atom feed.
    const feedVideos = await fetchPublicChannelFeed(env.YOUTUBE_CHANNEL_HANDLE || 'prod.wemabeatz263');
    const knownVideoIds = new Set((databaseVideos || []).map(video => video.video_id));
    const candidateVideoIds = [...new Set([
      ...(databaseVideos || []).map(video => video.video_id),
      ...feedVideos.map(video => video.video_id)
    ].filter(Boolean))];
    const visibleVideoRows = await sbRest(
      env,
      'rpc/filter_public_youtube_video_ids',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ p_video_ids: candidateVideoIds })
      },
      env.SUPABASE_ANON_KEY
    );
    const visibleVideoIds = new Set((visibleVideoRows || []).map(row => row.video_id));
    const visibleDatabaseVideos = (databaseVideos || []).filter(video => visibleVideoIds.has(video.video_id));
    const youtube = [
      ...visibleDatabaseVideos,
      ...feedVideos.filter(video => !knownVideoIds.has(video.video_id) && visibleVideoIds.has(video.video_id))
    ].sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));

    const videoById = new Map(youtube.map(video => [video.video_id, video]));
    const normalized = (beats || []).map((beat) => {
      const { source_type: internalSourceType, ...publicBeat } = beat;
      const sourceVideo = beat.youtube_video_id ? videoById.get(beat.youtube_video_id) : null;
      const titleBeat = { ...publicBeat, source_type: internalSourceType };
      return {
        ...publicBeat,
        title: resolvePublicBeatTitle(titleBeat, sourceVideo),
        licenses: (beat.beat_licenses || []).filter((x) => x.is_active && x.license_templates?.is_active).map((x) => ({
          id: x.id,
          code: x.license_code,
          name: x.license_templates.name,
          description: x.license_templates.description,
          terms: x.license_templates.terms,
          price_cents: x.price_cents,
          terms_version: x.license_templates.version
        })),
        min_price_cents: (beat.beat_licenses || []).filter((x) => x.is_active && x.license_templates?.is_active).reduce((min,x) => min == null ? x.price_cents : Math.min(min,x.price_cents), null)
      };
    });
    const safeYouTube = youtube.map(sanitizePublicYouTubeVideo);
    return json({ status: 'ready', beats: normalized, license_templates: licenseTemplates || [], youtube: safeYouTube, generated_at: new Date().toISOString() }, 200, {
      'cache-control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300'
    });
  } catch (error) {
    const unconfigured = /configuration is incomplete/.test(error.message);
    return errorJson(unconfigured ? 'Store database is not configured yet.' : 'The catalogue is temporarily unavailable.', unconfigured ? 503 : 502);
  }
}
