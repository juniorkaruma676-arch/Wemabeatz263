import { time } from './format.js';

let audio;
let current = null;
let queue = [];
let queueIndex = 0;
let onChange = () => {};
let ytContainer = null;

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

function sendYouTubeCommand(command) {
  if (!ytContainer?.contentWindow) return false;
  try {
    ytContainer.contentWindow.postMessage(JSON.stringify({ event: 'command', func: command, args: [] }), 'https://www.youtube-nocookie.com');
    return true;
  } catch { return false; }
}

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
  const source = safePreviewUrl ? 'audio' : validYoutubeId ? 'youtube' : 'none';

  if (current?.id === track.id && current?.source === source) {
    if (source === 'youtube' && ytContainer) {
      sendYouTubeCommand('playVideo');
      current = { ...current, playing: true, error: null };
      onChange(current);
      return;
    }
    if (source === 'audio' && a.src) {
      try { await a.play(); current = { ...current, playing: true, error: null }; }
      catch { current = { ...current, playing: false, error: 'Tap play again to allow audio playback.' }; }
      onChange(current);
      return;
    }
  }

  if (ytContainer) { ytContainer.remove(); ytContainer = null; }
  const ytSlot = document.getElementById('youtube-preview-slot');
  if (ytSlot) { ytSlot.hidden = true; ytSlot.replaceChildren(); }
  current = { ...track, source, playing: false, error: null };
  a.pause(); a.removeAttribute('src'); a.load();

  if (source === 'audio') {
    a.src = safePreviewUrl;
    a.load();
    try { await a.play(); current.playing = true; }
    catch { current.error = 'Tap play again to start the preview.'; }
  } else if (source === 'youtube') {
    ytContainer = document.createElement('iframe');
    ytContainer.title = `YouTube preview: ${track.title}`;
    ytContainer.allow = 'autoplay; encrypted-media; picture-in-picture';
    ytContainer.referrerPolicy = 'strict-origin-when-cross-origin';
    ytContainer.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(track.youtube_video_id)}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
    ytContainer.allowFullscreen = true;
    ytContainer.style.cssText = 'display:block;width:100%;max-width:640px;aspect-ratio:16/9;min-height:190px;border:0;border-radius:18px;background:#000';
    if (ytSlot) { ytSlot.hidden = false; ytSlot.replaceChildren(ytContainer); }
    else { document.body.append(ytContainer); }
    document.getElementById('expanded-player')?.classList.add('open');
    current.playing = true;
  } else {
    current.error = 'No audio preview or YouTube video is available for this release.';
  }

  onChange(current);
  if ('mediaSession' in navigator && 'MediaMetadata' in window) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title || 'WEMABEATZ', artist: track.producer || 'Prod. WemaBeatz', album: 'WEMABEATZ', artwork: [{ src: track.cover_url || track.thumbnail_url || '/assets/brand-logo.webp', sizes: '512x512', type: 'image/webp' }] });
    navigator.mediaSession.setActionHandler('play', () => playTrack(current));
    navigator.mediaSession.setActionHandler('pause', pauseTrack);
    navigator.mediaSession.setActionHandler('previoustrack', previous);
    navigator.mediaSession.setActionHandler('nexttrack', next);
  }
}

export async function pauseTrack() {
  if (current?.source === 'youtube' && ytContainer) {
    sendYouTubeCommand('pauseVideo');
    current = { ...current, playing: false };
    onChange(current);
    return;
  }
  ensureAudio().pause();
  current = current ? { ...current, playing: false } : null;
  if (current) onChange(current);
}
export function seek(percent) {
  if (current?.source === 'audio' && Number.isFinite(ensureAudio().duration)) ensureAudio().currentTime = ensureAudio().duration * Math.max(0, Math.min(100, Number(percent))) / 100;
}
export function next() { if (!queue.length) return; queueIndex = (queueIndex + 1) % queue.length; playTrack(queue[queueIndex]); }
export function previous() { if (!queue.length) return; queueIndex = (queueIndex - 1 + queue.length) % queue.length; playTrack(queue[queueIndex]); }
export function getCurrentTrack() { return current; }
export function queueLength() { return queue.length; }
export function playerTime() { return { current: audio?.currentTime || 0, duration: audio?.duration || 0 }; }
