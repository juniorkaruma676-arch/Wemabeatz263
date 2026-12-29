const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const DEFAULT_ORIGIN = 'https://wemabeatz263.pages.dev';

const AUDIO_PREVIEW_KEYS = [
  'preview_url', 'previewUrl', 'audio_preview_url', 'audioPreviewUrl',
  'preview_audio_url', 'previewAudioUrl', 'audio_url', 'audioUrl',
  'stream_url', 'streamUrl', 'sample_url', 'sampleUrl',
  'mp3_preview_url', 'mp3PreviewUrl', 'media_preview_url', 'mediaPreviewUrl',
  'preview', 'audio'
];

const YOUTUBE_SOURCE_KEYS = [
  'youtube_video_id', 'youtubeVideoId', 'video_id', 'videoId',
  'youtube_url', 'youtubeUrl', 'video_url', 'videoUrl',
  'youtube_link', 'youtubeLink', 'watch_url', 'watchUrl',
  'embed_url', 'embedUrl', 'youtube_embed_url', 'youtubeEmbedUrl',
  'source_url', 'sourceUrl', 'canonical_url', 'canonicalUrl',
  'permalink', 'url', 'preview_url', 'previewUrl'
];

function valuesFrom(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(valuesFrom);
  if (typeof value === 'object') {
    return [value.video_id, value.youtube_video_id, value.url, value.src, value.href, value.download_url]
      .flatMap(valuesFrom);
  }
  return [value];
}

function parseUrl(value, origin) {
  let raw = String(value || '').trim();
  if (!raw) return null;
  const base = origin || DEFAULT_ORIGIN;
  if (/^(?:youtu\.be|(?:(?:www|m)\.)?youtube(?:-nocookie)?\.com|music\.youtube\.com)\//i.test(raw)) {
    raw = 'https://' + raw;
  }
  try {
    const url = new URL(raw, base);
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

function isYouTubeHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  return host === 'youtu.be'
    || host === 'youtube.com'
    || host.endsWith('.youtube.com')
    || host === 'youtube-nocookie.com'
    || host.endsWith('.youtube-nocookie.com');
}

function getOrigin(origin) {
  try {
    const parsed = new URL(origin || DEFAULT_ORIGIN);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return DEFAULT_ORIGIN;
    return parsed.origin;
  } catch {
    return DEFAULT_ORIGIN;
  }
}

export function normalizeYouTubeVideoId(...candidates) {
  for (const candidate of candidates.flatMap(valuesFrom)) {
    const raw = String(candidate || '').trim();
    if (VIDEO_ID_PATTERN.test(raw)) return raw;

    const url = parseUrl(raw, DEFAULT_ORIGIN);
    if (!url || !isYouTubeHost(url.hostname)) continue;

    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    let id = '';

    if (host === 'youtu.be') {
      id = parts[0] || '';
    } else if (url.searchParams.has('v')) {
      id = url.searchParams.get('v') || '';
    } else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      id = parts[1] || '';
    }

    if (VIDEO_ID_PATTERN.test(id)) return id;
  }
  return null;
}

export function resolveAudioPreviewUrl(track, origin = DEFAULT_ORIGIN) {
  if (!track || typeof track !== 'object') return null;
  const safeOrigin = getOrigin(origin);
  const candidates = AUDIO_PREVIEW_KEYS.flatMap(key => valuesFrom(track[key]));

  for (const candidate of candidates) {
    const url = parseUrl(candidate, safeOrigin);
    if (!url || isYouTubeHost(url.hostname)) continue;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === safeOrigin)) continue;
    return url.href;
  }
  return null;
}

export function resolveTrackSource(track, origin = DEFAULT_ORIGIN) {
  if (!track || typeof track !== 'object') {
    return { type: 'none', audioUrl: null, videoId: null };
  }

  const audioUrl = resolveAudioPreviewUrl(track, origin);
  const candidates = YOUTUBE_SOURCE_KEYS.map(key => track[key]);
  if (String(track.id || '').startsWith('yt-')) {
    candidates.unshift(String(track.id).slice(3));
  }
  const videoId = normalizeYouTubeVideoId(...candidates);

  if (audioUrl) return { type: 'audio', audioUrl, videoId };
  if (videoId) return { type: 'youtube', audioUrl: null, videoId };
  return { type: 'none', audioUrl: null, videoId: null };
}
