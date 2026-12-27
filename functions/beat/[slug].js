import { sbRest } from '../_shared/supabase.js';

const escapeAttr = (value = '') => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

async function findPublishedBeat(env, reference) {
  const exact = encodeURIComponent(reference);
  const queries = [
    'beats?slug=eq.' + exact + '&status=eq.published&select=title,description,cover_url,producer,featured_artist,slug&limit=1'
  ];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)) {
    queries.push('beats?id=eq.' + exact + '&status=eq.published&select=title,description,cover_url,producer,featured_artist,slug&limit=1');
  }
  if (/^[A-Za-z0-9_-]{11}$/.test(reference)) {
    queries.push('beats?youtube_video_id=eq.' + exact + '&status=eq.published&select=title,description,cover_url,producer,featured_artist,slug&limit=1');
  }

  for (const query of queries) {
    const rows = await sbRest(env, query, {}, env.SUPABASE_ANON_KEY);
    if (rows?.[0]) return rows[0];
  }
  return null;
}

export async function onRequest(context) {
  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') || !context.env.SUPABASE_URL || !context.env.SUPABASE_ANON_KEY) {
    return response;
  }

  const reference = String(context.params.slug || '').trim();
  if (!reference || reference.length > 180) return response;

  try {
    const beat = await findPublishedBeat(context.env, reference);
    if (!beat) return response;

    const html = await response.text();
    const title = beat.title + (beat.featured_artist ? ' ft. ' + beat.featured_artist : '') + ' | WEMABEATZ';
    const description = (beat.description || (
      'Listen to and license ' + beat.title + ', an original production by ' + (beat.producer || 'Prod. WemaBeatz') + '.'
    )).slice(0,250);
    const requestUrl = new URL(context.request.url);
    const canonicalUrl = requestUrl.origin + '/beat/' + encodeURIComponent(beat.slug);
    const image = beat.cover_url || requestUrl.origin + '/assets/brand-logo.webp';
    const tags = '<title>' + escapeAttr(title) + '</title>'
      + '<meta name="description" content="' + escapeAttr(description) + '">'
      + '<link rel="canonical" href="' + escapeAttr(canonicalUrl) + '">'
      + '<meta property="og:type" content="music.song">'
      + '<meta property="og:title" content="' + escapeAttr(title) + '">'
      + '<meta property="og:description" content="' + escapeAttr(description) + '">'
      + '<meta property="og:image" content="' + escapeAttr(image) + '">'
      + '<meta property="og:url" content="' + escapeAttr(canonicalUrl) + '">'
      + '<meta name="twitter:card" content="summary_large_image">';
    const output = html.replace(/<title>[\s\S]*?<\/title>/i, tags);
    const headers = new Headers(response.headers);
    headers.set('cache-control','public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    return new Response(output, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch (error) {
    console.error('[WEMABEATZ] Beat metadata resolution failed:', {
      reference_type: /^[A-Za-z0-9_-]{11}$/.test(reference) ? 'youtube_video_id' : 'slug_or_uuid',
      message: error instanceof Error ? error.message : 'Unknown metadata lookup error'
    });
    return response;
  }
}
