import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = (process.env.BASE_URL || 'https://wemabeatz263.pages.dev').replace(/\/+$/, '');
const routes = [
  '/',
  '/discover',
  '/store',
  '/bulk',
  '/beat/money-talk-iwpojh4op54',
  '/about',
  '/placements',
  '/services',
  '/contact',
  '/collab',
  '/terms',
  '/royalties',
  '/account',
  '/admin'
];

async function waitForLatestDeployment() {
  const expectedRelease = "wema-20261229-phase3-modal-scroll-fix";
  const deadline = Date.now() + 120000;
  let lastStatus = 0;
  let lastRelease = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl, { redirect: 'follow', cache: 'no-store' });
      lastStatus = response.status;
      lastRelease = response.headers.get('x-wema-release') || '';
      if (response.ok && lastRelease === expectedRelease) return;
    } catch (error) {
      lastRelease = error.message || String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error('Latest Pages deployment did not reach the canonical host before browser verification. HTTP ' + lastStatus + '; release marker: ' + lastRelease.slice(0, 300));
}

await waitForLatestDeployment();

const browser = await chromium.launch({ headless: true });
const errors = [];
const results = [];

function record(label, detail) {
  results.push({ label, detail });
}

async function restoredLock(page, label) {
  const state = await page.evaluate(() => ({
    modalOpen: document.body.classList.contains('modal-open'),
    bodyPosition: document.body.style.position,
    bodyOverflow: document.body.style.overflow,
    htmlOverflow: document.documentElement.style.overflow
  }));
  assert.equal(state.modalOpen, false, label + ': body.modal-open remained after closing');
  assert.notEqual(state.bodyPosition, 'fixed', label + ': body remained position:fixed');
  assert.notEqual(state.bodyOverflow, 'hidden', label + ': body overflow remained hidden');
  assert.notEqual(state.htmlOverflow, 'hidden', label + ': html overflow remained hidden');
}

async function open(page, path) {
  const response = await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
  assert.ok(response, 'No HTTP response for ' + path);
  assert.equal(response.status(), 200, path + ' returned HTTP ' + response.status());
  await page.locator('#app').waitFor({ state: 'attached', timeout: 15000 });
  await page.waitForTimeout(250);
  const bodyText = await page.locator('body').innerText();
  assert.equal(bodyText.includes('! c is not a function'), false, path + ' exposed the known application crash');
  assert.equal(bodyText.includes('Supabase server key is not configured.'), false, path + ' exposed the missing server-key error toast');
  record('route ' + path, response.status());
}

const desktop = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
desktop.on('request', request => {
  if (/supabase\.co\/auth|\/auth\/v1\/(?:authorize|token|user)/i.test(request.url())) {
    errors.push('Unexpected Supabase Auth request: ' + request.url());
  }
});
desktop.on('pageerror', error => errors.push('pageerror: ' + error.message));
desktop.on('response', response => {
  if (response.status() === 401) {
    const url = response.url();
    if (!/\/api\/auth\/(?:me|login)$/.test(new URL(url).pathname)) {
      errors.push('Unexpected HTTP 401: ' + url);
    }
  }
});
desktop.on('console', message => {
  if (message.type() === 'error' && !/server responded with a status of 401/i.test(message.text())) {
    errors.push('console: ' + message.text());
  }
});

