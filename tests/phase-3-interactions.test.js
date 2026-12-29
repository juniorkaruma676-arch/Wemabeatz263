import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('Cloudflare Pages native SPA fallback preserves UI paths while only /api is routed to Functions', async () => {
  const redirects = await read('public/_redirects');
  const routes = await read('public/_routes.json');
  const activeRules = redirects.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  assert.deepEqual(activeRules, [], 'UI redirects to /index.html canonicalize the request to / and must not be configured.');
  assert.match(redirects, /native SPA fallback/);
  assert.ok(routes.includes('/api'));
  assert.ok(routes.includes('/api/*'));
  assert.ok(routes.includes('/beat/*'), 'Beat metadata requests must invoke functions/beat/[slug].js.');
});

test('public beat detail lookup resolves slug, database ID and YouTube ID from the canonical catalogue', async () => {
  const main = await read('src/main.js');
  assert.match(main, /function beatPage\(slugOrId\)/);
  assert.match(main, /currentCatalogue\(\)\.find\(item =>[\s\S]*?String\(item\.slug \|\| ''\) === lookup[\s\S]*?String\(item\.id \|\| ''\) === lookup[\s\S]*?String\(item\.youtube_video_id \|\| ''\) === lookup/);
});

test('store genre filters are derived from populated catalogue genres and display accurate counts', async () => {
  const main = await read('src/main.js');
  assert.match(main, /function genreCounts\(\)[\s\S]*?currentCatalogue\(\)\.forEach/);
  assert.match(main, /function genreFilterMarkup\(\)[\s\S]*?item\.count/);
  assert.match(main, /data-genre="All">All Beats \(' \+ total \+ '\)/);
  assert.doesNotMatch(main, /\[\.\.\.BEAT_GENRES,\.\.\.currentCatalogue\(\)/);
  assert.match(main, /data-action="reset-store-filters"/);
  assert.match(main, /state\.sort = event\.target\.value/);
  assert.match(main, /state\.favourites\.has\(track\.id\)/);
  assert.match(main, /state\.likes\.has\(track\.id\)/);
});

test('missing and malformed BPM values are never rendered as undefined, null or NaN', async () => {
  const main = await read('src/main.js');
  assert.match(main, /function formatBpm\(value\)/);
  assert.match(main, /return bpm \+ ' BPM'/);
  assert.match(main, /formatBpm\(track\.bpm\)/);
  assert.match(main, /formatBpm\(beat\.bpm\)/);
});

test('cart supports local persistence, one editable licence per beat, subtotal and Terms consent', async () => {
  const main = await read('src/main.js');
  assert.match(main, /storageGet\('wb-cart'/);
  assert.match(main, /storageSet\('wb-cart'/);
  assert.match(main, /data-cart-license/);
  assert.match(main, /Cart licence updated\./);
  assert.match(main, /cartSubtotalCents\(\)/);
  assert.match(main, /cart-terms-accept/);
  assert.match(main, /if \(!cartTerms\?\.checked\)/);
  assert.match(main, /data-action="remove-cart"/);
  assert.match(main, /data-action="clear-cart"/);
  assert.match(main, /data-action="checkout"/);
  assert.match(main, /if \(existing\)[\s\S]*?existing\.license_id = license\.id/);
});

test('beat detail share actions copy a stable link and open all named destinations', async () => {
  const main = await read('src/main.js');
  const share = main.slice(main.indexOf('function beatShareMarkup'), main.indexOf('function beatPage'));
  for (const label of ['WhatsApp','Facebook','X','Telegram','YouTube Studio','Instagram','TikTok']) assert.ok(share.includes(label), 'Missing share destination ' + label);
  assert.match(share, /data-action="share-copy-open"/);
  assert.match(main, /else if\(action==='share-beat'\)[\s\S]*?toast\('Copied!'/);
  assert.match(main, /else if\(action==='share-copy-open'\)/);
});

test('theme selection is restricted to four palettes and persisted in localStorage', async () => {
  const main = await read('src/main.js');
  const css = await read('src/styles.css');
  assert.match(main, /function safeTheme\(value\) \{ return \['dark','light','white-blue','blue-white'\]/);
  assert.match(main, /theme: safeTheme\(storageGet\('wb-theme','dark'\)\)/);
  assert.match(main, /storageSet\('wb-theme',state\.theme\)/);
  assert.ok(css.includes(':root{'), 'Default Dark & Gold theme must define root tokens.');
  for (const theme of ['light','white-blue','blue-white']) assert.ok(css.includes(':root[data-theme="' + theme + '"]'), 'Theme missing: ' + theme);
  assert.match(css, /\.modal\{[^}]*background:var\(--panel\)/);
  assert.match(css, /\.toast\{[^}]*background:var\(--panel\)/);
});

test('collaboration page requires consent and provides inline errors for required fields', async () => {
  const main = await read('src/main.js');
  const collab = main.slice(main.indexOf('function collabPage'), main.indexOf('function termsPage'));
  for (const field of ['name','email','request_type','details','consent']) assert.ok(collab.includes('name="' + field + '"'), 'Missing collab field ' + field);
  assert.match(collab, /minlength="20"/);
  assert.match(collab, /data-collab-error="details"/);
  assert.match(collab, /data-collab-error="consent"/);
  assert.match(main, /function validateCollabForm\(form\)/);
  assert.match(main, /form\.dataset\.submitting === 'true'/);
  assert.ok(main.includes("api('/api/collabs'"), 'Collaboration form must submit to the production API endpoint.');
  assert.match(main, /email_notifications_sent/);
});

test('collaboration backend enforces consent and 20-character details and persists audit evidence', async () => {
  const endpoint = await read('functions/api/collabs.js');
  const admin = await read('functions/api/admin/collabs.js');
  const migration = await read('migrations/0009_collaboration_consent_audit.sql');
  assert.match(endpoint, /const consent = body\.consent === true/);
  assert.match(endpoint, /details\.length < 20/);
  assert.match(endpoint, /if \(!consent\)/);
  assert.match(endpoint, /consent_accepted_at,consent_version/);
  assert.match(endpoint, /Promise\.allSettled/);
  assert.match(admin, /consent_accepted_at,consent_version/);
  assert.match(migration, /ADD COLUMN consent_accepted_at TEXT/);
  assert.match(migration, /ADD COLUMN consent_version TEXT/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM/i);
});

test('contact subject query parameters and Terms privacy hash are preserved by SPA navigation', async () => {
  const main = await read('src/main.js');
  assert.match(main, /function navigate\(path, options = \{\}\)/);
  assert.match(main, /target\.search/);
  assert.match(main, /target\.hash/);
  assert.match(main, /Enquiry topic:/);
  assert.match(main, /encodeURIComponent\(subject \|\| 'WEMABEATZ enquiry'\)/);
  assert.match(main, /id="privacy"/);
  assert.match(main, /location\.hash[\s\S]*?scrollIntoView/);
});

test('password reset hard refresh renders a first-class page rather than a missing modal overlay', async () => {
  const main = await read('src/main.js');
  const redirects = await read('public/_redirects');
  assert.match(main, /else if \(path === '\/reset-password'\) content = passwordResetPage\(\)/);
  assert.match(main, /function passwordResetPage\(\)/);
  assert.match(main, /function passwordRecoveryFormMarkup\(token = ''\)/);
  assert.match(redirects, /native SPA fallback/i);
  assert.deepEqual(redirects.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')), []);
  assert.doesNotMatch(main, /location\.pathname === '\/reset-password'\)[\s\S]*?showPasswordRecoveryForm/);
});

test('closing a modal restores the exact pre-modal scroll position after focus restoration', async () => {
  const main = await read('src/main.js');
  assert.match(main, /let modalReturnScrollY = 0/);
  assert.match(main, /modalReturnScrollY = Math\.max\(0, window\.scrollY/);
  assert.match(main, /const restoreScrollY = modalReturnScrollY/);
  assert.match(main, /modalReturnFocus\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /window\.scrollTo\(\{ left: 0, top: restoreScrollY, behavior: 'auto' \}\)/);
  assert.match(main, /requestAnimationFrame\(\(\) => \{[\s\S]*?restoreModalScroll\(\)/);
});

test('all statically rendered data-action controls have a delegated action handler', async () => {
  const main = await read('src/main.js');
  const actions = [...main.matchAll(/data-action=["']([^"']+)["']/g)].map(match => match[1]);
  const unique = [...new Set(actions)];
  const missing = unique.filter(action => !main.includes("action==='" + action + "'") && !main.includes('action === "' + action + '"'));
  assert.deepEqual(missing, [], 'Unwired data-action controls: ' + missing.join(', '));
});
