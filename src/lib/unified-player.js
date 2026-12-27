const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api';
const API_STATE = { loading: null, ready: false, previousCallback: null };
const PLAYER_STATE = {
  mode: 'song',
  videoId: null,
  activeTrackKey: null,
  youtube: null,
  sourceAudio: null,
  suspendedAudios: [],
  observer: null,
  mountedRoot: null,
  lastTimePoll: 0,
  timer: null,
  switching: false
};

function allAudio() {
  return [...new Set([
    ...document.querySelectorAll('#expanded-player audio, #player-bar audio, audio')
  ])];
}

function extractVideoId(value) {
  const raw = String(value || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(raw, window.location.origin);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
    else if (['youtube.com','music.youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
      else {
        const parts = url.pathname.split('/').filter(Boolean);
        if (['embed','shorts','live','v'].includes(parts[0])) id = parts[1] || '';
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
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
  return PLAYER_STATE.suspendedAudios.length>0 || allAudio().some(audio => Boolean(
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
    const timeout = window.setTimeout(() => {
      API_STATE.loading = null;
      reject(new Error('The YouTube player could not load. Check your connection and try again.'));
    }, 15000);

    API_STATE.previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      API_STATE.ready = Boolean(window.YT?.Player);
      try { API_STATE.previousCallback?.(); } catch (error) {
        console.warn('[WEMABEATZ] Previous YouTube API callback failed:', error);
      }
      if (API_STATE.ready) resolve(window.YT);
      else reject(new Error('YouTube player API did not initialise.'));
    };

    let script = document.querySelector('script[data-wema-youtube-api]');
    if (!script) {
      script = document.createElement('script');
      script.src = YOUTUBE_API_URL;
      script.async = true;
      script.dataset.wemaYoutubeApi = 'true';
      script.onerror = () => {
        window.clearTimeout(timeout);
        API_STATE.loading = null;
        reject(new Error('YouTube player API could not be downloaded. Retry when your connection is available.'));
      };
      document.head.append(script);
    }
  });
  return API_STATE.loading;
}

function destroyYouTube() {
  if (PLAYER_STATE.youtube) {
    try { PLAYER_STATE.youtube.pauseVideo?.(); } catch {}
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
  try { audio.pause(); } catch {}
  audio.removeAttribute('src');
  audio.querySelectorAll('source').forEach(source=>source.removeAttribute('src'));
  try { audio.load(); } catch {}
  audio.remove();
}

function discardSuspendedAudio() {
  PLAYER_STATE.suspendedAudios.forEach(record=>{
    try { record.audio.pause(); } catch {}
    record.audio.removeAttribute('src');
    record.sources.forEach(source=>source.element.removeAttribute('src'));
    try { record.audio.load(); } catch {}
  });
  PLAYER_STATE.suspendedAudios.length=0;
}

function clearConnectedAudioForTrackChange() {
  allAudio().forEach(audio=>{
    try { audio.pause(); } catch {}
    audio.removeAttribute('src');
    audio.querySelectorAll('source').forEach(source=>source.removeAttribute('src'));
    try { audio.load(); } catch {}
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
    try { audio.load(); } catch {}
  });
}

function ensureModeControls() {
  const root = document.querySelector('#expanded-player');
  if (!root) return;
  const target = root.querySelector('.expanded-inner') || root.firstElementChild || root;
  if (!target.querySelector('.wema-player-mode')) {
    const controls = document.createElement('div');
    controls.className = 'wema-player-mode';
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label','Playback mode');
    controls.innerHTML = '<div class="wema-player-mode-switch"><button type="button" class="wema-player-mode-button" data-wema-player-mode="song" aria-pressed="true">🎵 Song</button><button type="button" class="wema-player-mode-button" data-wema-player-mode="video" aria-pressed="false">🎬 Video</button></div><div class="wema-player-transport"><button type="button" data-wema-player-action="previous" aria-label="Previous track" title="Previous">‹</button><button type="button" data-wema-player-action="toggle" data-wema-play-toggle aria-label="Play playback" title="Play or pause">▶</button><button type="button" data-wema-player-action="next" aria-label="Next track" title="Next">›</button><label class="wema-player-seek"><span data-wema-current-time>0:00</span><input data-wema-seek type="range" min="0" max="1000" step="1" value="0" aria-label="Seek playback"><span data-wema-total-time>--:--</span></label><label class="wema-player-volume"><span aria-hidden="true">Vol</span><input data-wema-volume type="range" min="0" max="100" value="80" aria-label="Volume"></label></div>';
    const art = root.querySelector('#expanded-art');
    target.insertBefore(controls, art || target.firstChild);
  }
  root.querySelectorAll('button[data-action]').forEach(button=>{
    const action=String(button.dataset.action||'');
    if(/^(?:player-)?(?:play|pause|toggle)(?:-player)?$/i.test(action)){
      button.dataset.wemaPlayerAction='toggle';
      button.dataset.wemaPlayToggle='true';
    }
  });
  const songButton=root.querySelector('[data-wema-player-mode="song"]');
  if(songButton){
    const available=hasSongSource();
    songButton.disabled=!available;
    songButton.setAttribute('aria-disabled',String(!available));
    songButton.title=available?'Play the direct MP3 preview':'No direct song preview has been uploaded for this beat';
  }

  if (!root.querySelector('.wema-player-exit')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wema-player-exit';
    button.dataset.wemaPlayerAction = 'close-expanded';
    button.setAttribute('aria-label','Close player');
    button.title = 'Close player';
    button.textContent = '×';
    target.append(button);
  }
}

function ensureMiniClose() {
  const bar = document.querySelector('#player-bar');
  if (!bar) return;

  const buttons = [...bar.querySelectorAll('button')];
  const playButton = buttons.find(button => /play|pause|toggle/i.test(
    [button.dataset.action,button.getAttribute('aria-label'),button.title].filter(Boolean).join(' ')
  ));
  if (playButton) playButton.setAttribute('data-wema-player-action','toggle');
  if (!bar.querySelector('[data-wema-player-action="toggle"]')) {
    const play = document.createElement('button');
    play.type='button';
    play.className='wema-mini-play';
    play.dataset.wemaPlayerAction='toggle';
    play.dataset.wemaPlayToggle='true';
    play.setAttribute('aria-label','Play playback');
    play.textContent='▶';
    bar.append(play);
  }

  const nextButton = buttons.find(button => /next/i.test(
    [button.dataset.action,button.getAttribute('aria-label'),button.title].filter(Boolean).join(' ')
  ));
  if (nextButton) nextButton.dataset.wemaTransport='next';

  const previousButton = buttons.find(button => /previous|prev/i.test(
    [button.dataset.action,button.getAttribute('aria-label'),button.title].filter(Boolean).join(' ')
  ));
  if (previousButton) previousButton.dataset.wemaTransport='previous';

  if (!bar.querySelector('.wema-mini-progress')) {
    const progress=document.createElement('div');
    progress.className='wema-mini-progress';
    progress.setAttribute('aria-hidden','true');
    progress.innerHTML='<span class="wema-mini-progress-fill"></span>';
    bar.prepend(progress);
  }

  if (!bar.querySelector('[data-wema-player-action="stop"]')) {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'wema-mini-close';
    close.dataset.wemaPlayerAction = 'stop';
    close.setAttribute('aria-label','Stop and close player');
    close.title = 'Stop playback';
    close.textContent = '×';
    bar.append(close);
  }
}

function setModeUI(mode) {
  PLAYER_STATE.mode = mode;
  const root = document.querySelector('#expanded-player');
  if (root) {
    root.classList.toggle('wema-mode-song', mode === 'song');
    root.classList.toggle('wema-mode-video', mode === 'video');
    root.querySelectorAll('[data-wema-player-mode]').forEach(button => {
      const selected = button.dataset.wemaPlayerMode === mode;
      button.classList.toggle('active',selected);
      button.setAttribute('aria-pressed',String(selected));
    });
    const art = root.querySelector('#expanded-art');
    const audio = root.querySelector('audio');
    const slot = root.querySelector('#youtube-preview-slot');
    if (art) art.hidden = mode === 'video';
    if (slot) slot.hidden = mode === 'song';
    if (audio) audio.hidden = mode === 'video';
  }
  document.documentElement.dataset.wemaPlayerMode = mode;
}

async function mountYouTubeVideo(videoId) {
  if (!videoId) throw new Error('This video does not have a valid YouTube ID.');
  const slot = document.querySelector('#youtube-preview-slot');
  if (!slot) throw new Error('The video player area is unavailable.');
  destroyYouTube();
  pauseAndSuspendAudio();
  PLAYER_STATE.videoId = videoId;
  setModeUI('video');
  slot.hidden = false;
  const host = document.createElement('div');
  host.id = 'wema-youtube-player';
  host.className = 'wema-youtube-player-host';
  slot.replaceChildren(host);
  const YT = await ensureYouTubeApi();
  PLAYER_STATE.youtube = new YT.Player(host, {
    host: 'https://www.youtube-nocookie.com',
    videoId,
    playerVars: {
      enablejsapi: 1,
      origin: window.location.origin,
      playsinline: 1,
      rel: 0,
      modestbranding: 1
    },
    events: {
      onReady: event => {
        try { event.target.setVolume(80); } catch {}
        updateModePlaybackState();
      },
      onStateChange: () => updateModePlaybackState(),
      onError: event => {
        console.error('[WEMABEATZ] YouTube playback failed:', event.data);
        window.dispatchEvent(new CustomEvent('wema:player-error', {
          detail: { message: 'YouTube could not play this video. Check whether it is still publicly available.' }
        }));
      }
    }
  });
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
  document.querySelectorAll('[data-wema-play-toggle]').forEach(button => {
    button.textContent = playing ? 'Ⅱ' : '▶';
    button.setAttribute('aria-label',playing ? 'Pause playback' : 'Play playback');
  });
}

async function switchMode(mode) {
  if (mode !== 'song' && mode !== 'video') return;
  PLAYER_STATE.switching = true;
  try {
    if (mode === 'video') {
      const id = currentVideoId();
      if (!id) throw new Error('A YouTube video is not available for this track.');
      await mountYouTubeVideo(id);
    } else {
      destroyYouTube();
      pauseAndSuspendAudio();
      restoreSongAudio();
      PLAYER_STATE.videoId = currentVideoId() || PLAYER_STATE.videoId;
      setModeUI('song');
      updateModePlaybackState();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The playback mode could not be changed.';
    window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message}}));
  } finally {
    PLAYER_STATE.switching = false;
  }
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
  allAudio().forEach(audio => {
    try { audio.pause(); } catch {}
    audio.removeAttribute('src');
    audio.querySelectorAll('source').forEach(source => source.removeAttribute('src'));
    try { audio.load(); } catch {}
  });
  PLAYER_STATE.suspendedAudios.forEach(record=>{
    try { record.audio.pause(); } catch {}
    record.audio.removeAttribute('src');
    record.sources.forEach(source=>source.element.removeAttribute('src'));
    try { record.audio.load(); } catch {}
  });
  PLAYER_STATE.suspendedAudios.length=0;
  PLAYER_STATE.videoId = null;
  PLAYER_STATE.activeTrackKey = null;
  PLAYER_STATE.mode = 'song';
  document.documentElement.dataset.wemaPlayerMode = '';
  const root = document.querySelector('#expanded-player');
  root?.classList.remove('wema-mode-song','wema-mode-video');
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
  ensureMiniClose();
  bindAudioExclusion();
  const root=document.querySelector('#expanded-player');
  if(root && !root.dataset.wemaModeInitialised){
    root.dataset.wemaModeInitialised='true';
    const audio=root.querySelector('audio') || getMainAudio();
    const originalIframe=root.querySelector('#youtube-preview-slot iframe, iframe[src*="youtu"]');
    const videoId=extractVideoId(originalIframe?.src);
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
}

function initUnifiedPlayer() {
  if (PLAYER_STATE.observer) return;
  syncPlayerDom();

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
    const action=event.target.closest('[data-wema-player-action]');
    if(!action) return;
    const type=action.dataset.wemaPlayerAction;
    if(type==='toggle'){
      event.preventDefault();
      event.stopImmediatePropagation();
      playPause().catch(error=>window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message:error.message}})));
    } else if(type==='stop'){
      event.preventDefault();
      event.stopImmediatePropagation();
      stopAll();
    } else if(type==='previous' || type==='next'){
      clickExistingTransport(type);
    }
  },true);
  PLAYER_STATE.observer=new MutationObserver(() => syncPlayerDom());
  PLAYER_STATE.observer.observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener('click',event=>{
    const mode=event.target.closest('[data-wema-player-mode]');
    if(mode){ event.preventDefault(); switchMode(mode.dataset.wemaPlayerMode); return; }
    const action=event.target.closest('[data-wema-player-action]');
    if(action){
      event.preventDefault();
      if(action.dataset.wemaPlayerAction==='stop') stopAll();
      else if(action.dataset.wemaPlayerAction==='close-expanded'){
        const existing=document.querySelector('[data-action="close-player"]');
        if(existing) existing.click();
        else window.dispatchEvent(new CustomEvent('wema:player-expanded-close'));
      } else if(action.dataset.wemaPlayerAction==='toggle') {
        playPause().catch(error=>window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message:error.message}})));
      } else if(action.dataset.wemaPlayerAction==='next') {
        clickExistingTransport('next');
      } else if(action.dataset.wemaPlayerAction==='previous') {
        clickExistingTransport('previous');
      }
      return;
    }
    const toggle=event.target.closest('[data-wema-play-toggle]');
    if(toggle){ event.preventDefault(); playPause().catch(error=>window.dispatchEvent(new CustomEvent('wema:player-error',{detail:{message:error.message}}))); }
  });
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
  window.addEventListener('wema:player-stop',()=>{ if(PLAYER_STATE.timer){clearInterval(PLAYER_STATE.timer);PLAYER_STATE.timer=null;} });
  window.addEventListener('wema:player-start',()=>{ if(!PLAYER_STATE.timer)PLAYER_STATE.timer=window.setInterval(pollTime,200); });
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-action="play-track"]')){
      const bar=document.querySelector('#player-bar');
      if(bar){
        bar.hidden=false;
        delete bar.dataset.wemaDismissed;
        bar.setAttribute('aria-hidden','false');
      }
      setTimeout(()=>{
        const id=currentVideoId();
        const audio=getMainAudio();
        if(id && !hasSongSource()){
          switchMode('video');
        }else if(audio){
          destroyYouTube();
          restoreSongAudio();
          setModeUI('song');
        }
      },100);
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
  getState: () => ({ mode: PLAYER_STATE.mode, videoId: PLAYER_STATE.videoId })
});