try {
  for (const route of routes) await open(desktop, route);

  await open(desktop, '/');

  const authHealthResponse = await desktop.request.get(baseUrl + '/api/auth/health');
  const authHealthText = await authHealthResponse.text();
  let authHealthBody;
  try { authHealthBody = JSON.parse(authHealthText); } catch { authHealthBody = authHealthText; }
  record('GET /api/auth/health', { status: authHealthResponse.status(), body: authHealthBody });
  assert.equal(authHealthResponse.status(), 200, 'Auth health endpoint must return HTTP 200 when D1 is available.');
  assert.equal(authHealthBody?.d1, true, 'D1 health probe must succeed.');
  for (const key of ['google_client_id_set', 'google_client_secret_set', 'resend_set', 'email_from_set', 'site_url']) {
    assert.equal(typeof authHealthBody?.[key], 'boolean', 'Health field must be boolean: ' + key);
  }
  assert.deepEqual(Object.keys(authHealthBody).sort(), [
    'd1', 'email_from_set', 'google_client_id_set', 'google_client_secret_set', 'resend_set', 'site_url'
  ].sort(), 'Auth health exposes boolean flags only.');

  const googleResponse = await desktop.request.get(baseUrl + '/api/auth/google?next=%2F', { maxRedirects: 0 });
  const googleLocation = googleResponse.headers().location || null;
  const googleText = await googleResponse.text();
  let googleBody;
  try { googleBody = JSON.parse(googleText); } catch { googleBody = googleText; }
  record('GET /api/auth/google (redirects disabled)', {
    status: googleResponse.status(),
    location: googleLocation,
    body: googleBody
  });
  assert.ok([302, 503].includes(googleResponse.status()), 'Google OAuth must redirect to Google or report missing production credentials explicitly.');
  if (googleResponse.status() === 302) {
    assert.match(googleLocation || '', /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    assert.match(googleLocation || '', /redirect_uri=https%3A%2F%2Fwemabeatz263\.pages\.dev%2Fapi%2Fauth%2Fcallback/);
    assert.match(googleLocation || '', /code_challenge_method=S256/);
  }

  const registerProbe = await desktop.request.post(baseUrl + '/api/auth/register', {
    data: {},
    headers: { origin: baseUrl }
  });
  const registerProbeText = await registerProbe.text();
  record('POST /api/auth/register invalid-body route probe', { status: registerProbe.status(), body: registerProbeText });
  assert.equal(registerProbe.status(), 400, 'Registration endpoint must parse and validate JSON instead of returning an SPA document.');

  const loginProbe = await desktop.request.post(baseUrl + '/api/auth/login', {
    data: {},
    headers: { origin: baseUrl }
  });
  const loginProbeText = await loginProbe.text();
  record('POST /api/auth/login invalid-body route probe', { status: loginProbe.status(), body: loginProbeText });
  assert.equal(loginProbe.status(), 400, 'Login endpoint must parse and validate JSON instead of returning an SPA document.');

  await desktop.locator('.site-footer').waitFor({ state: 'attached', timeout: 20000 });
  await desktop.locator('a[href="https://www.youtube.com/@Prod.Wemabeatz263"]').first().waitFor({ state: 'attached', timeout: 10000 });
  const verifiedExternalLinks = [
    'https://www.youtube.com/@Prod.Wemabeatz263',
    'https://instagram.com/prod.wemabeatz',
    'https://tiktok.com/@prod.wemabeatz',
    'https://www.beatstars.com/Prodby_Wema',
    'mailto:wemabeatz263@gmail.com'
  ];
  for (const href of verifiedExternalLinks) {
    const count = await desktop.locator('a[href="' + href + '"]').count();
    const actual = await desktop.locator('a[href*="youtube.com"]').evaluateAll(elements => elements.map(element => element.getAttribute('href')));
    assert.ok(count > 0, 'Missing verified external destination: ' + href + '; current YouTube hrefs: ' + JSON.stringify(actual));
  }
  record('Official social and support destinations', 'PASS');
  await desktop.locator('[data-action="auth"]:visible').first().click();
  await desktop.locator('#auth-form').waitFor({ state: 'visible' });
  assert.equal(await desktop.locator('.google-login').innerText(), 'Continue with Google');
  await desktop.locator('#auth-tab-signup').click();
  await desktop.locator('#auth-terms').waitFor({ state: 'visible' });
  assert.equal(await desktop.locator('#auth-terms').getAttribute('required'), '');
  assert.equal(await desktop.locator('.google-login').isVisible(), true);
  assert.equal(await desktop.locator('#auth-form a.auth-terms-link[href="/terms"]').count(), 1);
  assert.equal(await desktop.locator('#auth-form a.auth-terms-link[href="/terms#privacy"]').count(), 1);

  await desktop.locator('#auth-tab-login').click();
  await desktop.locator('#auth-form').waitFor({ state: 'visible' });
  await desktop.locator('#auth-email').fill('wema-live-wrong-' + Date.now() + '@example.invalid');
  await desktop.locator('#auth-password').fill('WrongPassword123!');
  await desktop.evaluate(() => {
    document.documentElement.dataset.wemaSubmitCaptured = 'false';
    document.addEventListener('click', event => {
      if (event.target?.closest('#auth-form button[type="submit"]')) {
        document.documentElement.dataset.wemaSubmitCaptured = 'true';
      }
    }, true);
  });
  const loginResponsePromise = desktop.waitForResponse(
    response => new URL(response.url()).pathname === '/api/auth/login',
    { timeout: 15000 }
  ).catch(() => null);
  await desktop.locator('#auth-form button[type="submit"]').click();
  const loginResponse = await loginResponsePromise;
  const loginResponseText = loginResponse ? await loginResponse.text() : null;
  record('Email login request diagnostic', {
    submitButtonClickEvent: await desktop.locator('html').getAttribute('data-wema-submit-captured'),
    responseStatus: loginResponse?.status() || null,
    responseBody: loginResponseText
  });
  if (!loginResponse) throw new Error('Email login submit did not issue POST /api/auth/login.');
  await desktop.locator('#auth-error').waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await desktop.locator('#auth-error').innerText(), /Email or password was not accepted/i);
  assert.equal(await desktop.locator('#active-modal').isVisible(), true);
  record('Email login form submit / visible D1 invalid-credentials response', 'PASS');

  await desktop.locator('#auth-tab-signup').click();
  await desktop.locator('#auth-terms').waitFor({ state: 'visible' });
  await desktop.locator('[data-action="close-modal"]').click();
  await desktop.locator('#active-modal').waitFor({ state: 'detached' });
  await restoredLock(desktop, 'Account modal');
  record('Sign In / Create Account tabs / Google button / Terms links', 'PASS');

  const googlePage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await open(googlePage, '/');
  await googlePage.locator('[data-action="auth"]:visible').first().click();
  await googlePage.locator('.google-login').waitFor({ state: 'visible' });
  await googlePage.route('https://accounts.google.com/**', route => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><title>Google OAuth navigation intercepted by browser test</title><main>Google OAuth redirect reached.</main>'
  }));
  const googleStartRequestPromise = googlePage.waitForRequest(request => request.url().includes('/api/auth/google?next='));
  await googlePage.locator('.google-login').click();
  const googleStartRequest = await googleStartRequestPromise;
  const googleStartResponse = await googleStartRequest.response();
  assert.ok(googleStartResponse, 'Google button did not receive an HTTP response from Cloudflare.');
  assert.equal(googleStartResponse.status(), 302, 'Google button must trigger a Cloudflare 302 redirect.');
  assert.match(googleStartResponse.headers().location || '', /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  const googleDestination = new URL(googleStartResponse.headers().location || '');
  assert.equal(googleDestination.origin, 'https://accounts.google.com');
  assert.equal(googleDestination.pathname, '/o/oauth2/v2/auth');
  assert.equal(googleDestination.searchParams.get('redirect_uri'), 'https://wemabeatz263.pages.dev/api/auth/callback');
  assert.equal(googleDestination.searchParams.get('code_challenge_method'), 'S256');
  record('Continue with Google receives a valid PKCE redirect from Cloudflare', {
    status: googleStartResponse.status(),
    destination: googleDestination.origin + googleDestination.pathname,
    redirect_uri: googleDestination.searchParams.get('redirect_uri'),
    pkce: googleDestination.searchParams.get('code_challenge_method')
  });
  await googlePage.close();

  await desktop.evaluate(() => {
    window.__searchScrollTrace = [{ phase: 'before-scroll', y: window.scrollY }];
    window.addEventListener('scroll', () => {
      window.__searchScrollTrace.push({ phase: 'scroll-event', y: window.scrollY, time: performance.now() });
    }, { passive: true });
    window.scrollTo(0, Math.min(320, document.documentElement.scrollHeight - window.innerHeight));
  });
  const initialScroll = await desktop.evaluate(() => {
    window.__searchScrollTrace.push({ phase: 'before-click', y: window.scrollY });
    return window.scrollY;
  });

  await desktop.locator('[data-action="focus-search"]').click();
  await desktop.locator('#global-search').waitFor({ state: 'visible' });
  await desktop.evaluate(() => window.__searchScrollTrace.push({
    phase: 'after-open',
    y: window.scrollY,
    headerTop: document.querySelector('.site-header')?.getBoundingClientRect().top,
    searchButtonTop: document.querySelector('[data-action="focus-search"]')?.getBoundingClientRect().top
  }));
  const searchFont = await desktop.locator('#global-search').evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
  assert.ok(searchFont >= 16, 'Search input font-size must be at least 16px.');
  await desktop.locator('#global-search').fill('Traphall');
  assert.equal(await desktop.locator('body').evaluate(element => element.classList.contains('modal-open')), true);
  await desktop.evaluate(() => window.__searchScrollTrace.push({ phase: 'before-close', y: window.scrollY }));
  await desktop.locator('#active-modal [data-action="close-modal"]').click();
  await desktop.locator('#active-modal').waitFor({ state: 'detached' });
  await restoredLock(desktop, 'Search');
  const traceAfter = await desktop.evaluate(() => {
    window.__searchScrollTrace.push({ phase: 'after-close', y: window.scrollY });
    return window.__searchScrollTrace;
  });
  const afterSearchScroll = await desktop.evaluate(() => window.scrollY);
  const searchScrollDelta = Math.abs(afterSearchScroll - initialScroll);
  assert.ok(searchScrollDelta <= 3, 'Search modal did not restore the original scroll position. initial=' + initialScroll + ', after=' + afterSearchScroll + ', delta=' + searchScrollDelta + ', trace=' + JSON.stringify(traceAfter));
  record('Search modal / scroll restore', 'PASS');

  await desktop.locator('[data-action="notifications"]').click();
  await desktop.locator('.auth-context-notice').waitFor({ state: 'visible' });
  assert.equal(
    (await desktop.locator('.auth-context-notice').innerText()).trim(),
    'Sign in to view your notifications, receipts, and Account Inbox.'
  );
  await desktop.locator('[data-action="close-modal"]').click();
  await restoredLock(desktop, 'Notification Bell');
  record('Logged-out Notification Bell prompt', 'PASS');

  await desktop.locator('[data-action="cart"]').click();
  await desktop.locator('#cart-drawer.open').waitFor({ state: 'visible' });
  assert.equal(await desktop.locator('#cart-drawer [data-action="checkout"]').isDisabled(), true);
  assert.equal(await desktop.locator('#cart-drawer [data-action="clear-cart"]').isDisabled(), true);
  assert.equal(await desktop.locator('#cart-subtotal').innerText(), '$0.00');
  await desktop.locator('#cart-drawer [data-action="close-cart"]').click();
  await desktop.waitForFunction(() => !document.querySelector('#cart-drawer')?.classList.contains('open'));
  await restoredLock(desktop, 'Cart drawer');
  record('Empty cart / subtotal / scroll restore', 'PASS');

  const authMe = await desktop.request.get(baseUrl + '/api/auth/me');
  assert.equal(authMe.status(), 401, 'A logged-out D1 session must return HTTP 401.');
  const authMeBody = await authMe.json();
  assert.equal(authMeBody.authenticated, false, 'A logged-out D1 session must report unauthenticated.');
  assert.equal(authMeBody.user, null, 'A logged-out request must not return a user.');
  const google = await desktop.request.get(baseUrl + '/api/auth/google', { maxRedirects: 0 });
  assert.ok([302, 503].includes(google.status()), 'Google OAuth should redirect when configured or return explicit 503 while secrets are absent; got ' + google.status());
  if (google.status() === 302) {
    assert.match(google.headers().location || '', /^https:\/\/accounts\.google\.com\//);
  } else {
    const body = await google.json();
    assert.match(body.error || '', /Google sign-in is not configured/i);
  }
  const protectedOrders = await desktop.request.get(baseUrl + '/api/commerce/orders');
  assert.equal(protectedOrders.status(), 401, 'Unauthenticated D1 orders must return HTTP 401.');
  record('D1 auth / Google route / protected commerce route', {
    authMe: authMe.status(), google: google.status(), orders: protectedOrders.status()
  });

  await desktop.setViewportSize({ width: 360, height: 800 });
  await open(desktop, '/');
  await desktop.locator('.site-header .nav-actions [data-action="notifications"]').waitFor({ state: 'visible', timeout: 20000 });
  await desktop.locator('.site-header .nav-actions [data-action="cart"]').waitFor({ state: 'visible', timeout: 20000 });
  await desktop.locator('.site-header .nav-actions [data-action="mobile-menu"]').waitFor({ state: 'visible', timeout: 20000 });
  const mobile360 = await desktop.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    headerHeight: document.querySelector('.site-header')?.getBoundingClientRect().height || 0
  }));
  assert.ok(mobile360.scrollWidth <= mobile360.width + 1, '360px layout has horizontal overflow.');
  const mobileHeaderTargets = await desktop.locator('.nav-actions .icon-btn').evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      return { width: box.width, height: box.height, label: element.getAttribute('aria-label') || '' };
    }).filter(target => target.width > 0 && target.height > 0)
  );
  const mobileHeaderState = await desktop.evaluate(() => {
    const selectors = ['[data-action="notifications"]','[data-action="cart"]','[data-action="mobile-menu"]'];
    return selectors.map(selector => {
      const element = document.querySelector(selector);
      if (!element) return { selector, missing: true };
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        selector,
        className: element.className,
        display: style.display,
        visibility: style.visibility,
        pointerEvents: style.pointerEvents,
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
        right: rect.right,
        inViewport: rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight,
        parentDisplay: getComputedStyle(element.parentElement).display,
        parentWidth: element.parentElement.getBoundingClientRect().width
      };
    });
  });
  assert.ok(mobileHeaderTargets.length >= 3, 'Mobile header should expose bell, cart and menu controls. icons=' + JSON.stringify(mobileHeaderTargets) + '; requiredControls=' + JSON.stringify(mobileHeaderState));
  for (const target of mobileHeaderTargets) {
    assert.ok(target.width >= 44 && target.height >= 44, 'Mobile header tap target is smaller than 44px: ' + JSON.stringify(target));
  }
  await desktop.locator('[data-action="mobile-menu"]:visible').first().click();
  await desktop.locator('#mobile-nav.open').waitFor({ state: 'visible' });
  assert.ok(await desktop.locator('#mobile-nav.open').isVisible());
  await desktop.locator('#mobile-nav [data-action="mobile-menu"]').click();
  await desktop.waitForFunction(() => !document.querySelector('#mobile-nav')?.classList.contains('open'));
  await restoredLock(desktop, 'Mobile menu');
  await open(desktop, '/store');
  const mobileSearch = desktop.locator('#store-search');
  if (await mobileSearch.count()) {
    const mobileSearchFont = await mobileSearch.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
    assert.ok(mobileSearchFont >= 16, '360px mobile store search input must be at least 16px.');
  }
  record('360px Android viewport / menu / input zoom', mobile360);

  await desktop.setViewportSize({ width: 390, height: 844 });
  await open(desktop, '/store');
  const mobile390 = await desktop.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth
  }));
  assert.ok(mobile390.scrollWidth <= mobile390.width + 1, '390px layout has horizontal overflow.');
  record('390px mobile viewport', mobile390);

  await desktop.setViewportSize({ width: 1440, height: 960 });
  await open(desktop, '/beat/money-talk-iwpojh4op54');
  const playButton = desktop.locator('[data-action="play-track"]').first();
  if (await playButton.count()) {
    await playButton.click();
    await desktop.locator('#player-bar:not([hidden])').waitFor({ state: 'visible', timeout: 15000 });
    const expandedPlayer = desktop.locator('#expanded-player.open');
    if (await expandedPlayer.count() === 0) {
      await desktop.locator('[data-action="expand-player"]:visible').first().click();
    }
    await desktop.locator('#expanded-player.open').waitFor({ state: 'visible' });
    await desktop.locator('[data-wema-player-mode="video"]').waitFor({ state: 'visible' });
    const videoAlreadySelected = await desktop.locator('[data-wema-player-mode="video"]').getAttribute('aria-pressed') === 'true';
    if (!videoAlreadySelected) await desktop.locator('[data-wema-player-mode="video"]').click();
    await desktop.locator('#wema-youtube-player iframe').waitFor({ state: 'attached', timeout: 20000 });
    const mediaState = await desktop.evaluate(() => ({
      iframes: document.querySelectorAll('#youtube-preview-slot iframe, #expanded-player iframe').length,
      activeAudio: Array.from(document.querySelectorAll('audio')).filter(audio => audio.currentSrc || audio.getAttribute('src') || audio.querySelector('source[src]')).length,
      videoSelected: document.querySelector('[data-wema-player-mode="video"]')?.getAttribute('aria-pressed') === 'true'
    }));
    assert.ok(mediaState.iframes >= 1, 'Video mode must mount a YouTube iframe.');
    assert.equal(mediaState.activeAudio, 0, 'Video mode must not retain a sourced audio element.');
    assert.equal(mediaState.videoSelected, true);
    const miniBar = await desktop.locator('#player-bar .player-inner').evaluate(node => ({
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth
    }));
    assert.ok(miniBar.scrollWidth <= miniBar.clientWidth + 1, 'Desktop mini-player bar overflows its row.');
    await desktop.setViewportSize({ width: 360, height: 800 });
    const mobileMiniBar = await desktop.locator('#player-bar .player-inner').evaluate(node => ({
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
      trackWhiteSpace: getComputedStyle(node.querySelector('.player-track strong')).whiteSpace
    }));
    assert.ok(mobileMiniBar.scrollWidth <= mobileMiniBar.clientWidth + 1, '360px mini-player bar overflows its single row.');
    assert.equal(mobileMiniBar.trackWhiteSpace, 'nowrap', 'Mini-player title must remain on one line.');
    await desktop.setViewportSize({ width: 1440, height: 960 });
    await desktop.locator('#expanded-player [data-wema-player-action="stop"]').click();
    await desktop.waitForFunction(() =>
      document.querySelectorAll('#youtube-preview-slot iframe, #expanded-player iframe').length === 0 &&
      !document.querySelector('#expanded-player')?.classList.contains('open')
    );
    await restoredLock(desktop, 'Expanded player stop');
    record('Player Video mutual exclusion / desktop + 360px mini-player / stop', { ...mediaState, mobileMiniBar });
  } else {
    record('Player end-to-end', 'SKIPPED: no play control rendered for the selected beat.');
  }

  assert.equal(errors.length, 0, 'Browser console/page errors:\n' + errors.join('\n'));
  process.stdout.write(JSON.stringify({
    status: 'PASS',
    base_url: baseUrl,
    browser: 'Chromium',
    viewports: [1440, 360, 390],
    routes: routes.length,
    checks: results
  }, null, 2) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({
    status: 'FAIL',
    base_url: baseUrl,
    errors,
    completed_checks: results,
    failure: error.stack || error.message
  }, null, 2) + '\n');
  process.exitCode = 1;
} finally {
  await browser.close();
}
