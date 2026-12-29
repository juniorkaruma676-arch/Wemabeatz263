import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = (process.env.BASE_URL || 'https://wemabeatz263.pages.dev').replace(/\/+$/, '');
const expectedRelease = 'wema-20261229-phase3-modal-scroll-fix';
async function waitForRelease() {
  const deadline = Date.now() + 120000;
  let status = 0;
  let marker = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl, { cache: 'no-store', redirect: 'follow' });
      status = response.status;
      marker = response.headers.get('x-wema-release') || '';
      if (response.ok && marker === expectedRelease) return;
    } catch (error) {
      marker = error instanceof Error ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error('Phase 3 production deployment not ready. HTTP ' + status + '; marker=' + marker);
}
await waitForRelease();

const browser = await chromium.launch({ headless: true });
const errors = [];
const checks = [];
function record(name, detail) { checks.push({ name, detail: detail ?? 'PASS' }); }
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push('console: ' + message.text()); });

  const routes = [
    '/', '/discover', '/store', '/bulk', '/about', '/placements', '/services',
    '/contact', '/collab', '/terms', '/royalties', '/account', '/admin',
    '/beat/1-rifle-uofqqz0u_7k', '/beat/surrender-ynoqmri2wbo',
    '/reset-password?token=phase3-smoke-token-12345678901234567890'
  ];
  for (const path of routes) {
    const response = await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
    assert.ok(response, 'No response for ' + path);
    assert.equal(response.status(), 200, 'Direct route did not return HTTP 200: ' + path);
    const requestedPath = new URL(path, baseUrl).pathname;
    assert.equal(new URL(page.url()).pathname, requestedPath, 'Cloudflare must preserve the requested path and query route: requested=' + path + '; final=' + page.url());
    await page.locator('#app').waitFor({ state: 'attached', timeout: 15000 });
    if (path.startsWith('/beat/')) {
      await page.locator('#main-content').waitFor({ state: 'visible' });
      const body = (await page.locator('#main-content').innerText()).toLowerCase();
      assert.ok(!body.includes('beat not found'), 'Published beat returned Beat not found: ' + path);
    }
    if (path.startsWith('/reset-password')) {
      try {
        await page.locator('#password-update-form').waitFor({ state: 'attached', timeout: 20000 });
      } catch (error) {
        const resetState = await page.evaluate(() => ({
          href: location.href,
          pathname: location.pathname,
          readyState: document.readyState,
          heading: document.querySelector('#main-content h1')?.textContent || '',
          title: document.title,
          loaderHidden: document.querySelector('#app-loader')?.classList.contains('done') || false,
          appText: (document.querySelector('#app')?.innerText || '').slice(0, 1200),
          formCount: document.querySelectorAll('#password-update-form').length,
          formMarkup: document.querySelector('#main-content')?.innerHTML.slice(0, 3000) || ''
        }));
        throw new Error('Reset route did not finish rendering after startup: ' + JSON.stringify(resetState) + '; wait=' + error.message);
      }
      assert.equal(await page.locator('#password-update-form').count(), 1, 'Reset route must render exactly one page form.');
      assert.equal(await page.locator('#active-modal').count(), 0, 'Reset route must not stack a modal over the page.');
    }
    record('Direct hard-refresh route ' + path, response.status());
  }

  const beatMetadataResponse = await page.request.get(baseUrl + '/beat/1-rifle-uofqqz0u_7k');
  assert.equal(beatMetadataResponse.status(), 200, 'Beat metadata Function must preserve the published beat page response.');
  const beatMetadataHtml = await beatMetadataResponse.text();
  assert.match(
    beatMetadataHtml,
    /<link rel="canonical" href="https:\/\/wemabeatz263\.pages\.dev\/beat\/1-rifle-uofqqz0u_7k">/i,
    'Beat metadata Function must inject the canonical URL for the published beat.'
  );
  record('Beat metadata Pages Function returns canonical HTML metadata', beatMetadataResponse.status());

  await page.goto(baseUrl + '/terms#privacy', { waitUntil: 'domcontentloaded' });
  await page.locator('#privacy').waitFor({ state: 'attached' });
  await page.waitForFunction(() => Math.abs(document.querySelector('#privacy')?.getBoundingClientRect().top || 0) < 180, null, { timeout: 10000 });
  record('Terms Privacy anchor scrolls on direct visit');

  await page.goto(baseUrl + '/store', { waitUntil: 'domcontentloaded' });
  await page.locator('#store-search').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelectorAll('.genre-filter [data-action="genre"]').length >= 2);
  const genreLabels = await page.locator('.genre-filter [data-action="genre"]').allTextContents();
  assert.ok(genreLabels.some(label => /Dancehall Riddim\s*\(125\)/i.test(label)), 'Dancehall Riddim count must be live: ' + JSON.stringify(genreLabels));
  assert.ok(genreLabels.some(label => /Traphall\s*\(41\)/i.test(label)), 'Traphall count must be live: ' + JSON.stringify(genreLabels));
  assert.ok(genreLabels.some(label => /Afro-Dancehall\s*\(4\)/i.test(label)), 'Afro-Dancehall count must be live: ' + JSON.stringify(genreLabels));
  assert.equal(genreLabels.length, 4, 'Only All plus the three populated genres should appear: ' + JSON.stringify(genreLabels));
  assert.ok(genreLabels.every(label => !/\(0\)/.test(label)), 'Empty genre tabs must not be rendered.');
  record('Beat Store shows only populated genres and live counts', genreLabels);

  await page.locator('#store-search').fill('1 RIFLE');
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.track-card')];
    return cards.length > 0 && cards.some(card => card.innerText.toLowerCase().includes('1 rifle'));
  }, null, { timeout: 15000 });
  await page.locator('#store-sort').selectOption('price-low');
  assert.equal(await page.locator('#store-sort').inputValue(), 'price-low');
  await page.locator('#store-sort').selectOption('price-high');
  await page.locator('#store-sort').selectOption('popular');
  await page.locator('#store-sort').selectOption('newest');
  record('Search and all four store sort modes respond');

  await page.locator('[data-action="list-filter"][data-filter="favorites"]').click();
  await page.locator('#active-modal').waitFor({ state: 'visible' });
  await page.locator('#active-modal [data-action="close-modal"]').click();
  await page.locator('[data-action="list-filter"][data-filter="liked"]').click();
  await page.locator('#active-modal').waitFor({ state: 'visible' });
  await page.locator('#active-modal [data-action="close-modal"]').click();
  record('My favourites and Liked require sign-in instead of silently doing nothing');

  await page.locator('#store-search').fill('no-such-wemabeatz-release-999999');
  await page.locator('[data-action="reset-store-filters"]').waitFor({ state: 'visible' });
  await page.locator('[data-action="reset-store-filters"]').click();
  await page.waitForFunction(() => document.querySelector('#store-search')?.value === '');
  record('Empty search result offers a working Reset filters action');

  const selectedThemes = [];
  for (const theme of ['dark', 'light', 'white-blue', 'blue-white']) {
    await page.locator('[data-action="theme-menu"]:visible').first().click();
    await page.locator('#theme-menu [data-action="set-theme"][data-theme="' + theme + '"]').click();
    await page.waitForFunction(value => document.documentElement.dataset.theme === value, theme);
    const contrast = await page.evaluate(() => {
      const modal = getComputedStyle(document.querySelector('.form-card') || document.body);
      const tokens = getComputedStyle(document.documentElement);
      return {
        theme: document.documentElement.dataset.theme,
        background: modal.backgroundColor,
        text: modal.color,
        panel: tokens.getPropertyValue('--panel').trim(),
        textToken: tokens.getPropertyValue('--text').trim()
      };
    });
    assert.equal(contrast.theme, theme);
    assert.ok(contrast.panel && contrast.textToken);
    selectedThemes.push(contrast);
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'blue-white', 'Theme must survive a hard refresh.');
  record('All four themes apply and selected theme persists after refresh', selectedThemes);

  await page.goto(baseUrl + '/beat/1-rifle-uofqqz0u_7k', { waitUntil: 'domcontentloaded' });
  await page.locator('[data-action="buy-beat-license"]').first().waitFor({ state: 'visible', timeout: 15000 });
  const shareLinks = await page.locator('.beat-share-links a').allTextContents();
  for (const platform of ['WhatsApp', 'Facebook', 'X', 'Telegram', 'YouTube Studio', 'Instagram', 'TikTok']) {
    assert.ok(shareLinks.some(label => label.includes(platform)), 'Missing beat share destination: ' + platform);
  }
  await page.locator('[data-action="share-beat"]').click();
  await page.locator('.toast').filter({ hasText: 'Copied!' }).waitFor({ state: 'visible', timeout: 8000 });
  record('Beat Detail exposes all seven share destinations and Copy beat link confirms');

  await page.locator('[data-action="buy-beat-license"]').first().click();
  await page.locator('#cart-drawer.open').waitFor({ state: 'visible' });
  await page.locator('#cart-terms-accept').waitFor({ state: 'visible' });
  await page.locator('#cart-drawer [data-action="checkout"]').click();
  await page.locator('#cart-terms-error').waitFor({ state: 'visible' });
  const cartLicense = page.locator('#cart-drawer [data-cart-license]');
  assert.equal(await cartLicense.count(), 1, 'A saleable beat with licences must expose a cart licence selector.');
  const originalPrice = await page.evaluate(() => JSON.parse(localStorage.getItem('wb-cart') || '[]')[0]?.price_cents);
  const premium = await cartLicense.locator('option').evaluateAll(options => options.find(option => /premium/i.test(option.textContent || ''))?.value || '');
  assert.ok(premium, 'Premium licence option must be available for this test beat.');
  await cartLicense.selectOption(premium);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('wb-cart') || '[]')[0]?.license_id === document.querySelector('[data-cart-license]')?.value);
  const cartBeforeRefresh = await page.evaluate(() => JSON.parse(localStorage.getItem('wb-cart') || '[]'));
  assert.notEqual(Number(cartBeforeRefresh[0].price_cents), Number(originalPrice), 'Changing the licence must update the stored unit price.');
  const subtotalText = await page.locator('#cart-subtotal').textContent();
  assert.ok(subtotalText && subtotalText.includes((Number(cartBeforeRefresh[0].price_cents) / 100).toFixed(2)), 'Displayed subtotal must match the selected licence.');
  assert.equal(cartBeforeRefresh.length, 1, 'Cart must contain the selected beat.');
  assert.ok(Number(cartBeforeRefresh[0].price_cents) >= 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-action="cart"]:visible').first().click();
  await page.locator('#cart-drawer.open').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#cart-items .cart-row').count(), 1, 'Cart line must survive refresh.');
  await page.locator('#cart-drawer [data-action="remove-cart"]').click();
  assert.equal(await page.locator('#cart-items .cart-row').count(), 0);
  await page.locator('#cart-drawer [data-action="close-cart"]').click();
  await page.locator('[data-action="buy-beat-license"]').first().click();
  await page.locator('#cart-drawer.open').waitFor({ state: 'visible' });
  await page.locator('#cart-drawer [data-action="clear-cart"]').click();
  assert.equal(await page.locator('#cart-items .cart-row').count(), 0);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('wb-cart') || '[]')), [], 'Clear cart must empty persisted cart state.');
  await page.locator('#cart-drawer [data-action="close-cart"]').click();
  record('Cart requires Terms consent, edits licence, persists, recalculates subtotal, removes item and clears basket');

  await page.goto(baseUrl + '/collab', { waitUntil: 'domcontentloaded' });
  await page.locator('#collab-form').waitFor({ state: 'visible' });
  await page.locator('#collab-form [type="submit"]').click();
  await page.locator('[data-collab-error="name"]').waitFor({ state: 'visible' });
  await page.locator('[data-collab-error="email"]').waitFor({ state: 'visible' });
  await page.locator('[data-collab-error="details"]').waitFor({ state: 'visible' });
  await page.locator('[data-collab-error="consent"]').waitFor({ state: 'visible' });
  const validation = await page.evaluate(() => ({
    consentName: document.querySelector('#collab-consent')?.name || '',
    detailsMinLength: document.querySelector('#collab-details')?.minLength || 0,
    noRequestSent: document.querySelector('#collab-form')?.dataset.submitting !== 'true'
  }));
  assert.equal(validation.consentName, 'consent');
  assert.equal(validation.detailsMinLength, 20);
  assert.equal(validation.noRequestSent, true);
  record('Collaboration form shows inline required-field and consent errors');

  const invalidResponse = await page.request.post(baseUrl + '/api/collabs', {
    data: {
      name: 'Phase 3 QA',
      email: 'qa@example.invalid',
      country: 'Zimbabwe',
      request_type: 'Collaboration',
      details: 'This request intentionally omits the required consent flag.',
      consent: false
    }
  });
  assert.equal(invalidResponse.status(), 400, 'Backend must reject collaboration without consent.');
  const invalidBody = await invalidResponse.json();
  assert.match(String(invalidBody.error || ''), /consent/i);
  record('Live collaboration endpoint rejects requests without consent', invalidResponse.status());

  const responseErrors = errors.filter(item => !/favicon|ResizeObserver loop limit exceeded/i.test(item));
  assert.deepEqual(responseErrors, [], 'Browser console errors: ' + responseErrors.join(' | '));
  process.stdout.write(JSON.stringify({
    status: 'PASS',
    base_url: baseUrl,
    release: expectedRelease,
    checks,
    console_errors: responseErrors
  }, null, 2) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({
    status: 'FAIL',
    base_url: baseUrl,
    checks,
    errors,
    failure: error.stack || error.message
  }, null, 2) + '\n');
  process.exitCode = 1;
} finally {
  await browser.close();
}
