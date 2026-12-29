import { normalizeYouTubeVideoId } from './player-source.js';

const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api';
const API_STATE = { loading: null, ready: false, previousCallback: null };
const PLAYER_STATE = {
  mode: 'song',
  viewMode: 'song',
  videoId: null,
  activeTrackKey: null,
  youtube: null,
  sourceAudio: null,
  suspendedAudios: [],
  observer: null,
  mountedRoot: null,
  lastTimePoll: 0,
  timer: null,
  switching: false,
  resumeSongOnReturn: false
};

function allAudio() {
  return [...new Set(document.querySelectorAll('audio[data-wema-player-audio]'))];
}

function extractVideoId(value) {
  return normalizeYouTubeVideoId(value);
}

function currentVideoId() {
  const iframe = document.querySelector('#youtube-preview-slot iframe, #expanded-player iframe');
  if (iframe) {
    const id = extractVideoId(iframe.src);
    if (id) return id;
  }
  if (PLAYER_STATE.videoId) return PLAYER_STATE.videoId;
  const host = document.querySelector('#expanded-player [data-youtube-video-id], #player-bar [data-youtube-video-id]');
  if (host) {
    const id = extractVideoId(host.getAttribute('data-youtube-video-id'));
    if (id) return id;
  }
  const active = document.querySelector('#player-bar [data-track-id], #player-bar [data-track]');
  if (active) {
    const id = extractVideoId(active.getAttribute('data-youtube-video-id'));
    if (id) return id;
  }
  return null;
}

function hasSongSource() {
  const suspendedSource = PLAYER_STATE.suspendedAudios.some(record =>
    Boolean(record.src || record.sources.some(source => source.src))
  );
  return suspendedSource || allAudio().some(audio => Boolean(
    audio.currentSrc ||
    audio.getAttribute('src') ||
    audio.querySelector('source')?.getAttribute('src')
  ));
}

function getMainAudio() {
  const audios = allAudio();
  return audios.find(audio => audio.currentSrc || audio.getAttribute('src') || audio.dataset.wemaOriginalSrc) || audios[0] || null;
}

function ensureYouTubeApi() {
  if (window.YT?.Player) {
    API_STATE.ready = true;
    return Promise.resolve(window.YT);
  }
  if (API_STATE.loading) return API_STATE.loading;

  API_STATE.loading = new Promise((resolve, reject) => {
    let script = document.querySelector('script[data-wema-youtube-api]');
    let settled = false;
    const previousCallback = window.onYouTubeIframeAPIReady;
    const restoreCallback = () => {
      if (window.onYouTubeIframeAPIReady === readyHandler) {
        window.onYouTubeIframeAPIReady = previousCallback || null;
      }
    };
    const fail = message => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      restoreCallback();
      script?.remove();
      API_STATE.ready = false;
      API_STATE.loading = null;
      reject(new Error(message));
    };
    const readyHandler = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      restoreCallback();
      API_STATE.ready = Boolean(window.YT?.Player);
      try { previousCallback?.(); } catch (error) {
        console.warn('[WEMABEATZ] Previous YouTube API callback failed:', error);
      }
      if (API_STATE.ready) resolve(window.YT);
      else {
        API_STATE.loading = null;
        reject(new Error('YouTube player API did not initialise. Retry the preview.'));
      }
    };

    const timeout = window.setTimeout(() => {
      fail('The YouTube player could not load. Check your connection and retry the preview.');
    }, 15000);

    window.onYouTubeIframeAPIReady = readyHandler;
    if (!script) {
      script = document.createElement('script');
      script.src = YOUTUBE_API_URL;
      script.async = true;
      script.dataset.wemaYoutubeApi = 'true';
      script.onerror = () => {
        fail('The YouTube player API could not be downloaded. Retry when your connection is available.');
      };
      document.head.append(script);
    }
  });
  return API_STATE.loading;
}

