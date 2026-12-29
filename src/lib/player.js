import { time as formatTime } from './format.js';
import { resolveTrackSource } from './player-source.js';

let audio;
let current = null;
let queue = [];
let queueIndex = 0;
let onChange = () => {};
let requestSequence = 0;
let lastVolume = 0.8;
let startupTimer = null;

function engine() {
  return window.WemaUnifiedPlayer || null;
}

function ensureAudio() {
  if (audio) return audio;
  audio = document.createElement('audio');
  audio.preload = 'metadata';
  audio.hidden = true;
  audio.dataset.wemaPlayerAudio = 'true';
  audio.setAttribute('aria-label', 'WEMABEATZ audio preview');
  audio.volume = lastVolume;
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('loadedmetadata', updateProgress);
  audio.addEventListener('durationchange', updateProgress);
  audio.addEventListener('ended', () => next());
  audio.addEventListener('error', () => {
    const sequence = Number(audio.dataset.wemaPlaySequence || 0);
    if (!sequence || sequence !== requestSequence || !current || current.source !== 'audio') return;
    handleAudioFailure(sequence, new Error('The direct audio preview could not be loaded.'));
  });
  document.body.append(audio);
  return audio;
}

function emitChange() {
  if (current) current = { ...current };
  onChange(current);
  updateProgress();
}

function updateProgress() {
  const a = audio;
  if (!a || !current || current.source !== 'audio') return;
  const progress = document.getElementById('player-seek');
  const elapsed = document.getElementById('player-current-time');
  const total = document.getElementById('player-total-time');
  if (progress && Number.isFinite(a.duration) && a.duration > 0) {
    progress.value = String((a.currentTime / a.duration) * 100);
  }
  if (elapsed) elapsed.textContent = formatTime(a.currentTime);
  if (total) total.textContent = formatTime(a.duration);
}

function validQueueItem(track) {
  return resolveTrackSource(track, location.origin).type !== 'none';
}

function findPlayableIndex(start, direction) {
  if (!queue.length) return -1;
  for (let offset = 1; offset < queue.length; offset += 1) {
    const index = (start + direction * offset + queue.length * 2) % queue.length;
    if (validQueueItem(queue[index])) return index;
  }
  return -1;
}

export function setQueue(items, selected = 0, callback = () => {}) {
  queue = Array.isArray(items) ? items : [];
  queueIndex = queue.length ? Math.max(0, Math.min(Number(selected) || 0, queue.length - 1)) : 0;
  onChange = typeof callback === 'function' ? callback : () => {};
}

function mediaSessionFor(track) {
  if (!('mediaSession' in navigator) || !('MediaMetadata' in window)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'WEMABEATZ',
      artist: track.producer || 'Prod. WemaBeatz',
      album: 'WEMABEATZ',
      artwork: [{
        src: track.cover_url || track.thumbnail_url || '/assets/brand-logo.webp',
        sizes: '512x512',
        type: 'image/webp'
      }]
    });
    navigator.mediaSession.setActionHandler('play', resumeTrack);
    navigator.mediaSession.setActionHandler('pause', pauseTrack);
    navigator.mediaSession.setActionHandler('previoustrack', previous);
    navigator.mediaSession.setActionHandler('nexttrack', next);
  } catch (error) {
    console.warn('[WEMABEATZ] Media session controls unavailable:', error);
  }
}

function setError(message, sequence = requestSequence) {
  if (sequence !== requestSequence || !current) return;
  current.playing = false;
  current.loading = false;
  current.error = message;
  emitChange();
}

function clearAudioSource() {
  const a = ensureAudio();
  a.dataset.wemaPlaySequence = '';
  a.pause();
  a.removeAttribute('src');
  a.load();
}

function clearStartupTimer() {
  if (startupTimer !== null) {
    window.clearTimeout(startupTimer);
    startupTimer = null;
  }
}

function handleAudioFailure(sequence, error) {
  if (sequence !== requestSequence || !current || current.source !== 'audio') return;
  const name = String(error && error.name || '');
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    setError('Your browser blocked automatic playback. Tap Play again to start the audio preview.', sequence);
    return;
  }

  const videoId = current.youtube_video_id;
  if (videoId && current.audioFallbackAttempted !== true) {
    current.audioFallbackAttempted = true;
    current.error = 'The audio preview is unavailable. Switching to the official YouTube preview…';
    current.loading = true;
    emitChange();
    startYouTube(current, videoId, sequence);
    return;
  }

  setError('The audio preview is unavailable. Open the WEMABEATZ channel or try another beat.', sequence);
}

