import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeYouTubeVideoId,
  resolveAudioPreviewUrl,
  resolveTrackSource
} from '../src/lib/player-source.js';

const VIDEO_ID = 'a1B2c3D4e5F';

test('normalizes a plain YouTube video ID', () => {
  assert.equal(normalizeYouTubeVideoId(VIDEO_ID), VIDEO_ID);
});

test('normalizes watch, short, Shorts, live, embed and no-cookie URLs', () => {
  const urls = [
    `https://www.youtube.com/watch?v=${VIDEO_ID}&list=PL123`,
    `https://youtu.be/${VIDEO_ID}?si=share-token`,
    `https://youtube.com/shorts/${VIDEO_ID}?feature=share`,
    `https://m.youtube.com/live/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}?autoplay=1`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
    `https://music.youtube.com/watch?v=${VIDEO_ID}`
  ];
  for (const url of urls) assert.equal(normalizeYouTubeVideoId(url), VIDEO_ID, url);
});


test('normalizes scheme-less YouTube host URLs', () => {
  assert.equal(normalizeYouTubeVideoId(`m.youtube.com/shorts/${VIDEO_ID}`), VIDEO_ID);
  assert.equal(normalizeYouTubeVideoId(`youtu.be/${VIDEO_ID}`), VIDEO_ID);
});

test('rejects channel links and lookalike external hosts', () => {
  assert.equal(normalizeYouTubeVideoId('https://www.youtube.com/@Prod.Wemabeatz263'), null);
  assert.equal(normalizeYouTubeVideoId(`https://youtube.com.evil.example/watch?v=${VIDEO_ID}`), null);
});

test('resolves secure direct audio preview URLs and supports relative same-origin paths', () => {
  assert.equal(
    resolveAudioPreviewUrl({ preview_url: 'https://cdn.example.com/previews/beat.mp3' }),
    'https://cdn.example.com/previews/beat.mp3'
  );
  assert.equal(
    resolveAudioPreviewUrl({ audio_preview_url: '/media/previews/beat.mp3' }, 'https://wemabeatz263.pages.dev'),
    'https://wemabeatz263.pages.dev/media/previews/beat.mp3'
  );
});

test('rejects insecure cross-origin and YouTube URLs as direct audio', () => {
  assert.equal(resolveAudioPreviewUrl({ preview_url: 'http://cdn.example.com/beat.mp3' }), null);
  assert.equal(resolveAudioPreviewUrl({ preview_url: `https://youtu.be/${VIDEO_ID}` }), null);
});

test('prefers a playable direct audio URL and retains the normalized YouTube fallback', () => {
  assert.deepEqual(
    resolveTrackSource({
      preview_url: 'https://cdn.example.com/beat.mp3',
      youtube_url: `https://youtu.be/${VIDEO_ID}`
    }),
    { type: 'audio', audioUrl: 'https://cdn.example.com/beat.mp3', videoId: VIDEO_ID }
  );
});

test('falls back to normalized YouTube URLs when no direct audio URL exists', () => {
  assert.deepEqual(
    resolveTrackSource({ video_url: `https://www.youtube.com/shorts/${VIDEO_ID}` }),
    { type: 'youtube', audioUrl: null, videoId: VIDEO_ID }
  );
});

test('resolves imported YouTube catalogue rows and yt-prefixed IDs', () => {
  assert.deepEqual(
    resolveTrackSource({ id: `yt-${VIDEO_ID}`, video_id: VIDEO_ID }),
    { type: 'youtube', audioUrl: null, videoId: VIDEO_ID }
  );
});

test('returns no source for empty or unrelated records', () => {
  assert.deepEqual(resolveTrackSource(null), { type: 'none', audioUrl: null, videoId: null });
  assert.deepEqual(resolveTrackSource({ id: 'beat-1', preview_url: 'javascript:alert(1)' }), {
    type: 'none', audioUrl: null, videoId: null
  });
});