function destroyYouTube() {
  if (PLAYER_STATE.youtube) {
    try { PLAYER_STATE.youtube.pauseVideo?.(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
    try { PLAYER_STATE.youtube.destroy?.(); } catch (error) {
      console.warn('[WEMABEATZ] YouTube player cleanup failed:', error);
    }
    PLAYER_STATE.youtube = null;
  }
  const slot = document.querySelector('#youtube-preview-slot');
  if (slot) {
    slot.querySelectorAll('iframe').forEach(iframe => iframe.remove());
    slot.replaceChildren();
  }
}

function suspendAudioNode(audio) {
  if (!(audio instanceof HTMLAudioElement)) return;
  if (!PLAYER_STATE.suspendedAudios.some(item=>item.audio===audio)) {
    const sources=[...audio.querySelectorAll('source')].map(source=>({
      element:source,
      src:source.getAttribute('src'),
      type:source.getAttribute('type')
    }));
    PLAYER_STATE.suspendedAudios.push({
      audio,
      parent:audio.parentNode,
      nextSibling:audio.nextSibling,
      src:audio.getAttribute('src'),
      sources
    });
  }
  try { audio.pause(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  audio.removeAttribute('src');
  audio.querySelectorAll('source').forEach(source=>source.removeAttribute('src'));
  try { audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  audio.remove();
}

function discardSuspendedAudio() {
  PLAYER_STATE.suspendedAudios.forEach(record=>{
    try { record.audio.pause(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
    record.audio.removeAttribute('src');
    record.sources.forEach(source=>source.element.removeAttribute('src'));
    try { record.audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  });
  PLAYER_STATE.suspendedAudios.length=0;
}

function clearConnectedAudioForTrackChange() {
  restoreSongAudio();
  allAudio().forEach(audio=>{
    try { audio.pause(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
    audio.removeAttribute('src');
    audio.querySelectorAll('source').forEach(source=>source.removeAttribute('src'));
    try { audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  });
  discardSuspendedAudio();
}

function pauseAndSuspendAudio() {
  allAudio().forEach(suspendAudioNode);
}

function restoreSongAudio() {
  const records=PLAYER_STATE.suspendedAudios.splice(0);
  records.forEach(record=>{
    const {audio,parent,nextSibling,src,sources}=record;
    if(parent && !audio.isConnected){
      if(nextSibling && nextSibling.parentNode===parent) parent.insertBefore(audio,nextSibling);
      else parent.append(audio);
    }
    if(src) audio.setAttribute('src',src);
    sources.forEach(item=>{
      if(item.src) item.element.setAttribute('src',item.src);
      if(item.type) item.element.setAttribute('type',item.type);
      if(!item.element.parentNode) audio.append(item.element);
    });
    try { audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  });
}

function ensureModeControls() {
  const root = document.querySelector('#expanded-player');
  if (!root) return;
  const inner = root.querySelector('.expanded-inner') || root;
  let controls = inner.querySelector('.wema-player-mode');
  if (!controls) {
    controls = document.createElement('div');
    controls.className = 'wema-player-mode';
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label','Playback mode');
    controls.innerHTML = '<div class="wema-player-mode-switch"><button type="button" class="wema-player-mode-button" data-wema-player-mode="song" aria-pressed="true">🎵 Song</button><button type="button" class="wema-player-mode-button" data-wema-player-mode="video" aria-pressed="false">🎬 Video</button></div>';
    const header = inner.querySelector('.expanded-top');
    if (header) header.insertAdjacentElement('afterend',controls);
    else inner.prepend(controls);
  }
  const songButton = controls.querySelector('[data-wema-player-mode="song"]');
  const videoButton = controls.querySelector('[data-wema-player-mode="video"]');
  for (const button of [songButton, videoButton]) {
    if (!button || button.dataset.wemaModeBound === 'true') continue;
    button.dataset.wemaModeBound = 'true';
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      void switchMode(button.dataset.wemaPlayerMode);
    });
  }
  if (songButton) {
    songButton.disabled = false;
    songButton.setAttribute('aria-disabled', 'false');
    songButton.title = hasSongSource()
      ? 'Use the direct audio preview'
      : currentVideoId()
        ? 'Show artwork while the YouTube source keeps playing'
        : 'Song mode will be available when this track has a playable source';
  }
  if (videoButton) {
    videoButton.disabled = false;
    videoButton.setAttribute('aria-disabled', 'false');
    videoButton.title = 'Show the YouTube video preview';
  }
  inner.querySelector('.expanded-slider')?.setAttribute('hidden','');
  inner.querySelector('.expanded-controls')?.setAttribute('hidden','');
}

function ensureTransportControls() {
  const root = document.querySelector('#expanded-player');
  if (!root) return;
  const inner = root.querySelector('.expanded-inner') || root;
  if (inner.querySelector('.wema-player-transport')) return;
  const controls = document.createElement('div');
  controls.className = 'wema-player-transport';
  controls.innerHTML = '<button type="button" data-action="previous-track" id="expanded-unified-prev" aria-label="Previous track" title="Previous">‹</button><button type="button" data-action="toggle-player" id="expanded-unified-play" aria-label="Play playback" title="Play or pause">▶</button><button type="button" data-action="next-track" id="expanded-unified-next" aria-label="Next track" title="Next">›</button><label class="wema-player-seek"><span data-wema-current-time>0:00</span><input data-wema-seek type="range" min="0" max="1000" step="1" value="0" aria-label="Seek playback"><span data-wema-total-time>--:--</span></label><label class="wema-player-volume"><span aria-hidden="true">Vol</span><input data-wema-volume type="range" min="0" max="100" value="80" aria-label="Volume"></label>';
  const subtitle = inner.querySelector('#expanded-subtitle');
  if (subtitle) subtitle.insertAdjacentElement('afterend',controls);
  else inner.append(controls);
}

function ensureMiniClose() {
  const bar = document.querySelector('#player-bar');
  if (!bar) return;
  const row = bar.querySelector('.player-inner') || bar;
  if (!bar.querySelector('.wema-mini-progress')) {
    const progress = document.createElement('div');
    progress.className = 'wema-mini-progress';
    progress.setAttribute('aria-hidden','true');
    progress.innerHTML = '<span class="wema-mini-progress-fill"></span>';
    bar.prepend(progress);
  }
  if (!row.querySelector('[data-wema-player-action="stop"]')) {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'wema-mini-close';
    close.dataset.wemaPlayerAction = 'stop';
    close.setAttribute('aria-label','Stop playback and close player');
    close.title = 'Stop playback';
    close.textContent = '×';
    row.append(close);
  }
}
function setModeUI(viewMode, playbackMode = viewMode) {
  PLAYER_STATE.viewMode = viewMode;
  PLAYER_STATE.mode = playbackMode;
  const root = document.querySelector('#expanded-player');
  if (root) {
    root.classList.toggle('wema-mode-song', viewMode === 'song');
    root.classList.toggle('wema-mode-video', viewMode === 'video');
    root.querySelectorAll('[data-wema-player-mode]').forEach(button => {
      const selected = button.dataset.wemaPlayerMode === viewMode;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const art = root.querySelector('.expanded-art');
    const slot = root.querySelector('#youtube-preview-slot');
    const songTransport = root.querySelector('.expanded-slider');
    const legacyControls = root.querySelector('.expanded-controls');
    const songButton = root.querySelector('[data-wema-player-mode="song"]');
    const videoSourceActive = playbackMode === 'video';
    const artworkOnly = viewMode === 'song' && videoSourceActive;
    if (art) art.hidden = viewMode === 'video';
    if (slot) {
      slot.hidden = !videoSourceActive;
      slot.classList.toggle('wema-youtube-audio-only', artworkOnly);
    }
    if (songTransport) songTransport.hidden = true;
    if (legacyControls) legacyControls.hidden = true;
    if (songButton) {
      songButton.disabled = false;
      songButton.setAttribute('aria-disabled', 'false');
      songButton.title = hasSongSource()
        ? 'Use the direct audio preview'
        : currentVideoId()
          ? 'Show artwork while the YouTube source keeps playing'
          : 'Song mode will be available when this track has a playable source';
    }
  }
  document.documentElement.dataset.wemaPlayerMode = viewMode;
}

async function mountYouTubeVideo(videoId, autoplay = true) {
  const id = extractVideoId(videoId);
  if (!id) throw new Error('This video does not have a valid YouTube ID.');
  const slot = document.querySelector('#youtube-preview-slot');
  if (!slot) throw new Error('The video player area is unavailable.');

  if (PLAYER_STATE.youtube && PLAYER_STATE.videoId === id) {
    slot.hidden = false;
    setModeUI('video', 'video');
    window.dispatchEvent(new CustomEvent('wema:player-mode', { detail: { mode: 'video', source: 'youtube' } }));
    window.dispatchEvent(new CustomEvent('wema:player-ready', { detail: { videoId: id } }));
    if (autoplay) {
      try { PLAYER_STATE.youtube.playVideo?.(); } catch (error) {
        console.warn('[WEMABEATZ] YouTube resume request was rejected:', error);
      }
    }
    updateModePlaybackState();
    return PLAYER_STATE.youtube;
  }

  PLAYER_STATE.resumeSongOnReturn = hasSongSource() && allAudio().some(audio=>!audio.paused && !audio.ended);
  destroyYouTube();
  pauseAndSuspendAudio();
  PLAYER_STATE.videoId = id;
  slot.dataset.youtubeVideoId = id;
  slot.hidden = false;
  setModeUI('video', 'video');

  const host = document.createElement('div');
  host.id = 'wema-youtube-player';
  host.className = 'wema-youtube-player-host';
  slot.replaceChildren(host);
  const YT = await ensureYouTubeApi();
  PLAYER_STATE.youtube = new YT.Player(host, {
    host: 'https://www.youtube-nocookie.com',
    videoId: id,
    playerVars: {
      autoplay: autoplay ? 1 : 0,
      enablejsapi: 1,
      origin: window.location.origin,
      playsinline: 1,
      rel: 0,
      modestbranding: 1,
      controls: 1
    },
    events: {
      onReady: event => {
        if (PLAYER_STATE.youtube !== event.target) {
          try { event.target.destroy?.(); } catch (error) { console.warn('[WEMABEATZ] Stale YouTube player cleanup failed:', error); }
          return;
        }
        try { event.target.setVolume(80); } catch (error) { console.warn('[WEMABEATZ] YouTube volume setup failed:', error); }
        window.dispatchEvent(new CustomEvent('wema:player-ready', { detail: { videoId: id } }));
        if (autoplay) {
          try { event.target.playVideo(); } catch (error) {
            console.warn('[WEMABEATZ] YouTube playback request was rejected:', error);
          }
        }
        updateModePlaybackState();
      },
      onAutoplayBlocked: event => {
        if (PLAYER_STATE.youtube !== event.target) return;
        window.dispatchEvent(new CustomEvent('wema:player-autoplay-blocked', { detail: { videoId: id } }));
        updateModePlaybackState();
      },
      onStateChange: event => {
        if (PLAYER_STATE.youtube === event.target) updateModePlaybackState();
      },
      onError: event => {
        if (PLAYER_STATE.youtube !== event.target) return;
        window.dispatchEvent(new CustomEvent('wema:player-error', {
          detail: { videoId: id, code: Number(event.data) || 0, message: 'YouTube could not play this video. It may be private, removed, restricted, or temporarily unavailable.' }
        }));
      }
    }
  });
  window.dispatchEvent(new CustomEvent('wema:player-mode',{detail:{mode:'video',source:'youtube'}}));
  window.dispatchEvent(new CustomEvent('wema:player-open-expanded'));
  return PLAYER_STATE.youtube;
}

async function activateSong() {
  if (!hasSongSource()) {
    const videoId = currentVideoId();
    if (!videoId) throw new Error('This track has no direct audio preview or YouTube source.');
    if (!PLAYER_STATE.youtube) await mountYouTubeVideo(videoId, true);
    setModeUI('song', 'video');
    PLAYER_STATE.resumeSongOnReturn = false;
    updateModePlaybackState();
    window.dispatchEvent(new CustomEvent('wema:player-mode', {
      detail: { mode: 'song', source: 'youtube', audioOnly: true }
    }));
    return PLAYER_STATE.youtube;
  }

  const wasPlaying = PLAYER_STATE.mode === 'video'
    ? PLAYER_STATE.youtube?.getPlayerState?.() === 1
    : allAudio().some(audio => !audio.paused && !audio.ended);
  destroyYouTube();
  restoreSongAudio();
  setModeUI('song', 'song');
  const audio = getMainAudio();
  if (wasPlaying && audio) {
    try {
      await audio.play();
    } catch (error) {
      console.warn('[WEMABEATZ] Audio resume requires another tap:', error);
    }
  }
  PLAYER_STATE.resumeSongOnReturn = false;
  updateModePlaybackState();
  window.dispatchEvent(new CustomEvent('wema:player-mode', {
    detail: { mode: 'song', source: 'audio', audioOnly: false }
  }));
  return audio;
}

async function prepareTrack(trackKey, videoId, source) {
  const key = String(trackKey || '');
  const id = extractVideoId(videoId);
  if (key && PLAYER_STATE.activeTrackKey && key !== PLAYER_STATE.activeTrackKey) {
    clearConnectedAudioForTrackChange();
    destroyYouTube();
  }
  if (key) PLAYER_STATE.activeTrackKey = key;
  PLAYER_STATE.videoId = id;
  const slot = document.querySelector('#youtube-preview-slot');
  if (slot) {
    if (id) slot.dataset.youtubeVideoId = id;
    else delete slot.dataset.youtubeVideoId;
  }
  if (source === 'video') return mountYouTubeVideo(id, true);
  if (source === 'song') {
    destroyYouTube();
    restoreSongAudio();
    setModeUI('song', 'song');
    window.dispatchEvent(new CustomEvent('wema:player-mode', {
      detail: { mode: 'song', source: 'audio', audioOnly: false }
    }));
    return true;
  }
  destroyYouTube();
  restoreSongAudio();
  setModeUI('song');
  return true;
}

async function switchMode(mode) {
  if (mode !== 'song' && mode !== 'video') return;
  PLAYER_STATE.switching = true;
  try {
    if (mode === 'video') {
      const id = currentVideoId();
      if (!id) throw new Error('A YouTube video is not available for this track.');
      await mountYouTubeVideo(id, true);
    } else {
      await activateSong();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The playback mode could not be changed.';
    window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message}}));
  } finally {
    PLAYER_STATE.switching = false;
  }
}


function clickExistingTransport(direction) {
  const candidates = direction === 'next'
    ? ['[data-action="next-track"]','[data-action="player-next"]','[data-action="next"]','[data-action*="next"]','.player-next','button[aria-label*="next" i]','button[title*="next" i]']
    : ['[data-action="previous-track"]','[data-action="prev-track"]','[data-action="player-previous"]','[data-action="previous"]','[data-action*="prev" i]','.player-previous','button[aria-label*="previous" i]','button[title*="previous" i]'];
  for (const selector of candidates) {
    const button = document.querySelector(selector);
    if (button && !button.hasAttribute('data-wema-player-action')) {
      button.click();
      return;
    }
  }
  window.dispatchEvent(new CustomEvent('wema:player-transport',{detail:{direction}}));
}

function updateModePlaybackState() {
  const playing = PLAYER_STATE.mode === 'video'
    ? PLAYER_STATE.youtube?.getPlayerState?.() === 1
    : allAudio().some(audio => !audio.paused && !audio.ended);
  const activeKey = String(PLAYER_STATE.activeTrackKey || '');
  document.querySelectorAll('[data-wema-play-toggle]').forEach(button => {
    button.textContent = playing ? 'Ⅱ' : '▶';
    button.setAttribute('aria-label', playing ? 'Pause playback' : 'Play playback');
  });
  document.querySelectorAll('[data-action="play-track"][data-track]').forEach(button => {
    const active = activeKey && String(button.dataset.track) === activeKey;
    if (!active) return;
    button.setAttribute('aria-label', playing ? 'Pause current beat' : 'Resume current beat');
    button.setAttribute('aria-pressed', String(playing));
  });
  window.dispatchEvent(new CustomEvent('wema:player-state', {
    detail: { mode: PLAYER_STATE.viewMode, source: PLAYER_STATE.mode === 'video' ? 'youtube' : 'audio', playing }
  }));
}

async function playPause() {
  if (PLAYER_STATE.mode === 'video' && PLAYER_STATE.youtube) {
    const state = PLAYER_STATE.youtube.getPlayerState?.();
    if (state === 1) PLAYER_STATE.youtube.pauseVideo();
    else PLAYER_STATE.youtube.playVideo();
  } else {
    const audio = getMainAudio();
    if (!audio) throw new Error('This beat does not have a direct audio preview. Use Video mode.');
    if (audio.paused) {
      destroyYouTube();
      setModeUI('song');
      restoreSongAudio();
      await audio.play();
    } else {
      audio.pause();
    }
  }
  updateModePlaybackState();
}

function stopAll() {
  destroyYouTube();
  restoreSongAudio();
  allAudio().forEach(audio => {
    try { audio.pause(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
    audio.removeAttribute('src');
    audio.querySelectorAll('source').forEach(source => source.removeAttribute('src'));
    try { audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  });
  PLAYER_STATE.suspendedAudios.forEach(record=>{
    try { record.audio.pause(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
    record.audio.removeAttribute('src');
    record.sources.forEach(source=>source.element.removeAttribute('src'));
    try { record.audio.load(); } catch (error) { console.warn('[WEMABEATZ] Player cleanup operation failed:', error); }
  });
  PLAYER_STATE.suspendedAudios.length=0;
  PLAYER_STATE.videoId = null;
  PLAYER_STATE.activeTrackKey = null;
  PLAYER_STATE.mode = 'song';
  PLAYER_STATE.viewMode = 'song';
  document.documentElement.dataset.wemaPlayerMode = '';
  const root = document.querySelector('#expanded-player');
  root?.classList.remove('wema-mode-song','wema-mode-video','minimized');
  root?.querySelector('#youtube-preview-slot')?.classList.remove('wema-youtube-audio-only');
  const bar = document.querySelector('#player-bar');
  if (bar) {
    bar.classList.remove('visible','active','playing','open');
    bar.setAttribute('aria-hidden','true');
    bar.hidden = true;
    bar.dataset.wemaDismissed = 'true';
  }
  PLAYER_STATE.youtube = null;
  window.dispatchEvent(new CustomEvent('wema:player-stop'));
}

function pollTime() {
  const now = performance.now();
  if (now - PLAYER_STATE.lastTimePoll < 450) return;
  PLAYER_STATE.lastTimePoll = now;
  let current=0;
  let duration=0;
  if (PLAYER_STATE.mode === 'video' && PLAYER_STATE.youtube) {
    current = Number(PLAYER_STATE.youtube.getCurrentTime?.() || 0);
    duration = Number(PLAYER_STATE.youtube.getDuration?.() || 0);
  } else if (PLAYER_STATE.mode === 'song') {
    const audio=getMainAudio();
    current=Number(audio?.currentTime||0);
    duration=Number(audio?.duration||0);
  }
  document.querySelectorAll('[data-wema-current-time]').forEach(el => {
    el.textContent = formatTime(current);
  });
  document.querySelectorAll('[data-wema-total-time]').forEach(el => {
    el.textContent = duration > 0 ? formatTime(duration) : '--:--';
  });
  document.querySelectorAll('[data-wema-seek]').forEach(el => {
    if (duration > 0 && document.activeElement!==el) el.value = String(Math.round(current / duration * 1000));
  });
  const legacySeek=document.querySelector('#player-seek');
  if(legacySeek && duration>0 && document.activeElement!==legacySeek) legacySeek.value=String(current/duration*100);
  const legacyCurrent=document.querySelector('#player-current-time');
  const legacyTotal=document.querySelector('#player-total-time');
  if(legacyCurrent) legacyCurrent.textContent=formatTime(current);
  if(legacyTotal) legacyTotal.textContent=duration>0?formatTime(duration):'--:--';
  const percent=duration>0?Math.max(0,Math.min(100,current/duration*100)):0;
  document.querySelectorAll('.wema-mini-progress-fill').forEach(el=>el.style.width=percent+'%');
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const minutes = Math.floor(seconds/60);
  return minutes + ':' + String(Math.floor(seconds%60)).padStart(2,'0');
}

function bindAudioExclusion() {
  allAudio().forEach(audio => {
    if (!audio.dataset.wemaBound) {
      audio.dataset.wemaBound='true';
      audio.addEventListener('play',() => {
        if (PLAYER_STATE.mode === 'video') {
          suspendAudioNode(audio);
          return;
        }
        if (PLAYER_STATE.switching) return;
        destroyYouTube();
        setModeUI('song');
        updateModePlaybackState();
      });
      audio.addEventListener('pause',updateModePlaybackState);
      audio.addEventListener('timeupdate',updateModePlaybackState);
    }
    if (PLAYER_STATE.mode === 'video') suspendAudioNode(audio);
  });
}

function syncPlayerDom() {
  ensureModeControls();
  ensureTransportControls();
  ensureMiniClose();
  bindAudioExclusion();
  const root=document.querySelector('#expanded-player');
  if(root && !root.dataset.wemaModeInitialised){
    root.dataset.wemaModeInitialised='true';
    const audio=root.querySelector('audio') || getMainAudio();
    const originalIframe=root.querySelector('#youtube-preview-slot iframe, iframe[src*="youtu"]');
    const videoId=extractVideoId(originalIframe?.src || root.dataset.youtubeVideoId || root.querySelector('#youtube-preview-slot')?.dataset.youtubeVideoId || PLAYER_STATE.videoId);
    const hasAudio=Boolean(audio && (audio.currentSrc || audio.getAttribute('src')));
    const initialMode=videoId && !hasAudio ? 'video' : 'song';
    if(videoId) PLAYER_STATE.videoId=videoId;
    setModeUI(initialMode);
    if(initialMode==='video' && videoId){
      window.setTimeout(()=>mountYouTubeVideo(videoId).catch(error=>{
        window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message:error.message}}));
      }),80);
    } else if(initialMode==='song') {
      destroyYouTube();
      restoreSongAudio();
    }
  }

  // Controls can be re-created after a persistent root mutation. Re-apply the
  // authoritative mode state after ensuring controls so their ARIA/classes do
  // not fall back to the markup defaults (Song=true, Video=false).
  if (root) setModeUI(PLAYER_STATE.viewMode, PLAYER_STATE.mode);
}

function initUnifiedPlayer() {
  if (PLAYER_STATE.observer) return;
  syncPlayerDom();
  ensureYouTubeApi().catch(error => {
    console.warn('[WEMABEATZ] YouTube player preload failed; it will retry when requested:', error.message);
  });

  document.addEventListener('click',event=>{
    const trackButton=event.target.closest('[data-action="play-track"]');
    if(trackButton){
      const nextKey=String(trackButton.dataset.track||'');
      if(nextKey && PLAYER_STATE.activeTrackKey && nextKey!==PLAYER_STATE.activeTrackKey){
        clearConnectedAudioForTrackChange();
        destroyYouTube();
        PLAYER_STATE.videoId=null;
      }
      if(nextKey) PLAYER_STATE.activeTrackKey=nextKey;
    }
  },true);

  document.addEventListener('click',event=>{
    const action=event.target.closest('[data-wema-player-action="stop"]');
    if(!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stopAll();
  },true);
  PLAYER_STATE.observer=new MutationObserver(() => syncPlayerDom());
  PLAYER_STATE.observer.observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener('input',event=>{
    if(event.target.matches('[data-wema-volume]')){
      const volume=Math.max(0,Math.min(100,Number(event.target.value)));
      if(PLAYER_STATE.mode==='video' && PLAYER_STATE.youtube){
        PLAYER_STATE.youtube.setVolume?.(volume);
        if(volume===0) PLAYER_STATE.youtube.mute?.(); else PLAYER_STATE.youtube.unMute?.();
      } else {
        allAudio().forEach(audio=>audio.volume=volume/100);
      }
    }
    if(event.target.matches('[data-wema-seek]')){
      const duration=PLAYER_STATE.mode==='video'
        ? Number(PLAYER_STATE.youtube?.getDuration?.()||0)
        : Number(getMainAudio()?.duration||0);
      const time=Number(event.target.value)/1000*duration;
      if(duration>0){
        if(PLAYER_STATE.mode==='video') PLAYER_STATE.youtube?.seekTo?.(time,true);
        else if(getMainAudio()) getMainAudio().currentTime=time;
      }
    }
  });
  document.addEventListener('play',event=>{
    if(event.target instanceof HTMLAudioElement && PLAYER_STATE.mode==='video') event.target.pause();
  },true);
  PLAYER_STATE.timer=window.setInterval(pollTime,200);
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-action="play-track"]')){
      const bar=document.querySelector('#player-bar');
      if(bar){
        bar.hidden=false;
        delete bar.dataset.wemaDismissed;
        bar.setAttribute('aria-hidden','false');
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded',initUnifiedPlayer,{once:true});
} else {
  initUnifiedPlayer();
}

window.WemaUnifiedPlayer = Object.freeze({
  stop: stopAll,
  switchMode,
  playPause,
  playVideo: (videoId,trackKey=null) => prepareTrack(trackKey || PLAYER_STATE.activeTrackKey,videoId,'video'),
  pauseVideo: () => { PLAYER_STATE.youtube?.pauseVideo?.(); updateModePlaybackState(); },
  resumeVideo: () => { PLAYER_STATE.youtube?.playVideo?.(); updateModePlaybackState(); },
  activateSong,
  prepareTrack,
  minimize: () => {
    const root = document.querySelector('#expanded-player');
    if (PLAYER_STATE.mode === 'video' && PLAYER_STATE.videoId && PLAYER_STATE.youtube) {
      // Minimize is a presentation change only. Keep the selected Song/Video
      // mode and the live iframe state intact so reopening cannot desynchronise
      // the mode buttons from the active source.
      if (root) {
        root.classList.add('minimized');
        root.hidden = false;
      }
      return true;
    }
    if (root) root.classList.remove('minimized');
    return false;
  },
  setVolume: volume => {
    const value = Math.max(0, Math.min(100, Number(volume) || 0));
    if (PLAYER_STATE.mode === 'video' && PLAYER_STATE.youtube) {
      PLAYER_STATE.youtube.setVolume?.(value);
      if (value === 0) PLAYER_STATE.youtube.mute?.(); else PLAYER_STATE.youtube.unMute?.();
    } else {
      allAudio().forEach(audio => audio.volume = value / 100);
    }
  },
  seek: fraction => {
    const value = Math.max(0, Math.min(1, Number(fraction) || 0));
    if (PLAYER_STATE.mode === 'video') {
      const duration = Number(PLAYER_STATE.youtube?.getDuration?.() || 0);
      if (duration > 0) PLAYER_STATE.youtube?.seekTo?.(duration * value, true);
    } else {
      const audio = getMainAudio();
      if (audio && Number.isFinite(audio.duration)) audio.currentTime = audio.duration * value;
    }
  },
  getTime: () => ({
    current:Number(PLAYER_STATE.youtube?.getCurrentTime?.()||0),
    duration:Number(PLAYER_STATE.youtube?.getDuration?.()||0)
  }),
  getState: () => ({ mode: PLAYER_STATE.mode, viewMode: PLAYER_STATE.viewMode, videoId: PLAYER_STATE.videoId, activeTrackKey: PLAYER_STATE.activeTrackKey })
});
