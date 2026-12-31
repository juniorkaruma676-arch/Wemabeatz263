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
      sbRest(env, 'beats?status=eq.published&select=id,title,slug,featured_artist,producer,genre,bpm,musical_key,description,cover_url,preview_url,youtube_video_id,status,is_featured,bulk_eligible,play_count,like_count,published_at,created_at,beat_licenses(id,license_code,price_cents,is_active,license_templates(code,name,description,terms,version,is_active))&order=published_at.desc.nullslast', {}, env.SUPABASE_ANON_KEY),
      sbRest(env, 'youtube_imports?privacy_status=eq.public&select=video_id,title,description,thumbnail_url,published_at,view_count,like_count,comment_count,trending_score,video_url&order=published_at.desc&limit=1000', {}, env.SUPABASE_ANON_KEY),
      sbRest(env, 'license_templates?is_active=eq.true&select=code,name,description,terms,price_cents,version,is_exclusive,is_active&order=price_cents.asc.nullslast', {}, env.SUPABASE_ANON_KEY)
    ]);

    // The legacy Supabase relations still provide the public beat/YouTube catalogue.
    // Current per-beat commercial offers and terms are authoritative in D1.
    let offersByBeat = new Map();
    if (env.DB) {
      const offerResult = await env.DB.prepare(
        `SELECT id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,
                terms_version,terms_text,formats_json,permissions_json,royalties_json,
                restrictions_json
           FROM beat_licence_offers
          WHERE is_active=1
          ORDER BY tier_code`
      ).all();
      offersByBeat = new Map();
      for (const offer of offerResult.results || []) {
        if (!offersByBeat.has(offer.beat_id)) offersByBeat.set(offer.beat_id, []);
        offersByBeat.get(offer.beat_id).push({
          id: offer.id,
          code: offer.tier_code,
          name: offer.name,
          description: offer.is_quote_only ? 'Quote required' : (offer.tier_code + ' licence'),
          terms: offer.terms_text,
          terms_version: offer.terms_version,
          price_cents: offer.price_cents,
          currency: offer.currency || 'USD',
          is_quote_only: Boolean(offer.is_quote_only),
          is_active: Boolean(offer.is_active),
          formats: JSON.parse(offer.formats_json || '[]'),
          permissions: JSON.parse(offer.permissions_json || '{}'),
          royalties: JSON.parse(offer.royalties_json || '{}'),
          restrictions: JSON.parse(offer.restrictions_json || '{}')
        });
      }
    }

    const saleabilityRows = await sbRest(
      env,
      'rpc/get_public_beat_saleability',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ p_beat_ids: (beats || []).map(beat => beat.id) })
      },
      env.SUPABASE_ANON_KEY
    );
    const saleabilityById = new Map((saleabilityRows || []).map(row => [row.beat_id, row]));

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

    const normalized = (beats || []).map((beat) => {
      const legacyOffers = (beat.beat_licenses || [])
        .filter((x) => x.is_active && x.license_templates?.is_active)
        .map((x) => ({
          id: x.id,
          code: x.license_code,
          name: x.license_templates.name,
          description: x.license_templates.description,
          terms: x.license_templates.terms,
          price_cents: x.price_cents,
          terms_version: x.license_templates.version,
          currency: 'USD',
          is_quote_only: x.license_code === 'exclusive',
          is_active: Boolean(x.is_active),
          formats: x.license_code === 'basic' ? ['mp3'] : ['mp3','wav'],
          permissions: {},
          royalties: {},
          restrictions: {}
        }));
      const licenses = offersByBeat.has(beat.id) ? offersByBeat.get(beat.id) : legacyOffers;
      const purchasablePrices = licenses.filter(offer => offer.is_active && !offer.is_quote_only && Number.isInteger(Number(offer.price_cents)));
      return {
        ...beat,
        licenses,
        min_price_cents: purchasablePrices.reduce((min,offer) => min == null ? offer.price_cents : Math.min(min,offer.price_cents), null),
        purchasable_basic: saleabilityById.get(beat.id)?.purchasable_basic === true,
        purchasable_premium: saleabilityById.get(beat.id)?.purchasable_premium === true,
        available_licence_tiers: licenses.map(offer => offer.code)
      };
    });
    return json({ status: 'ready', beats: normalized, license_templates: licenseTemplates || [], youtube, generated_at: new Date().toISOString() }, 200, {
      'cache-control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300'
    });
  } catch (error) {
    const unconfigured = /configuration is incomplete/.test(error.message);
    return errorJson(unconfigured ? 'Store database is not configured yet.' : 'The catalogue is temporarily unavailable.', unconfigured ? 503 : 502);
  }
}