function startAudio(track, audioUrl, videoId, sequence) {
  const a = ensureAudio();
  a.dataset.wemaPlaySequence = String(sequence);
  const player = engine();

  current = {
    ...track,
    youtube_video_id: videoId || track.youtube_video_id || null,
    source: 'audio',
    audio_url: audioUrl,
    playing: false,
    loading: true,
    error: null,
    audioFallbackAttempted: false
  };
  emitChange();

  // prepareTrack performs its teardown synchronously before returning its promise.
  // Calling play() in this same click task preserves the browser's user activation.
  let preparation;
  try {
    preparation = player?.prepareTrack(String(track.id), videoId, 'song');
    a.src = audioUrl;
    a.load();
    const playback = a.play();
    Promise.resolve(preparation).catch(error => {
      console.warn('[WEMABEATZ] Player source preparation failed:', error);
    });
    Promise.resolve(playback).then(() => {
      if (sequence !== requestSequence || !current) return;
      current.playing = !a.paused;
      current.loading = false;
      current.error = null;
      emitChange();
    }).catch(error => handleAudioFailure(sequence, error));
  } catch (error) {
    handleAudioFailure(sequence, error);
  }
}

async function startYouTube(track, videoId, sequence) {
  const player = engine();
  if (!videoId) {
    setError('No playable preview is available for this track. Open the WEMABEATZ YouTube channel or skip to another beat.', sequence);
    return;
  }
  current = {
    ...track,
    youtube_video_id: videoId,
    source: 'youtube',
    playing: false,
    loading: true,
    error: null
  };
  emitChange();
  window.dispatchEvent(new CustomEvent('wema:player-open-expanded'));

  if (!player) {
    setError('The video player is still starting. Tap Play again, or open the official channel.', sequence);
    return;
  }

  clearStartupTimer();
  startupTimer = window.setTimeout(() => {
    if (sequence === requestSequence && current?.source === 'youtube' && current.loading) {
      setError('The YouTube preview is taking too long to load. Open the official channel or try another beat.', sequence);
    }
  }, 18000);
  try {
    await player.prepareTrack(String(track.id), videoId, 'video');
    if (sequence !== requestSequence || !current) return;
  } catch (error) {
    if (sequence !== requestSequence) return;
    const message = error instanceof Error ? error.message : 'The YouTube preview could not be loaded.';
    setError(message + ' Open the WEMABEATZ channel or choose another beat.', sequence);
  }
}

export function playTrack(track) {
  if (!track) return Promise.resolve();
  requestSequence += 1;
  clearStartupTimer();
  const sequence = requestSequence;
  const resolved = resolveTrackSource(track, location.origin);
  const normalizedTrack = {
    ...track,
    youtube_video_id: resolved.videoId || track.youtube_video_id || null
  };

  clearAudioSource();
  current = {
    ...normalizedTrack,
    source: resolved.type,
    playing: false,
    loading: false,
    error: null
  };

  mediaSessionFor(normalizedTrack);

  if (resolved.type === 'audio' && resolved.audioUrl) {
    startAudio(normalizedTrack, resolved.audioUrl, resolved.videoId, sequence);
    return Promise.resolve();
  }

  if (resolved.type === 'youtube' && resolved.videoId) {
    return startYouTube(normalizedTrack, resolved.videoId, sequence);
  }

  const player = engine();
  try {
    const preparation = player?.prepareTrack(String(track.id), null, 'none');
    Promise.resolve(preparation).catch(error => {
      console.warn('[WEMABEATZ] Player reset failed:', error);
    });
  } catch (error) {
    console.warn('[WEMABEATZ] Player reset failed:', error);
  }
  current.source = 'none';
  current.loading = false;
  current.error = 'This beat has no usable audio preview or YouTube video. Open the WEMABEATZ channel or skip to the next playable beat.';
  emitChange();
  return Promise.resolve();
}

export async function pauseTrack() {
  if (!current) return;
  if (current.source === 'youtube') {
    engine()?.pauseVideo();
  } else if (current.source === 'audio') {
    ensureAudio().pause();
  }
  current.playing = false;
  emitChange();
}

