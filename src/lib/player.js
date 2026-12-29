import { time } from './format.js';

let audio;
let current = null;
let queue = [];
let queueIndex = 0;
let onChange = () => {};

function ensureAudio() {
  if (audio) return audio;
  audio = document.createElement('audio');
  audio.preload = 'metadata';
  audio.setAttribute('aria-label', 'WEMABEATZ audio preview');
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('loadedmetadata', updateProgress);
  audio.addEventListener('ended', () => next());
  audio.addEventListener('error', () => onChange({ ...current, error: 'This preview is unavailable. Try the YouTube version or contact the producer.' }));
  document.body.append(audio);
  return audio;
}

function unifiedPlayer() { return window.WemaUnifiedPlayer || null; }

function updateProgress() {
  const a = ensureAudio();
  const progress = document.getElementById('player-seek');
  const elapsed = document.getElementById('player-current-time');
  const total = document.getElementById('player-total-time');
  if (progress && a.duration) progress.value = String((a.currentTime / a.duration) * 100);
  if (elapsed) elapsed.textContent = time(a.currentTime);
  if (total) total.textContent = time(a.duration);
}

export function setQueue(items, selected = 0, callback = () => {}) {
  queue = Array.isArray(items) ? items : [];
  queueIndex = queue.length ? Math.max(0, Math.min(selected, queue.length - 1)) : 0;
  onChange = callback;
}

export async function playTrack(track) {
  if (!track) return;
  const a = ensureAudio();
  const validYoutubeId = /^[A-Za-z0-9_-]{11}$/.test(String(track.youtube_video_id || ''));
  const safePreviewUrl = (() => {
    if (!track.preview_url) return '';
    try {
      const url = new URL(track.preview_url, location.origin);
      return ['https:', 'http:'].includes(url.protocol) && (url.protocol === 'https:' || url.origin === location.origin) ? url.href : '';
    } catch { return ''; }
  })();
  const requestedMode = current?.id === track.id ? current.source : null;
  const source = requestedMode === 'youtube' && validYoutubeId
    ? 'youtube'
    : requestedMode === 'audio' && safePreviewUrl
      ? 'audio'
      : safePreviewUrl ? 'audio' : validYoutubeId ? 'youtube' : 'none';

  if (current?.id === track.id && current?.source === source) {
    if (source === 'youtube') {
      const engine=unifiedPlayer();
      if (!engine) throw new Error('The video player is unavailable. Refresh and try again.');
      await engine.playVideo(track.youtube_video_id,track.id);
      current = { ...current, playing: true, error: null };
      onChange(current);
      return;
    }
    if (source === 'audio' && a.src) {
      try {
        await unifiedPlayer()?.prepareTrack(String(track.id),validYoutubeId?track.youtube_video_id:null,'song');
        await a.play();
        current = { ...current, source, playing: true, error: null };
      } catch {
        current = { ...current, playing: false, error: 'Tap play again to allow audio playback.' };
      }
      onChange(current);
      return;
    }
  }

  current = { ...track, source, playing: false, error: null };
  a.pause(); a.removeAttribute('src'); a.load();

  if (source === 'audio') {
    try {
      await unifiedPlayer()?.prepareTrack(String(track.id),validYoutubeId?track.youtube_video_id:null,'song');
      a.src = safePreviewUrl;
      a.load();
      await a.play();
      current.playing = true;
    } catch {
      current.playing = false;
      current.error = 'Tap play again to start the audio preview.';
    }
  } else if (source === 'youtube') {
    try {
      const engine=unifiedPlayer();
      if(!engine) throw new Error('The video player is unavailable. Refresh and try again.');
      await engine.prepareTrack(String(track.id),track.youtube_video_id,'video');
      current.source='youtube';
      current.playing = true;
      window.dispatchEvent(new CustomEvent('wema:player-open-expanded'));
    } catch(error) {
      current.playing = false;
      current.error = error instanceof Error ? error.message : 'The YouTube video could not start. Please retry.';
    }
  } else {
    await unifiedPlayer()?.prepareTrack(String(track.id),null,'none');
    current.error = 'No audio preview or YouTube video is available for this release.';
  }

  onChange(current);
  if(source==='youtube') window.dispatchEvent(new CustomEvent('wema:player-open-expanded'));
  if ('mediaSession' in navigator && 'MediaMetadata' in window) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title || 'WEMABEATZ', artist: track.producer || 'Prod. WemaBeatz', album: 'WEMABEATZ', artwork: [{ src: track.cover_url || track.thumbnail_url || '/assets/brand-logo.webp', sizes: '512x512', type: 'image/webp' }] });
    navigator.mediaSession.setActionHandler('play', () => playTrack(current));
    navigator.mediaSession.setActionHandler('pause', pauseTrack);
    navigator.mediaSession.setActionHandler('previoustrack', previous);
    navigator.mediaSession.setActionHandler('nexttrack', next);
  }
}

export async function pauseTrack() {
  if (current?.source === 'youtube') {
    unifiedPlayer()?.pauseVideo();
    current = { ...current, playing: false };
    onChange(current);
    return;
  }
  ensureAudio().pause();
  current = current ? { ...current, playing: false } : null;
  if (current) onChange(current);
}
export function seek(percent) {
  const value=Math.max(0,Math.min(100,Number(percent)||0));
  if(current?.source==='youtube') unifiedPlayer()?.seek(value/100);
  else if (current?.source === 'audio' && Number.isFinite(ensureAudio().duration)) ensureAudio().currentTime = ensureAudio().duration * value / 100;
}
export function next() { if (!queue.length) return; queueIndex = (queueIndex + 1) % queue.length; playTrack(queue[queueIndex]); }
export function previous() { if (!queue.length) return; queueIndex = (queueIndex - 1 + queue.length) % queue.length; playTrack(queue[queueIndex]); }
export function getCurrentTrack() { return current; }
export function queueLength() { return queue.length; }
export function playerTime() {
  if(current?.source==='youtube') return unifiedPlayer()?.getTime() || {current:0,duration:0};
  return { current: audio?.currentTime || 0, duration: audio?.duration || 0 };
}

window.addEventListener('wema:player-mode', event => {
  if (!current) return;
  const source = event.detail?.source || (event.detail?.mode === 'video' ? 'youtube' : null);
  if (source === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(String(current.youtube_video_id || ''))) {
    current = { ...current, source: 'youtube', error: null };
  } else if (source === 'audio' && current.preview_url) {
    current = { ...current, source: 'audio', error: null };
  }
  onChange(current);
});

window.addEventListener('wema:player-state', event => {
  if (!current) return;
  const source = event.detail?.source || (event.detail?.mode === 'video' ? 'youtube' : 'audio');
  if (source === 'youtube' && current.youtube_video_id) current.source = 'youtube';
  if (source === 'audio' && current.preview_url) current.source = 'audio';
  current = { ...current, playing: Boolean(event.detail?.playing) };
  onChange(current);
});

window.addEventListener('wema:player-stop',()=>{
  current=null;
  queue=[];
  queueIndex=0;
  onChange(null);
});
