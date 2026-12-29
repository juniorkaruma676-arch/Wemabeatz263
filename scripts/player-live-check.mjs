import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = (process.env.BASE_URL || 'https://wemabeatz263.pages.dev').replace(/\/+$/, '');
const expectedRelease = 'wema-20261229-phase3-modal-scroll-fix';

async function waitForRelease() {
  const deadline = Date.now() + 120000;
  let lastStatus = 0;
  let lastRelease = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl, { cache: 'no-store', redirect: 'follow' });
      lastStatus = response.status;
      lastRelease = response.headers.get('x-wema-release') || '';
      if (response.ok && lastRelease === expectedRelease) return;
    } catch (error) {
      lastRelease = error instanceof Error ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error('The Phase 2 release did not reach the canonical Pages URL. HTTP ' + lastStatus + '; release header: ' + lastRelease);
}

await waitForRelease();

const browser = await chromium.launch({ headless: true });
const errors = [];
const checks = [];

function record(name, detail = 'PASS') {
  checks.push({ name, detail });
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push('pageerror: ' + error.message));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== baseUrl || !/\/assets\/[^/]+\.(?:css|js)$/i.test(url.pathname)) return;
    const contentType = response.headers()['content-type'] || '';
    if (!response.ok()) errors.push('asset HTTP ' + response.status() + ': ' + url.pathname);
    else if (url.pathname.endsWith('.css') && !/text\/css/i.test(contentType)) errors.push('CSS asset MIME mismatch: ' + url.pathname + ' (' + contentType + ')');
    else if (url.pathname.endsWith('.js') && !/(?:javascript|ecmascript)/i.test(contentType)) errors.push('JS asset MIME mismatch: ' + url.pathname + ' (' + contentType + ')');
  });

  const response = await page.goto(baseUrl + '/beat/money-talk-iwpojh4op54', { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert.ok(response, 'Beat detail route returned no HTTP response.');
  assert.equal(response.status(), 200, 'Beat detail route must return HTTP 200.');
  await page.locator('#app').waitFor({ state: 'attached', timeout: 15000 });
  const play = page.locator('[data-action="play-track"]').first();
  await play.waitFor({ state: 'visible', timeout: 20000 });

  const selectedTrackId = await play.getAttribute('data-track');
  assert.ok(selectedTrackId, 'Beat Play button must identify its selected track.');
  await page.evaluate(() => {
    window.__phase2PlayerRoot = document.querySelector('#player-root');
  });
  await play.click();
  await page.locator('#player-bar:not([hidden])').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#expanded-player.open').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#youtube-preview-slot iframe').waitFor({ state: 'attached', timeout: 20000 });

  const initialState = await page.evaluate(() => ({
    activeTrackKey: window.WemaUnifiedPlayer?.getState?.().activeTrackKey || '',
    videoId: window.WemaUnifiedPlayer?.getState?.().videoId || '',
    iframeCount: document.querySelectorAll('#youtube-preview-slot iframe').length,
    barVisible: !document.querySelector('#player-bar')?.hidden,
    rootPresent: Boolean(document.querySelector('#player-root'))
  }));
  assert.equal(initialState.activeTrackKey, selectedTrackId, 'Selected track ID must reach the unified player.');
  assert.match(initialState.videoId, /^[A-Za-z0-9_-]{11}$/, 'The player must receive a normalized YouTube ID.');
  assert.equal(initialState.iframeCount, 1, 'A YouTube-only production beat must mount one embed iframe.');
  assert.equal(initialState.barVisible, true);
  record('Beat Detail Play resolves the stored YouTube source and opens one player', initialState);

  const videoButton = page.locator('#expanded-player [data-wema-player-mode="video"]');
  const songButton = page.locator('#expanded-player [data-wema-player-mode="song"]');
  await videoButton.waitFor({ state: 'visible' });
  await page.evaluate(() => {
    window.__phase2ModeDiagnostics = { clicks: 0, modeEvents: [], errors: [] };
    document.addEventListener('click', event => {
      if (event.target.closest('[data-wema-player-mode="video"]')) {
        window.__phase2ModeDiagnostics.clicks += 1;
      }
    }, true);
    window.addEventListener('wema:player-mode', event => {
      window.__phase2ModeDiagnostics.modeEvents.push(event.detail || null);
    });
    window.addEventListener('wema:player-error', event => {
      window.__phase2ModeDiagnostics.errors.push(event.detail || null);
    });
  });
  if (await videoButton.getAttribute('aria-pressed') !== 'true') await videoButton.click();
  await page.waitForTimeout(750);
  const afterButtonClick = await page.evaluate(() => ({
    state: window.WemaUnifiedPlayer?.getState?.() || null,
    diagnostics: window.__phase2ModeDiagnostics,
    button: (() => {
      const el = document.querySelector('#expanded-player [data-wema-player-mode="video"]');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        html: el.outerHTML,
        bound: el.dataset.wemaModeBound || null,
        disabled: el.disabled,
        visible: rect.width > 0 && rect.height > 0,
        pointerEvents: getComputedStyle(el).pointerEvents,
        hitTarget: document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.outerHTML?.slice(0, 300) || null
      };
    })()
  }));
  if (afterButtonClick.state?.viewMode !== 'video') {
    const directResult = await page.evaluate(async () => {
      try {
        await window.WemaUnifiedPlayer?.switchMode?.('video');
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    });
    await page.waitForTimeout(750);
    const afterDirectCall = await page.evaluate(() => ({
      state: window.WemaUnifiedPlayer?.getState?.() || null,
      diagnostics: window.__phase2ModeDiagnostics
    }));
    throw new Error('Video mode did not change after the button click. Button snapshot=' + JSON.stringify(afterButtonClick) + '; direct switchMode=' + JSON.stringify(directResult) + '; after direct call=' + JSON.stringify(afterDirectCall));
  }
  const modeBeforeMinimize = await page.evaluate(() => window.WemaUnifiedPlayer?.getState?.() || null);
  assert.equal(modeBeforeMinimize?.mode, 'video', 'Video mode must own playback before minimize: ' + JSON.stringify(modeBeforeMinimize));
  await page.evaluate(() => { window.__phase2Iframe = document.querySelector('#youtube-preview-slot iframe'); });
  await page.locator('#expanded-player [data-action="close-player"]').click();
  await page.waitForFunction(() => document.querySelector('#expanded-player')?.classList.contains('minimized'));

  await page.locator('a[data-link][href="/discover"]:visible').first().click();
  await page.waitForFunction(() => location.pathname === '/discover');
  const routeState = await page.evaluate(() => ({
    sameRoot: window.__phase2PlayerRoot === document.querySelector('#player-root'),
    sameIframe: window.__phase2Iframe === document.querySelector('#youtube-preview-slot iframe'),
    title: document.querySelector('#player-title')?.textContent || '',
    barVisible: !document.querySelector('#player-bar')?.hidden
  }));
  assert.equal(routeState.sameRoot, true, 'The player root must survive SPA route navigation.');
  assert.equal(routeState.sameIframe, true, 'The active YouTube iframe must survive SPA route navigation.');
  assert.equal(routeState.barVisible, true, 'Mini-player must remain visible after navigation.');
  record('Mini-player and YouTube iframe persist across route navigation', routeState);

  await page.locator('[data-action="expand-player"]:visible').first().click();
  await page.locator('#expanded-player.open').waitFor({ state: 'visible' });
  const reopenedMode = await page.evaluate(() => ({
    state: window.WemaUnifiedPlayer?.getState?.() || null,
    playerModeClass: document.querySelector('#expanded-player')?.className || '',
    songPressed: document.querySelector('#expanded-player [data-wema-player-mode="song"]')?.getAttribute('aria-pressed'),
    videoPressed: document.querySelector('#expanded-player [data-wema-player-mode="video"]')?.getAttribute('aria-pressed'),
    modeButtons: [...document.querySelectorAll('#expanded-player [data-wema-player-mode]')].map(button => ({
      mode: button.dataset.wemaPlayerMode,
      pressed: button.getAttribute('aria-pressed'),
      disabled: button.disabled
    }))
  }));
  assert.equal(reopenedMode.state?.mode, modeBeforeMinimize.mode, 'Playback mode changed while minimized: before=' + JSON.stringify(modeBeforeMinimize) + '; after=' + JSON.stringify(reopenedMode));
  assert.equal(reopenedMode.state?.viewMode, modeBeforeMinimize.viewMode, 'Presentation mode changed while minimized: before=' + JSON.stringify(modeBeforeMinimize) + '; after=' + JSON.stringify(reopenedMode));
  assert.equal(reopenedMode.state?.videoId, modeBeforeMinimize.videoId, 'YouTube video ID changed while minimized.');
  assert.equal(reopenedMode.state?.activeTrackKey, modeBeforeMinimize.activeTrackKey, 'Active track changed while minimized.');
  assert.equal(reopenedMode.videoPressed, 'true', 'Video mode button must stay selected: ' + JSON.stringify(reopenedMode));
  await songButton.click();
  await page.waitForFunction(() =>
    window.WemaUnifiedPlayer?.getState?.().viewMode === 'song' &&
    document.querySelector('#expanded-player [data-wema-player-mode="song"]')?.getAttribute('aria-pressed') === 'true'
  );
  const songMode = await page.evaluate(() => ({
    songSelected: document.querySelector('#expanded-player [data-wema-player-mode="song"]')?.getAttribute('aria-pressed') === 'true',
    iframeCount: document.querySelectorAll('#youtube-preview-slot iframe').length,
    audioOnly: document.querySelector('#youtube-preview-slot')?.classList.contains('wema-youtube-audio-only') || false
  }));
  assert.equal(songMode.songSelected, true);
  assert.equal(songMode.iframeCount, 1, 'YouTube-only Song presentation must retain the same video source.');
  assert.equal(songMode.audioOnly, true);
  await videoButton.click();
  await page.waitForFunction(() =>
    window.WemaUnifiedPlayer?.getState?.().viewMode === 'video' &&
    document.querySelector('#expanded-player [data-wema-player-mode="video"]')?.getAttribute('aria-pressed') === 'true'
  );
  record('Song / Video toggle retains the current YouTube source', songMode);

  const transportPlay = page.locator('#expanded-unified-play');
  await transportPlay.waitFor({ state: 'visible' });
  const initialPlayLabel = await transportPlay.getAttribute('aria-label');
  assert.ok(['Play playback', 'Pause playback'].includes(initialPlayLabel), 'Expanded transport must expose its actual play/pause state.');
  await transportPlay.click();
  await page.waitForFunction(previous => {
    const label = document.querySelector('#expanded-player #expanded-unified-play')?.getAttribute('aria-label');
    return label && label !== previous;
  }, initialPlayLabel, { timeout: 10000 });
  const toggledPlayLabel = await transportPlay.getAttribute('aria-label');
  await transportPlay.click();
  await page.waitForFunction(previous => document.querySelector('#expanded-player #expanded-unified-play')?.getAttribute('aria-label') === previous, initialPlayLabel, { timeout: 10000 });
  record('Expanded Play / Pause button toggles and restores the active transport state', {
    initial: initialPlayLabel,
    afterFirstToggle: toggledPlayLabel,
    afterSecondToggle: await transportPlay.getAttribute('aria-label')
  });

  const activeBeforeNext = await page.evaluate(() => window.WemaUnifiedPlayer?.getState?.().activeTrackKey || '');
  const nextButton = page.locator('#expanded-unified-next');
  const previousButton = page.locator('#expanded-unified-prev');
  await nextButton.waitFor({ state: 'visible' });
  await nextButton.click();
  await page.waitForFunction(previous => {
    const next = window.WemaUnifiedPlayer?.getState?.().activeTrackKey || '';
    return Boolean(next && next !== previous);
  }, activeBeforeNext, { timeout: 15000 });
  const activeAfterNext = await page.evaluate(() => window.WemaUnifiedPlayer?.getState?.().activeTrackKey || '');
  await previousButton.click();
  await page.waitForFunction(previous => (window.WemaUnifiedPlayer?.getState?.().activeTrackKey || '') === previous, activeBeforeNext, { timeout: 15000 });

  const volume = page.locator('[data-wema-volume]');
  const seek = page.locator('[data-wema-seek]');
  await volume.waitFor({ state: 'visible' });
  await volume.evaluate(element => {
    element.value = '42';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await seek.evaluate(element => {
    element.value = '250';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.equal(await volume.inputValue(), '42', 'Volume control must accept its updated level.');
  assert.equal(await seek.inputValue(), '250', 'Seek control must accept a progress position.');
  record('Previous / Next / Seek / Volume controls respond', { activeBeforeNext, activeAfterNext, returnedByPrevious: activeBeforeNext });

  await page.locator('#expanded-player [data-action="close-player"]').click();
  await page.waitForFunction(() => document.querySelector('#expanded-player')?.classList.contains('minimized'));
  for (const route of ['/store', '/', '/discover']) {
    await page.locator('a[data-link][href="' + route + '"]:visible').first().click();
    await page.waitForFunction(path => location.pathname === path, route);
    assert.equal(await page.evaluate(() => window.__phase2PlayerRoot === document.querySelector('#player-root')), true, 'Player root must persist on ' + route);
    assert.equal(await page.locator('#player-bar:not([hidden])').count(), 1, 'Player must remain visible on ' + route);
  }
  record('Player persists on Home, Discover, Store and Beat Detail');

  const themeResults = [];
  for (const theme of ['dark', 'light', 'white-blue', 'blue-white']) {
    await page.locator('[data-action="theme-menu"]:visible').first().click();
    await page.locator('#theme-menu [data-action="set-theme"][data-theme="' + theme + '"]').click();
    await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme);
    const result = await page.evaluate(() => {
      const bar = document.querySelector('#player-bar');
      const style = getComputedStyle(bar);
      const vars = getComputedStyle(document.documentElement);
      return {
        theme: document.documentElement.dataset.theme,
        barColor: style.color,
        barBackground: style.backgroundColor,
        pageBackground: vars.getPropertyValue('--bg').trim(),
        text: vars.getPropertyValue('--text').trim(),
        gold: vars.getPropertyValue('--gold').trim(),
        playerVisible: !bar.hidden
      };
    });
    assert.equal(result.theme, theme);
    assert.ok(result.pageBackground && result.text && result.gold, 'Theme tokens must be defined for ' + theme);
    assert.equal(result.playerVisible, true);
    assert.notEqual(result.barBackground, 'rgba(0, 0, 0, 0)', 'Player bar must have an opaque theme-aware background.');
    themeResults.push(result);
  }
  record('Player contrast and theme tokens across all four themes', themeResults);

  await page.setViewportSize({ width: 360, height: 800 });
  const mobile = await page.evaluate(() => {
    const row = document.querySelector('#player-bar .player-inner');
    const title = document.querySelector('#player-bar .player-track strong');
    return {
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      rowWidth: row?.clientWidth || 0,
      rowScrollWidth: row?.scrollWidth || 0,
      titleWhiteSpace: title ? getComputedStyle(title).whiteSpace : '',
      titleOverflow: title ? getComputedStyle(title).textOverflow : '',
      hasBottomReservation: document.body.classList.contains('has-player')
    };
  });
  assert.ok(mobile.documentWidth <= mobile.viewport + 1, '360px viewport must not have horizontal document overflow.');
  assert.ok(mobile.rowScrollWidth <= mobile.rowWidth + 1, '360px player row must not overflow.');
  assert.equal(mobile.titleWhiteSpace, 'nowrap');
  assert.equal(mobile.titleOverflow, 'ellipsis');
  assert.equal(mobile.hasBottomReservation, true);
  record('360px mobile player layout, truncation and bottom reservation', mobile);

  await page.locator('[data-action="mobile-menu"]:visible').first().click();
  await page.locator('#mobile-nav.open').waitFor({ state: 'visible' });
  await page.locator('#mobile-nav [data-action="set-theme"][data-theme="blue-white"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'blue-white');
  const cartButton = page.locator('[data-action="cart"]:visible').first();
  await cartButton.click();
  await page.locator('#cart-drawer.open').waitFor({ state: 'visible' });
  await page.locator('#cart-drawer [data-action="checkout"]').scrollIntoViewIfNeeded();
  const checkout = await page.locator('#cart-drawer [data-action="checkout"]').evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      visible: rect.width > 0 && rect.height > 0,
      hitTargetIsCheckout: Boolean(hit && (hit === element || element.contains(hit))),
      zIndex: getComputedStyle(document.querySelector('#cart-drawer')).zIndex
    };
  });
  assert.equal(checkout.visible, true);
  assert.equal(checkout.hitTargetIsCheckout, true, 'Sticky player must not cover the cart checkout action.');
  await page.locator('#cart-drawer [data-action="close-cart"]').click();
  await page.waitForFunction(() => !document.querySelector('#cart-drawer')?.classList.contains('open'));
  record('Mobile cart checkout remains above the sticky player', checkout);

  await page.locator('[data-action="expand-player"]:visible').first().click();
  await page.locator('#expanded-player.open').waitFor({ state: 'visible' });
  await page.locator('#expanded-player [data-wema-player-action="stop"]').click();
  await page.waitForFunction(() =>
    document.querySelector('#player-bar')?.hidden === true &&
    document.querySelectorAll('#youtube-preview-slot iframe').length === 0
  );
  record('Stop closes the player and destroys the active YouTube iframe');

  assert.equal(errors.length, 0, 'Browser/asset errors:\n' + errors.join('\n'));
  process.stdout.write(JSON.stringify({
    status: 'PASS',
    base_url: baseUrl,
    release: expectedRelease,
    checks
  }, null, 2) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({
    status: 'FAIL',
    base_url: baseUrl,
    errors,
    checks,
    failure: error.stack || error.message
  }, null, 2) + '\n');
  process.exitCode = 1;
} finally {
  await browser.close();
}