export async function resumeTrack() {
  if (!current) return;
  if (current.source === 'youtube') {
    try {
      await engine()?.resumeVideo();
    } catch (error) {
      setError('Tap the video player to resume playback. Your browser blocked automatic playback.');
      return;
    }
    current.playing = true;
    current.error = null;
    emitChange();
    return;
  }
  if (current.source === 'audio') {
    try {
      const result = ensureAudio().play();
      await result;
      current.playing = true;
      current.loading = false;
      current.error = null;
      emitChange();
    } catch (error) {
      const message = error && error.name === 'NotAllowedError'
        ? 'Your browser blocked playback. Tap Play again to allow the preview.'
        : 'The audio preview could not resume. Try Video mode or another beat.';
      setError(message);
    }
  }
}

export function seek(percent) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  if (current?.source === 'youtube') {
    engine()?.seek(value / 100);
  } else if (current?.source === 'audio' && Number.isFinite(ensureAudio().duration)) {
    ensureAudio().currentTime = ensureAudio().duration * value / 100;
  }
}

export function setVolume(value) {
  const volume = Math.max(0, Math.min(100, Number(value) || 0));
  lastVolume = volume / 100;
  if (current?.source === 'youtube') engine()?.setVolume(volume);
  else ensureAudio().volume = lastVolume;
}

export function next() {
  const index = findPlayableIndex(queueIndex, 1);
  if (index < 0) {
    if (current) setError('There are no other playable beats in this queue. Open the WEMABEATZ channel to browse more previews.');
    return Promise.resolve();
  }
  queueIndex = index;
  return playTrack(queue[index]);
}

export function previous() {
  const index = findPlayableIndex(queueIndex, -1);
  if (index < 0) {
    if (current) setError('There are no other playable beats in this queue. Open the WEMABEATZ channel to browse more previews.');
    return Promise.resolve();
  }
  queueIndex = index;
  return playTrack(queue[index]);
}

export function getCurrentTrack() {
  return current;
}

export function queueLength() {
  return queue.length;
}

export function playerTime() {
  if (current?.source === 'youtube') return engine()?.getTime() || { current: 0, duration: 0 };
  return { current: audio?.currentTime || 0, duration: audio?.duration || 0 };
}

window.addEventListener('wema:player-ready', event => {
  if (!current || current.source !== 'youtube') return;
  const readyId = String(event.detail?.videoId || '');
  if (readyId && readyId !== current.youtube_video_id) return;
  clearStartupTimer();
  current.loading = false;
  current.error = null;
  emitChange();
});

window.addEventListener('wema:player-mode', event => {
  if (!current) return;
  const requested = event.detail?.source || (event.detail?.mode === 'video' ? 'youtube' : null);
  if (requested === 'youtube' && current.youtube_video_id) {
    current = {
      ...current,
      source: 'youtube',
      loading: event.detail?.mode === 'video' ? true : current.loading,
      error: null
    };
  } else if (requested === 'audio' && current.audio_url) {
    current = { ...current, source: 'audio', loading: false, error: null };
  }
  emitChange();
});

window.addEventListener('wema:player-state', event => {
  if (!current) return;
  const source = event.detail?.source || (event.detail?.mode === 'video' ? 'youtube' : 'audio');
  if (source === 'youtube' && current.youtube_video_id) current.source = 'youtube';
  if (source === 'audio' && current.audio_url) current.source = 'audio';
  current = {
    ...current,
    playing: Boolean(event.detail?.playing),
    loading: false,
    error: event.detail?.playing ? null : current.error
  };
  emitChange();
});

window.addEventListener('wema:player-error', event => {
  if (!current || current.source !== 'youtube') return;
  const failedId = String(event.detail?.videoId || '');
  if (failedId && failedId !== current.youtube_video_id) return;
  const message = String(event.detail?.message || 'YouTube could not play this preview.');
  setError(message + ' Open the WEMABEATZ channel or skip to another playable beat.');
});

window.addEventListener('wema:player-autoplay-blocked', event => {
  if (!current || current.source !== 'youtube') return;
  const blockedId = String(event.detail?.videoId || '');
  if (blockedId && blockedId !== current.youtube_video_id) return;
  current.playing = false;
  current.loading = false;
  current.error = 'Your browser blocked automatic video playback. Tap Play in the YouTube player to start this preview.';
  emitChange();
});

window.addEventListener('wema:player-stop', () => {
  requestSequence += 1;
  clearStartupTimer();
  current = null;
  queue = [];
  queueIndex = 0;
  onChange(null);
});
