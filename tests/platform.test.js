import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BULK_PACKS, LICENSE_DEFAULTS, CONFIG } from '../src/config.js';

import { parseYouTubeAtomFeed } from '../functions/api/catalog.js';
import { extractVideoId, durationSeconds, cleanTitle, parseBpm, parseKey, parseArtists } from '../functions/api/admin/youtube-lookup.js';


const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function walk(dir) {
  const out = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === '.git' || item.name === 'dist') continue;
    const full = join(dir, item.name);
    if (item.isDirectory()) out.push(...await walk(full));
    else if (item.isFile() && full.endsWith('.js')) out.push(full);
  }
  return out;
}

test('unified player stop event closes the expanded dialog and releases its modal lock', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  assert.match(main, /window\.addEventListener\('wema:player-stop',[\s\S]*?closeExpandedPlayer\(true\)/);
  assert.match(main, /if \(wasOpen\) ModalLockManager\.unlock\('player'\)/);
});

test('Phase 2 production player browser check passes Node syntax validation', async () => {
  const script = join(root, 'scripts/player-live-check.mjs');
  const result = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('all JavaScript modules pass Node syntax validation', async () => {
  const files = await walk(root);
  assert.ok(files.length >= 15, `expected at least 15 JavaScript files, found ${files.length}`);
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${file}\n${result.stderr || result.stdout}`);
  }
});

test('all published consumer prices end in .99', () => {
  for (const pack of BULK_PACKS) assert.equal(pack.price % 100, 99, `${pack.name} must end in .99`);
  for (const license of LICENSE_DEFAULTS.filter(item => item.price != null)) assert.equal(license.price % 100, 99, `${license.name} must end in .99`);
  assert.equal(CONFIG.contacts.whatsappNumber, '+263713057303');
  assert.equal(CONFIG.contacts.callNumber, '+263784762920');
});

test('bulk package definitions match the supplied promotion artwork', () => {
  assert.deepEqual(BULK_PACKS.map(p => [p.beats, p.price]), [[5,9999],[10,17499],[20,29999],[30,39999],[50,59999]]);
});

test('YouTube URL parser accepts watch, short, shorts, music and raw IDs but rejects other hosts', () => {
  const id = 'dQw4w9WgXcQ';
  assert.equal(extractVideoId(id), id);
  assert.equal(extractVideoId('https://youtu.be/' + id), id);
  assert.equal(extractVideoId('https://www.youtube.com/watch?v=' + id), id);
  assert.equal(extractVideoId('https://www.youtube.com/shorts/' + id), id);
  assert.equal(extractVideoId('https://music.youtube.com/watch?v=' + id), id);
  assert.equal(extractVideoId('https://youtube.com/embed/' + id), id);
  assert.throws(() => extractVideoId('https://example.com/watch?v=' + id), /Only YouTube/);
  assert.throws(() => extractVideoId('https://youtube.com/watch?v=bad'), /valid video ID/);
});

test('YouTube metadata parser extracts duration, BPM, key, artist tags and a clean title', () => {
  assert.equal(durationSeconds('PT2M58S'), 178);
  assert.equal(durationSeconds('PT1H2M3S'), 3723);
  assert.equal(durationSeconds('invalid'), null);
  const title = '[FREE] 2026 Night Ride | Skippa x Feloni19 Type Beat | BPM: 103 | Key: E minor';
  assert.equal(cleanTitle(title), 'Night Ride');
  assert.equal(parseBpm(title), 103);
  assert.equal(parseKey(title), 'E minor');
  assert.deepEqual(parseArtists(title), ['Skippa','Feloni19']);
  assert.equal(parseBpm('Beat tempo 39 BPM'), null);
});

test('YouTube catalogue REST request does not retain the previous 100-video cap', async () => {
  const catalog = await readFile(join(root, 'functions/api/catalog.js'), 'utf8');
  assert.match(catalog, /youtube_imports\?privacy_status=eq\.public[\s\S]*?limit=1000/);
  assert.doesNotMatch(catalog, /youtube_imports\?privacy_status=eq\.public[\s\S]*?limit=100(?:&|'|`)/);
  assert.match(catalog, /rpc\/filter_public_youtube_video_ids/);
  assert.match(catalog, /visibleDatabaseVideos = \(databaseVideos \|\| \[\]\)\.filter/);
});


test('suppressed YouTube videos are excluded from both persisted catalogue rows and RSS fallback', async () => {
  const catalog = await readFile(join(root, 'functions/api/catalog.js'), 'utf8');
  const migration = await readFile(join(root, 'supabase/migrations/20261228130000_wemabeatz263_suppressed_youtube_public_filter.sql'), 'utf8');
  assert.match(catalog, /rpc\/filter_public_youtube_video_ids/);
  assert.match(catalog, /candidateVideoIds/);
  assert.match(catalog, /visibleVideoIds\.has\(video\.video_id\)/);
  assert.match(migration, /security definer[\s\S]*?set search_path = ''/);
  assert.match(migration, /not exists[\s\S]*?public\.suppressed_youtube_ids[\s\S]*?s\.is_active = true/);
  assert.match(migration, /grant execute on function public\.filter_public_youtube_video_ids\(text\[\]\) to anon, authenticated/);
  assert.doesNotMatch(migration, /select\s+video_id\s+from\s+public\.suppressed_youtube_ids/i);
});

test('YouTube sync Worker skips suppressed IDs before fetching or importing metadata', async () => {
  const worker = await readFile(join(root, 'youtube-sync-worker/src/index.js'), 'utf8');
  assert.match(worker, /suppressed_youtube_ids\?is_active=eq\.true&video_id=in\./);
  assert.match(worker, /const ids=discoveredIds\.filter\(id=>!suppressedIds\.has\(id\)\)/);
  assert.match(worker, /suppressed:suppressedCount/);
  assert.ok(worker.indexOf('suppressed_youtube_ids?') < worker.indexOf('videos?part=snippet,statistics,status'));
});
test('My Account digital business card supports both faces, QR, vCard, PNG and print', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(main, /function businessCardMarkup\(/);
  assert.match(main, /business-card-front/);
  assert.match(main, /business-card-back/);
  assert.match(main, /api\.qrserver\.com\/v1\/create-qr-code/);
  assert.match(main, /VERSION:3\.0/);
  assert.match(main, /BEGIN:VCARD/);
  assert.match(main, /canvas\.toBlob/);
  assert.match(main, /window\.print\(\)/);
  assert.match(styles, /business-card-inner\.flipped/);
  assert.match(styles, /@media print/);
});

test('YouTube URL lookup and draft persistence use Cloudflare D1 administrator sessions', async () => {
  const lookup = await readFile(join(root, 'functions/api/admin/youtube-lookup.js'), 'utf8');
  const save = await readFile(join(root, 'functions/api/admin/youtube-save-draft.js'), 'utf8');
  const drafts = await readFile(join(root, 'functions/api/admin/youtube-drafts.js'), 'utf8');
  assert.match(lookup, /requireAdmin\(request, env\)/);
  assert.match(lookup, /env\.YOUTUBE_API_KEY/);
  assert.match(lookup, /fetchFromOembed/);
  assert.match(save, /requireD1Admin\(request, env\)/);
  assert.match(save, /INSERT INTO beats/);
  assert.match(save, /status: 'draft'/);
  assert.match(drafts, /requireD1Admin\(request, env\)/);
  assert.match(drafts, /youtube_video_id IS NOT NULL AND status='draft'/);
});

test('public YouTube Atom feed parsing returns real preview metadata only', () => {
  const xml = `<?xml version="1.0"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
      <entry>
        <yt:videoId>dQw4w9WgXcQ</yt:videoId>
        <title>RIFLE &amp; SCAM</title>
        <published>2026-12-20T10:00:00+00:00</published>
        <media:group>
          <media:description><![CDATA[Official WEMABEATZ instrumental]]></media:description>
          <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"/>
        </media:group>
      </entry>
      <entry><yt:videoId>not-a-video-id</yt:videoId><title>Invalid</title></entry>
    </feed>`;
  const videos = parseYouTubeAtomFeed(xml);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].video_id, 'dQw4w9WgXcQ');
  assert.equal(videos[0].title, 'RIFLE & SCAM');
  assert.equal(videos[0].description, 'Official WEMABEATZ instrumental');
  assert.equal(videos[0].thumbnail_url, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(videos[0].video_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(videos[0].privacy_status, 'public');
  assert.equal(Object.hasOwn(videos[0], 'price_cents'), false);
  assert.equal(Object.hasOwn(videos[0], 'licenses'), false);
});

test('YouTube RSS parser returns public preview metadata without sale rights', () => {
  const xml = `<?xml version="1.0"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
      <entry>
        <yt:videoId>dQw4w9WgXcQ</yt:videoId>
        <title>RIFLE &amp; SCAM</title>
        <published>2026-12-20T10:00:00+00:00</published>
        <media:group>
          <media:description><![CDATA[Official WEMABEATZ instrumental]]></media:description>
          <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"/>
        </media:group>
      </entry>
      <entry><yt:videoId>not-a-video-id</yt:videoId><title>Invalid item</title></entry>
    </feed>`;
  const videos=parseYouTubeAtomFeed(xml);
  assert.equal(videos.length,1);
  assert.equal(videos[0].video_id,'dQw4w9WgXcQ');
  assert.equal(videos[0].title,'RIFLE & SCAM');
  assert.equal(videos[0].description,'Official WEMABEATZ instrumental');
  assert.equal(videos[0].thumbnail_url,'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(videos[0].video_url,'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(videos[0].privacy_status,'public');
  assert.equal(Object.hasOwn(videos[0],'price_cents'),false);
  assert.equal(Object.hasOwn(videos[0],'licenses'),false);
});

test('database migration contains server-authoritative order and immutable ticket controls', async () => {
  const sql = await readFile(join(root, 'supabase/migrations/0001_wemabeatz.sql'), 'utf8');
  for (const token of [
    'enable row level security',
    'create or replace function public.create_order',
    'create or replace function public.issue_ticket_and_licences',
    'create trigger immutable_order_ticket_code',
    'create or replace function public.admin_review_manual_payment',
    'create or replace function public.admin_publish_beat',
    "bucket_id='beat-masters'",
    "v_template.code='premium'"
  ]) assert.ok(sql.toLowerCase().includes(token.toLowerCase()), `missing SQL control: ${token}`);
});

test('legacy download route is retired and the D1 R2 storage route checks approved purchase ownership', async () => {
  const legacy = await readFile(join(root, 'functions/api/download.js'), 'utf8');
  const storage = await readFile(join(root, 'functions/api/storage/[[route]].js'), 'utf8');
  assert.match(legacy, /, 410/);
  assert.match(legacy, /POST \/api\/storage\/sign-download/);
  assert.match(storage, /async function signDownload\(request,\s*env,\s*user\)/);
  assert.match(storage, /row\.status==='approved'/);
  assert.match(storage, /row\.payment_verification_status==='VERIFIED'/);
  assert.match(storage, /\['APPROVED','COMPLETED'\]\.includes\(row\.workflow_status\)/);
  assert.match(storage, /row\\.user_id===user\\.id\\|\\|isAdmin\\(user\\)/);
  assert.match(storage, /presignedUrl\\(env,'GET',row\\.object_key/);
});

test('health monitor treats GitHub public API rate limiting as a warning', async () => {
  const worker = await readFile(join(root, 'youtube-sync-worker/src/index.js'), 'utf8');
  assert.match(worker, /if \(response\.status === 403\)/);
  assert.match(worker, /status: 'warning'[\s\S]*?http_status: 403/);
  assert.match(worker, /GitHub API rate limit or access restriction/);
});

test('YouTube Worker imports every uploads-playlist page and supports the Supabase secret key', async () => {
  const worker = await readFile(join(root, 'youtube-sync-worker/src/index.js'), 'utf8');
  const wrangler = await readFile(join(root, 'youtube-sync-worker/wrangler.toml'), 'utf8');
  assert.ok(worker.includes('relatedPlaylists?.uploads'));
  assert.ok(worker.includes('playlistItems?'));
  assert.ok(worker.includes('videos?part=snippet,statistics,status'));
  assert.ok(worker.includes('while(true)'));
  assert.ok(worker.includes('env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(worker.includes("siteUrl + '/api/auth/health'"));
  assert.doesNotMatch(worker, /auth\/v1\/settings|supabase_auth_google/);
  assert.ok(worker.includes('apikey: apiKey'));
  assert.ok(worker.includes('platform_health_checks'));
  assert.ok(worker.includes('scheduledAt.getUTCMinutes() === 0'));
  assert.ok(wrangler.includes('crons = ["*/10 * * * *"]'));
  assert.ok(wrangler.includes('SUPABASE_SECRET_KEY'));
});

test('no private credentials are placed in browser config', async () => {
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  assert.doesNotMatch(config, /SERVICE_ROLE|YOUTUBE_API_KEY|SMTP_PASS/i);
  assert.match(config, /whatsappNumber/);
  assert.match(config, /paypal\.me/);
});


test('D1 admin inventory editing supports drafts, publish prerequisites and feature flags', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const endpoint = await readFile(join(root, 'functions/api/admin/beats/[[route]].js'), 'utf8');
  const migration = await readFile(join(root, 'migrations/0006_d1_admin_inventory_collaboration.sql'), 'utf8');
  assert.match(main, /state\.adminBeats\.find\(item=>item\.id===beatId\)\s*\|\|\s*state\.catalog\.beats\.find/);
  assert.match(main, /state\.adminTab === 'beats'/);
  assert.match(main, /data-action="feature-beat"/);
  assert.match(main, /api\('\/api\/admin\/beats\//);
  assert.match(endpoint, /requireD1Admin/);
  assert.match(endpoint, /beat_media/);
  assert.match(endpoint, /is_featured/);
  assert.match(migration, /ALTER TABLE beats ADD COLUMN is_featured/);
});

test('all static action controls have a delegated click handler', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const actions = new Set([...main.matchAll(/data-action=["']([^"']+)["']/g)].map(match => match[1]));
  const handlers = new Set([...main.matchAll(/action===['"]([^'"]+)['"]/g)].map(match => match[1]));
  for (const action of actions) assert.ok(handlers.has(action), `missing delegated click handler for ${action}`);
  assert.match(main, /action==='buy-track'/); // dynamic template action
});

test('WEMABEATZ responsive overlays and navigation have no header-flow expansion', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const css = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(main, /<div class="theme-wrap">/);
  assert.match(css, /\.theme-menu\s*\{[\s\S]*?position:absolute;[\s\S]*?top:calc\(100% \+ 8px\)/);
  assert.match(main, /unreadNotifications > 0 \?/);
  assert.match(main, /mobileMenu\(false\)/);
  assert.match(css, /\.mobile-menu-btn\{display:none!important\}/);
  assert.match(css, /@media\(min-width:1101px\)[\s\S]*?\.mobile-menu-btn\{display:none!important\}/);
  assert.match(main, /id="cart-drawer" class="drawer-layer" aria-hidden="true"/);
  assert.match(main, /document\.body\.classList\.add\('drawer-open'\)/);
  assert.match(css, /\.drawer\s*\{[\s\S]*?width:min\(420px,100vw\);[\s\S]*?max-width:100vw/);
});

test('search, sort, empty states and route toasts are accessible and null-safe', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const css = await readFile(join(root, 'src/styles.css'), 'utf8');
  const toast = await readFile(join(root, 'src/lib/toast.js'), 'utf8');
  assert.match(css, /\.search-modal-form \.search-field input\s*\{[\s\S]*?padding:13px 14px 13px 46px/);
  assert.match(css, /\.search-modal-form \.search-field:focus-within/);
  assert.match(main, /class="sort-select-wrap"/);
  assert.match(css, /\.toolbar-select\s*\{[\s\S]*?appearance:none/);
  assert.match(css, /\.select-chevron[\s\S]*?pointer-events:none/);
  assert.match(main, /if \(!Array\.isArray\(list\) \|\| !list\.length\)/);
  assert.match(main, /empty-state-actions/);
  assert.match(main, /clearToasts\(\)/);
  assert.match(toast, /export function clearToasts\(\)/);
});

test('brand assets, licensing language, empty catalogue and themes use consistent responsive styles', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const css = await readFile(join(root, 'src/styles.css'), 'utf8');
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  for (const brand of ['youtube','instagram','tiktok','whatsapp']) {
    assert.ok(main.includes("socialIcon('" + brand + "')"), `missing footer icon reference: ${brand}`);
  }
  assert.match(main, /class="footer-social-links"/);
  assert.match(css, /\.footer-social-links \.icon-btn\s*\{[\s\S]*?width:44px;[\s\S]*?height:44px/);
  assert.match(css, /\.ecocash-logo\s*\{[\s\S]*?padding:12px;[\s\S]*?object-fit:contain/);
  assert.match(css, /\.bulk-grid\{align-items:stretch\}/);
  assert.match(css, /\.bulk-card>button\{width:100%;margin-top:auto\}/);
  assert.match(css, /\.terms-copy\s*\{\s*font-family:inherit!important/);
  assert.match(main, /home-producer-photo/);
  assert.match(main, /Modern Traphall production/);
  assert.match(config, /const SUPPORT_EMAIL = 'wemabeatz263@gmail\.com'/);
  assert.match(config, /email: SUPPORT_EMAIL/);
  assert.match(config, /MP3 file delivery/);
  const starterPack = BULK_PACKS.find(pack => pack.id === 'starter');
  const artistPack = BULK_PACKS.find(pack => pack.id === 'artist');
  assert.ok(starterPack && artistPack);
  assert.ok(starterPack.features.some(feature => /MP3/.test(feature)));
  assert.ok(artistPack.features.some(feature => /MP3/.test(feature)));
  assert.ok(!starterPack.features.some(feature => /WAV/.test(feature)));
  assert.ok(!artistPack.features.some(feature => /WAV/.test(feature)));
});

test('Google sign-in is above email on both auth tabs with linked terms and privacy', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  const start = main.indexOf('function openAuth(tab =');
  const end = main.indexOf('async function handleAuthSubmit', start);
  assert.ok(start >= 0 && end > start);
  const auth = main.slice(start, end);
  assert.ok(auth.indexOf('Continue with Google') < auth.indexOf('OR CONTINUE WITH EMAIL'));
  assert.ok(auth.indexOf('OR CONTINUE WITH EMAIL') < auth.indexOf('id="auth-email"'));
  assert.match(auth, /href="\/terms"/);
  assert.match(auth, /href="\/terms#privacy"/);
  assert.doesNotMatch(auth, /Sign in with email below/);
  assert.match(config, /googleOAuthEnabled: String\(env\.VITE_GOOGLE_OAUTH_ENABLED \|\| 'true'\) === 'true'/);
});

test('Google OAuth button redirects directly to Cloudflare and the D1 callback resolves role', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const auth = await readFile(join(root, 'functions/api/auth/[[route]].js'), 'utf8');
  assert.match(main, /window\.location\.assign\('\/api\/auth\/google\?next='/);
  assert.match(main, /const identity = await api\('\/api\/auth\/me'\)/);
  assert.match(auth, /accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(auth, /code_challenge_method.*S256/);
  assert.match(auth, /siteOrigin\(env\) \+ '\/api\/auth\/callback'/);
  assert.match(auth, /\['admin', 'super_admin'\]\.includes\(user\.role\)/);
});

test('successful OAuth callback routes by the resolved PostgreSQL profile role', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /let callbackCompleted = false/);
  assert.match(main, /callbackDestination = await completeAuthCallback\(\);\s*callbackCompleted = true/);
  assert.match(main, /if \(callbackCompleted\) \{\s*const desiredDestination = callbackDestination \|\| \(state\.isAdmin \? '\/admin' : '\/account'\)/);
  assert.doesNotMatch(main, /if \(callbackDestination !== null\)/);
});

test('ModalLockManager reference-counts overlays, freezes/restores scroll and inerts background', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(main, /const ModalLockManager = \(\(\) => \{/);
  assert.match(main, /const owners = \[\]/);
  assert.match(main, /savedScrollY = Math\.max\(0, window\.scrollY/);
  assert.match(main, /fixedBodyLock = window\.matchMedia\?\.\('\(hover: none\) and \(pointer: coarse\)'\)\.matches === true/);
  assert.match(main, /if \(fixedBodyLock\) \{[\s\S]*?document\.body\.style\.setProperty\('position','fixed'[\s\S]*?document\.body\.style\.setProperty\('overflow','hidden'\)/);
  const beginLock = main.slice(main.indexOf('function beginLock'), main.indexOf('function endLock'));
  const mobileLockStart = beginLock.indexOf('if (fixedBodyLock)');
  const bodyOverflowLock = beginLock.indexOf("document.body.style.setProperty('overflow','hidden')");
  assert.ok(mobileLockStart >= 0 && bodyOverflowLock > mobileLockStart);
  assert.equal(beginLock.split("document.body.style.setProperty('overflow','hidden')").length - 1, 1);
  assert.match(main, /if \(fixedBodyLock\) \{\s*document\.documentElement\.style\.setProperty\('overflow','hidden'\)/);
  assert.match(main, /document\.body\.style\.setProperty\('position','fixed'\)/);
  assert.match(main, /element\.inert = true/);
  assert.match(main, /window\.scrollTo\(\{ left: 0, top: previousScroll, behavior: 'instant' \}\)/);
  assert.match(main, /requestAnimationFrame\(\(\) => \{[\s\S]*?requestAnimationFrame\(restoreScrollPosition\)/);
  assert.match(main, /ModalLockManager\.lock\('modal'\)/);
  assert.match(main, /ModalLockManager\.lock\('drawer'\)/);
  assert.match(main, /ModalLockManager\.lock\('mobile'\)/);
  assert.match(main, /ModalLockManager\.lock\('player'\)/);
  assert.match(styles, /overlay-background-inert/);
  assert.match(styles, /-webkit-overflow-scrolling:touch/);
});

test('overlay unlock preserves each overlay closed aria-hidden state', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.doesNotMatch(main, /previous\.ariaHidden = element\.getAttribute\('aria-hidden'\)/);
  assert.match(main, /reset\(\) \{[\s\S]*?owners\.length = 0;[\s\S]*?endLock\(\)/);
  assert.match(main, /function closeTransientOverlays\(\)/);
  assert.match(main, /function preparePageRender\(\)/);
  assert.match(main, /player\?\.setAttribute\('aria-hidden','true'\)/);
  assert.match(main, /player\.setAttribute\('aria-hidden','false'\)/);
  assert.match(main, /wasOpen\) ModalLockManager\.unlock\('player'\)/);
});

test('Escape closes only the topmost locked overlay', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const start = main.indexOf("document.addEventListener('keydown'");
  const end = main.indexOf("function safeAuthDestination", start);
  assert.ok(start >= 0 && end > start);
  const handler = main.slice(start, end);
  assert.match(handler, /const top = ModalLockManager\.top\(\)/);
  assert.match(handler, /if \(top === 'modal'\) \{ closeModal\(\)/);
  assert.match(handler, /if \(top === 'drawer'\) \{ closeDrawer\(\)/);
  assert.match(handler, /if \(top === 'mobile'\) \{ mobileMenu\(false\)/);
  assert.match(handler, /if \(top === 'player'\) \{ closeExpandedPlayer\(\)/);
  assert.doesNotMatch(handler, /closeModal\(\);closeDrawer\(\)/);
});

test('overlay route changes and app re-renders cannot retain a stale drawer/player/menu lock', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /function closeTransientOverlays\(\)[\s\S]*?ModalLockManager\.reset\(\)/);
  assert.match(main, /function preparePageRender\(\)[\s\S]*?ModalLockManager\.unlock\('player'\)/);
  assert.match(main, /ModalLockManager\.refresh\(\);\s*updateCartCount\(\)/);
  assert.match(main, /popstate',[\s\S]*?closeTransientOverlays\(\)/);
});

test('querySelectorAll results are normalised without relying on NodeList iteration', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /const qsa = \(selector, root = document\) => Array\.from\(root\.querySelectorAll\(selector\)\)/);
  assert.doesNotMatch(main, /const qsa = \(selector, root = document\) => \[\.\.\.root\.querySelectorAll/);
});

test('cart state updates redraw line prices, subtotal and empty-cart disabled states', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /function updateCartDrawerState\(\)[\s\S]*?items\.innerHTML=renderCartItems\(\)/);
  assert.match(main, /class="cart-line-price"/);
  assert.match(main, /id="cart-subtotal"/);
  assert.match(main, /b\.disabled=empty/);
  assert.match(main, /function cartSubtotalCents\(\)[\s\S]*?state\.cart\.reduce/);
});

test('expanded player has explicit minimize and full-stop controls; mini bar starts hidden', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  const css = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(main, /id="player-bar" class="player-bar" hidden aria-hidden="true"/);
  assert.match(main, /aria-label="Minimize player"/);
  assert.match(main, /class="icon-btn wema-player-exit" data-wema-player-action="stop"/);
  assert.match(player, /event\.stopImmediatePropagation\(\);\s*stopAll\(\)/);
  assert.match(css, /#player-bar\{position:fixed!important;left:0;right:0;bottom:0;z-index:1200\}/);
});

test('notification bell auth prompt explains account sign-in requirement', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /Sign in to view your notifications, receipts, and Account Inbox/);
});

test('signup terms link to website terms and the privacy section', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /href="\/terms"/);
  assert.match(main, /href="\/terms#privacy"/);
  assert.match(main, /<h3 id="privacy">13\. Privacy<\/h3>/);
});
test('admin credentials are never copied into the rebuilt project', async () => {
  const files = await walk(root);
  const contents = await Promise.all(files.filter(file => !file.includes('tests')).map(file => readFile(file, 'utf8')));
  const combined = contents.join('\n');
  assert.doesNotMatch(combined, /(?:const|let|var)\s+ADMIN_PASSWORD\s*=/i);
  assert.doesNotMatch(combined, /VITE_SUPABASE_SERVICE_ROLE_KEY/i);
});


test('consolidated v2 schema defines private collaborators, suppression and account inbox', async () => {
  const schema = await readFile(join(root, 'supabase/migrations/001_wemabeatz263_full_schema.sql'), 'utf8');
  const collaboratorStart = schema.indexOf('create or replace function public.get_public_beat_collaborator_credits');
  const collaboratorEnd = schema.indexOf('$function$;', collaboratorStart);
  assert.ok(collaboratorStart > 0 && collaboratorEnd > collaboratorStart);
  const publicCredits = schema.slice(collaboratorStart, collaboratorEnd);
  assert.match(schema, /create table if not exists public\.beat_collaborators/);
  assert.match(schema, /revoke all on public\.beat_collaborators from public,anon,authenticated/);
  assert.match(publicCredits, /returns table\(beat_id uuid,name text,role text,social_url text\)/);
  assert.doesNotMatch(publicCredits, /royalty_split_pct/);
  assert.match(schema, /create table if not exists public\.suppressed_youtube_ids/);
  assert.match(schema, /create table if not exists public\.inbox_messages/);
  assert.match(schema, /create policy inbox_messages_owner_or_admin_read/);
  assert.match(schema, /create policy suppressed_youtube_ids_admin_all/);
  assert.match(schema, /wema-documents/);
});

test('consolidated v2 schema defines atomic checkout and free-order security', async () => {
  const schema = await readFile(join(root, 'supabase/migrations/001_wemabeatz263_full_schema.sql'), 'utf8');
  for (const fn of [
    'public.approve_order_atomic',
    'public.auto_approve_free_order_atomic',
    'public.confirm_order_payment_atomic',
    'public.reject_order_atomic',
    'public.send_broadcast_notice',
    'public.submit_manual_payment_proof_v2',
    'public.generate_doc_code'
  ]) {
    assert.ok(schema.includes('function ' + fn + '('), 'missing SQL function: ' + fn);
  }
  assert.match(schema, /order\.payment_confirmed/);
  assert.match(schema, /order\.payment_rejected/);
  assert.match(schema, /request\.jwt\.claim\.sub|auth\.uid\(\)/);
  assert.match(schema, /legacy_profiles_protect_immutable_fields/);
});

test('public catalogue no longer selects the internal beat source column', async () => {
  const catalog = await readFile(join(root, 'functions/api/catalog.js'), 'utf8');
  assert.match(catalog, /youtube_video_id,status,is_featured/);
  assert.doesNotMatch(catalog, /youtube_video_id,source,status/);
  assert.doesNotMatch(catalog, /source_type/);
});


test('canonical YouTube beats render as store products with one licence CTA and a real starting price', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const start = main.indexOf('function trackCard(track,index=0) {');
  const end = main.indexOf('\nfunction ', start + 20);
  assert.ok(start >= 0 && end > start);
  const card = main.slice(start, end);
  assert.match(card, /const priceLabel = price == null \? 'Quote' : 'From ' \+ money\(price\)/);
  assert.match(card, /data-link>View licences<\/a>/);
  assert.doesNotMatch(card, /<span class="track-price">View licences<\/span>/);
  assert.match(card, /track\.featured_artist/);
  assert.match(card, /youtube_video_id/);
});

test('beat detail resolves canonical products by slug, UUID and YouTube video ID', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const beatApi = await readFile(join(root, 'functions/beat/[slug].js'), 'utf8');
  assert.match(main, /currentCatalogue\(\)\.find\(item =>[\s\S]*?String\(item\.slug \|\| ''\) === lookup[\s\S]*?String\(item\.id \|\| ''\) === lookup[\s\S]*?String\(item\.youtube_video_id \|\| ''\) === lookup/);
  assert.match(beatApi, /beats\?slug=eq\./);
  assert.match(beatApi, /beats\?id=eq\./);
  assert.match(beatApi, /beats\?youtube_video_id=eq\./);
  assert.match(beatApi, /status=eq\.published/);
});

test('bulk selection includes every published beat with an active matching licence', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const start = main.indexOf('function chooseBulk(');
  const end = main.indexOf('\nfunction ', start + 20);
  assert.ok(start >= 0 && end > start);
  const choose = main.slice(start, end);
  assert.match(choose, /b\.status==='published'/);
  assert.match(choose, /b\.licenses\|\|/);
  assert.match(choose, /pack\.license\.toLowerCase\(\)/);
  assert.match(main, /All published WEMABEATZ productions with an active matching licence are eligible/);
});

test('YouTube artwork is framed at 16:9 and duplicate Afro filter alias is removed', async () => {
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  assert.match(styles, /\.track-art\{aspect-ratio:16\/9;/);
  assert.match(styles, /\.track-art img\{width:100%;height:100%;object-fit:cover;object-position:center/);
  assert.match(styles, /-webkit-line-clamp:2/);
  assert.match(config, /Afrobeats/);
  assert.match(config, /Afro-Dancehall/);
  assert.doesNotMatch(config, /'Afro',/);
});

test('canonical catalogue retains YouTube IDs and public active licence pricing without source leakage', async () => {
  const catalog = await readFile(join(root, 'functions/api/catalog.js'), 'utf8');
  assert.match(catalog, /youtube_video_id/);
  assert.match(catalog, /beat_licenses/);
  assert.match(catalog, /min_price_cents/);
  assert.doesNotMatch(catalog, /youtube_video_id,source,status/);
  assert.doesNotMatch(catalog, /source_type/);
});


test('unified player enforces one active Song or Video source', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /PLAYER_STATE = \{/);
  assert.match(player, /async function mountYouTubeVideo/);
  assert.match(player, /function destroyYouTube\(\)/);
  assert.match(player, /function pauseAndSuspendAudio\(\)/);
  assert.match(player, /function restoreSongAudio\(\)/);
  assert.match(player, /host: 'https:\/\/www\.youtube-nocookie\.com'/);
  assert.match(player, /enablejsapi: 1/);
  assert.match(player, /setModeUI\('video', 'video'\)/);
  assert.match(player, /setModeUI\('song'\)/);
  assert.doesNotMatch(player, /new Audio\(/);
});

test('Video mode detaches the audio element and Song mode restores the same source', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /function suspendAudioNode\(audio\)[\s\S]*?audio\.remove\(\)/);
  assert.match(player, /function restoreSongAudio\(\)[\s\S]*?parent\.insertBefore\(audio,nextSibling\)/);
  assert.match(player, /if \(PLAYER_STATE\.mode === 'video'\) suspendAudioNode\(audio\)/);
  assert.match(player, /PLAYER_STATE\.suspendedAudios\.length=0/);
});

test('unified player uses the active source clock and routes seek and volume to that source', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /getCurrentTime\?\.\(\)/);
  assert.match(player, /getDuration\?\.\(\)/);
  assert.match(player, /audio\?\.currentTime/);
  assert.match(player, /PLAYER_STATE\.youtube\?\.seekTo/);
  assert.match(player, /getMainAudio\(\)\.currentTime/);
  assert.match(player, /setVolume\?\./);
  assert.match(player, /data-wema-current-time/);
  assert.match(player, /data-wema-total-time/);
});

test('mini-player exit destroys both sources and releases the expanded player overlay lock', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(player, /close.dataset.wemaPlayerAction = 'stop'/);
  assert.match(player, /function stopAll\(\)/);
  assert.match(player, /destroyYouTube\(\)/);
  assert.match(player, /audio\.removeAttribute\('src'\)/);
  assert.match(player, /bar\.hidden = true/);
  assert.match(player, /wema-mini-progress-fill/);
  assert.match(main, /window\.addEventListener\('wema:player-stop'/);
  assert.match(main, /closeExpandedPlayer\(\)/);
  assert.match(styles, /#player-bar \.wema-mini-progress/);
});

test('player uses privacy-enhanced YouTube iframe and removes the iframe when Song mode activates', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /youtube-nocookie\.com/);
  assert.match(player, /slot\.replaceChildren\(host\)/);
  assert.match(player, /function destroyYouTube\(\)[\s\S]*?iframe\.remove\(\)/);
  assert.match(player, /async function switchMode\(mode\)[\s\S]*?destroyYouTube\(\)[\s\S]*?restoreSongAudio\(\)/);
});



test('app loads one unified player controller and the queue delegates playback through the canonical source resolver', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const legacy = await readFile(join(root, 'src/lib/player.js'), 'utf8');
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(main, /^import \* as tus from 'tus-js-client';\nimport '\.\/lib\/unified-player\.js';/);
  assert.match(legacy, /function engine\(\)/);
  assert.match(legacy, /resolveTrackSource\(track, location\.origin\)/);
  assert.match(legacy, /player\?\.prepareTrack\(String\(track\.id\), videoId, 'song'\)/);
  assert.match(legacy, /await player\.prepareTrack\(String\(track\.id\), videoId, 'video'\)/);
  assert.match(player, /window\.WemaUnifiedPlayer = Object\.freeze/);
  assert.match(player, /function stopAll\(\)/);
  assert.doesNotMatch(legacy, /createElement\(['"]iframe['"]\)/);
});

test('YouTube-only Song mode keeps artwork, YouTube playback and the real YouTube clock', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /songButton\.disabled = false/);
  assert.match(player, /setModeUI\('song', 'video'\)/);
  assert.match(player, /source: 'youtube', audioOnly: true/);
  assert.match(player, /slot\.classList\.toggle\('wema-youtube-audio-only', artworkOnly\)/);
  assert.match(player, /duration > 0 \? formatTime\(duration\) : '--:--'/);
  assert.match(player, /else if \(PLAYER_STATE\.mode === 'song'\)/);
  assert.match(player, /function pollTime\(\)[\s\S]*?getCurrentTime/);
  assert.match(player, /function pollTime\(\)[\s\S]*?getDuration/);
});

test('switching playlist tracks clears stale audio and cached YouTube IDs', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  assert.match(player, /function clearConnectedAudioForTrackChange\(\)/);
  assert.match(player, /clearConnectedAudioForTrackChange\(\);\s*destroyYouTube\(\);\s*PLAYER_STATE\.videoId=null/);
  assert.match(player, /const iframe = document\.querySelector\('#youtube-preview-slot iframe, #expanded-player iframe'\)/);
  assert.match(player, /if \(PLAYER_STATE\.videoId\) return PLAYER_STATE\.videoId/);
  assert.match(player, /nextKey!==PLAYER_STATE\.activeTrackKey/);
});

test('mini-player is one-row on narrow screens and has a dismiss X', async () => {
  const player = await readFile(join(root, 'src/lib/unified-player.js'), 'utf8');
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(player, /className = 'wema-mini-close'/);
  assert.match(player, /aria-label','Stop playback and close player'/);
  assert.match(styles, /#player-bar\{[^}]*flex-wrap:nowrap!important/s);
  assert.match(styles, /#player-bar \.wema-mini-close/);
  assert.match(styles, /#player-bar \.wema-mini-progress/);
});



test('closing overlays restores focus without scrolling the page away from its saved position', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /modalReturnFocus\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /drawerReturnFocus\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /target\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /first\.focus\(\{ preventScroll: true \}\)/);
  assert.match(main, /\$\('#global-search'\)\?\.focus\(\{ preventScroll: true \}\)/);
});

test('overlay manager queries every matching background element and cannot leave the page scroll-locked', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const start = main.indexOf('const ModalLockManager = (() => {');
  const end = main.indexOf('function storageGet', start);
  assert.ok(start >= 0 && end > start);
  const manager = main.slice(start, end);
  assert.equal((manager.match(/for \(const element of qsa\(selector\)\)/g) || []).length, 1);
  assert.doesNotMatch(manager, /for \(const element of \$\(selector\)\)/);
  assert.match(manager, /document\.body\.classList\.remove\('modal-open'\)/);
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(styles, /body\.modal-open\{overscroll-behavior:none\}/);
  assert.doesNotMatch(styles, /body\.modal-open\{overflow:hidden\}/);
  assert.match(styles, /\.modal-layer,\.drawer-layer,\.mobile-nav,\.player-expanded\{overscroll-behavior:contain\}/);
  assert.match(manager, /owners\.splice\(owners\.lastIndexOf\(owner\), 1\)/);
  assert.match(manager, /if \(owners\.length === 0\) endLock\(\)/);
  assert.match(manager, /requestAnimationFrame\(\(\) => \{[\s\S]*?requestAnimationFrame\(restoreScrollPosition\)/);
  assert.match(manager, /owners\.length > 0\) return/);
});

test('cart shows line-item prices and a live subtotal while empty actions are disabled', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const drawerStart = main.indexOf('function drawerMarkup()');
  const drawerEnd = main.indexOf('\nfunction renderCartItems()', drawerStart);
  const cartStart = main.indexOf('function renderCartItems()');
  const cartEnd = main.indexOf('\nfunction renderPage()', cartStart);
  assert.ok(drawerStart >= 0 && drawerEnd > drawerStart);
  assert.ok(cartStart >= 0 && cartEnd > cartStart);
  const drawer = main.slice(drawerStart, drawerEnd);
  const items = main.slice(cartStart, cartEnd);
  assert.match(drawer, /id="cart-subtotal"/);
  assert.match(drawer, /disabled aria-disabled="true"/);
  assert.match(items, /money\(item\.price_cents\)/);
  assert.match(main, /function cartSubtotalCents\(\)/);
  assert.match(main, /function updateCartTotals\(\)/);
  assert.match(main, /updateCartTotals\(\); \}/);
});



test('D1 manual-only checkout accepts the three approved customer payment methods', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const d1Commerce = await readFile(join(root,'functions/api/commerce/[[route]].js'),'utf8');
  for (const method of ['ecocash','paypal','western_union']) {
    assert.ok(d1Commerce.includes("'" + method + "'"), 'D1 payment API must accept ' + method);
  }
  assert.match(main,/api\('\/api\/commerce\/payment-instructions'\)/);
  assert.match(main,/api\('\/api\/commerce\/orders'/);
  assert.match(main,/api\('\/api\/commerce\/orders\/'/);
  assert.match(main,/uploadD1R2File\(file, 'payment-proofs'/);
  assert.match(d1Commerce,/const PAYMENT_METHODS = new Set/);
});

test('Admin YouTube sync requires administrator RBAC and uses the secret-protected Cloudflare Worker endpoint', async () => {
  const endpoint = await readFile(join(root,'functions/api/admin/youtube-sync.js'),'utf8');
  assert.match(endpoint,/await requireAdmin\(request,env\)/);
  assert.match(endpoint,/env\.YOUTUBE_SYNC_SECRET \|\| env\.SYNC_SECRET/);
  assert.match(endpoint,/url\.protocol !== 'https:'/);
  assert.match(endpoint,/url\.hostname\.endsWith\('\.workers\.dev'\)/);
  assert.match(endpoint,/'x-sync-secret':endpoint\.secret/);
  assert.doesNotMatch(endpoint,/SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(endpoint,/console\.(?:log|error)\([^)]*secret/i);
});

test('Admin YouTube sync Worker route matches the configured Cloudflare URL and has hourly import cron', async () => {
  const endpoint = await readFile(join(root,'functions/api/admin/youtube-sync.js'),'utf8');
  const worker = await readFile(join(root,'youtube-sync-worker/src/index.js'),'utf8');
  const config = await readFile(join(root,'youtube-sync-worker/wrangler.toml'),'utf8');
  assert.match(endpoint,/YOUTUBE_SYNC_URL/);
  assert.match(worker,/request\.headers\.get\('x-sync-secret'\)/);
  assert.match(worker,/export default \{\s*async fetch/);
  assert.match(config,/crons = \["\*\/10 \* \* \* \*"\]/);
});


test('homepage Top, New and Trending selections do not repeat the same beat IDs', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const start = main.indexOf('function homePage()');
  const end = main.indexOf('\nfunction ',start+20);
  assert.ok(start>=0 && end>start);
  const home=main.slice(start,end);
  assert.match(home,/const topIds=new Set\(top\.map\(track=>String\(track\.id\)\)\)/);
  assert.match(home,/filter\(track=>!topIds\.has\(String\(track\.id\)\)\)/);
  assert.match(home,/const shownIds=new Set/);
  assert.match(home,/!shownIds\.has\(String\(track\.id\)\)/);
  assert.doesNotMatch(home,/manual=all\.filter/);
  assert.doesNotMatch(home,/stat-strip/);
});

test('beat detail offers working share destinations and official producer profiles', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const config = await readFile(join(root,'src/config.js'),'utf8');
  assert.match(main,/https:\/\/wa\.me\/\?text=/);
  assert.match(main,/facebook\.com\/sharer\/sharer\.php/);
  assert.match(main,/twitter\.com\/intent\/tweet/);
  assert.match(main,/t\.me\/share\/url/);
  assert.match(main,/https:\/\/www\.youtube\.com\/upload/);
  assert.match(config,/https:\/\/tiktok\.com\/@prod\.wemabeatz/);
});

test('mobile drawer contains theme options and secondary account/admin navigation', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const styles = await readFile(join(root,'src/styles.css'),'utf8');
  const start=main.indexOf('function mobileMenuMarkup()');
  const end=main.indexOf('\nfunction drawerMarkup()',start);
  assert.ok(start>=0 && end>start);
  const menu=main.slice(start,end);
  assert.match(menu,/mobile-theme-options/);
  assert.match(menu,/data-action="set-theme"/);
  assert.match(menu,/Admin Studio/);
  assert.match(styles,/\.nav-actions \.theme-wrap/);
  assert.match(styles,/\.nav-actions \.btn-admin-studio/);
});

test('homepage visual polish keeps hero contrast, speeds reveals and aligns bulk cards', async () => {
  const styles = await readFile(join(root,'src/styles.css'),'utf8');
  const main = await readFile(join(root,'src/main.js'),'utf8');
  assert.match(styles,/\.hero h1[^{]*,\s*\.hero \.hero-sub[^{]*\{color:#fff\}/);
  assert.match(styles,/linear-gradient\(90deg,rgba\(5,5,5/);
  assert.match(styles,/\.reveal\{transition-duration:\.22s!important\}/);
  assert.match(styles,/\.bulk-card\.popular\{transform:none\}/);
  assert.match(styles,/\.about-photo\.home-producer-photo\{aspect-ratio:3\/4/);
  assert.match(styles,/input,select,textarea\{font-size:16px!important\}/);
  assert.match(main,/href="\/" data-link>Home/);
  assert.match(main,/href="\/discover" data-link>Discover/);
});

test('same-tab reload does not replay the full-screen splash every time', async () => {
  const html = await readFile(join(root,'index.html'),'utf8');
  const styles = await readFile(join(root,'src/styles.css'),'utf8');
  assert.match(html,/sessionStorage\.getItem\('wema-loader-seen'\)/);
  assert.match(html,/classList\.add\('wema-loader-seen'\)/);
  assert.match(styles,/html\.wema-loader-seen #app-loader\{display:none!important\}/);
});



test('catalogue exposes active versioned licence terms from PostgreSQL', async () => {
  const catalog = await readFile(join(root,'functions/api/catalog.js'),'utf8');
  assert.match(catalog,/license_templates\?is_active=eq\.true/);
  assert.match(catalog,/select=code,name,description,terms,price_cents,version,is_exclusive,is_active/);
  assert.match(catalog,/terms: x\.license_templates\.terms/);
  assert.match(catalog,/license_templates: licenseTemplates/);
});

test('beat detail and royalties pages display database-backed rights without inventing usage caps', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const start = main.indexOf('function beatPage(slugOrId)');
  const end = main.indexOf('\nfunction ',start+20);
  assert.ok(start>=0 && end>start);
  const beat = main.slice(start,end);
  assert.match(beat,/esc\(l\.terms/);
  assert.match(beat,/Numeric usage caps:[\s\S]*?Not specified/);
  assert.match(beat,/Exclusive Rights/);
  assert.match(beat,/Quote required/);
  const royaltyStart=main.indexOf('function royaltiesPage()');
  const royaltyEnd=main.indexOf('\nfunction ',royaltyStart+20);
  const royalties=main.slice(royaltyStart,royaltyEnd);
  assert.match(royalties,/state\.catalog\?\.license_templates/);
  assert.match(royalties,/esc\(terms\)/);
  assert.match(royalties,/Numeric stream, video and distribution caps:[\s\S]*?Not specified/);
  assert.match(royalties,/Exclusive Rights/);
});

test('checkout presents full accepted licence terms and refuses missing terms snapshots', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const start = main.indexOf('async function openCheckout()');
  const end = main.indexOf('\nasync function handleCheckout(',start);
  assert.ok(start>=0 && end>start);
  const checkout=main.slice(start,end);
  assert.match(checkout,/item\.license_terms \|\| liveLicense\?\.terms/);
  assert.match(checkout,/state\.catalog\.beats/);
  assert.match(checkout,/beat\?\.licenses/);
  assert.match(checkout,/missingLicenseTerms/);
  assert.match(checkout,/Checkout is blocked until the licence can be loaded/);
  assert.match(checkout,/<input name="accept" type="checkbox" required>/);
  assert.match(checkout,/buyer_signature_name|checkout-signature/);
});

test('cart snapshots the selected versioned licence terms', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const start = main.indexOf('function addToCart(');
  const end = main.indexOf('\nasync function openCheckout(',start);
  assert.ok(start>=0 && end>start);
  const add = main.slice(start,end);
  assert.match(add,/license_terms: license\.terms \|\| ''/);
  assert.match(add,/terms_version: license\.terms_version \|\| ''/);
});

test('footer exposes the verified YouTube, Instagram, TikTok, BeatStars and support links', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  assert.ok(main.includes('href="${links.youtube}"'));
  assert.ok(main.includes('href="${links.instagram}"'));
  assert.ok(main.includes('href="${links.tiktok}"'));
  assert.ok(main.includes('href="${links.beatstars}"'));
  assert.ok(main.includes('href="${links.email}"'));
  assert.ok(main.includes('Official social profiles'));
});

test('official social share links and accessible icon names are present', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  assert.match(main,/wa\.me\/\?text=/);
  assert.match(main,/facebook\.com\/sharer\/sharer\.php/);
  assert.match(main,/twitter\.com\/intent\/tweet/);
  assert.match(main,/t\.me\/share\/url/);
  assert.match(main,/youtube\.com\/upload/);
  assert.match(main,/alt="\$\{esc\(label\)\}"/);
  assert.match(main,/data-action="share-beat"/);
});

test('YouTube description sanitizer preserves title and removes raw promotional SEO content from the public beat record', async () => {
  const migration = await readFile(join(root,'supabase/migrations/20261228120000_wemabeatz263_clean_public_beat_metadata.sql'),'utf8');
  assert.match(migration,/clean_youtube_beat_title/);
  assert.match(migration,/description=concat\(/);
  assert.match(migration,/Original /);
  assert.match(migration,/Listen to the official YouTube preview/);
  assert.match(migration,/where y\.video_id=b\.youtube_video_id/);
});


test('WEMABEATZ Supabase Auth templates use the correct secure action variables', async () => {
  const templates = [
    ['supabase/templates/confirmation.html','Confirm your email','{{ .ConfirmationURL }}'],
    ['supabase/templates/recovery.html','Reset your password','{{ .ConfirmationURL }}'],
    ['supabase/templates/magic-link.html','Your sign-in link','{{ .ConfirmationURL }}'],
    ['supabase/templates/email-change.html','Confirm your new email','{{ .NewEmail }}'],
    ['supabase/templates/invite.html','Your WEMABEATZ invitation','{{ .ConfirmationURL }}'],
    ['supabase/templates/reauthentication.html','Verify it’s you','{{ .Token }}']
  ];
  for (const [file,brandText,variable] of templates) {
    const html = await readFile(join(root,file),'utf8');
    assert.match(html,/WEMABEATZ/);
    assert.ok(html.includes(brandText),file+' subject text or brand copy missing');
    assert.ok(html.includes(variable),file+' correct Supabase action variable missing');
    assert.match(html,/#e0bd68|#d7b15c/);
    assert.doesNotMatch(html,/\{\{BODY\}\}/);
    assert.doesNotMatch(html,/YOUR_API_KEY|CHANGE_ME|INSERT_TOKEN/i);
  }
});

test('Auth email setup guide requires verified SMTP and keeps credentials out of frontend config', async () => {
  const guide = await readFile(join(root,'docs/SUPABASE-AUTH-EMAIL-SETUP.md'),'utf8');
  const config = await readFile(join(root,'src/config.js'),'utf8');
  assert.match(guide,/smtp\.resend\.com/);
  assert.match(guide,/Authentication → Settings/);
  assert.match(guide,/DKIM/);
  assert.match(guide,/SPF/);
  assert.match(guide,/DMARC/);
  assert.match(guide,/{{ \.ConfirmationURL }}/);
  assert.match(guide,/default built-in SMTP/);
  assert.doesNotMatch(config,/SMTP_PASS|RESEND_API_KEY|SUPABASE_SECRET_KEY/);
});

test('mobile menu theme buttons use the delegated set-theme action', async () => {
  const main = await readFile(join(root,'src/main.js'),'utf8');
  const start=main.indexOf('function mobileMenuMarkup()');
  const end=main.indexOf('\nfunction drawerMarkup()',start);
  assert.ok(start>=0 && end>start);
  const menu=main.slice(start,end);
  assert.match(menu,/data-action="set-theme"/);
  assert.match(main,/else if\(action==='set-theme'\)/);
});

test('admin role checks resolve from D1 HttpOnly sessions and private proof uses the D1 storage route', async () => {
  const helper = await readFile(join(root, 'functions/_shared/supabase.js'), 'utf8');
  const d1 = await readFile(join(root, 'functions/_shared/d1-auth.js'), 'utf8');
  const draft = await readFile(join(root, 'functions/api/admin/youtube-save-draft.js'), 'utf8');
  const storage = await readFile(join(root, 'functions/api/storage/[[route]].js'), 'utf8');
  const retiredProof = await readFile(join(root, 'functions/api/admin/payment-proof.js'), 'utf8');
  assert.match(helper, /getD1User, requireD1User, requireD1Admin/);
  assert.match(helper, /return requireD1Admin\(request, env\)/);
  assert.match(d1, /HttpOnly; Secure; SameSite=Lax/);
  assert.match(d1, /requireD1Admin/);
  assert.match(draft, /requireD1Admin\(request, env\)/);
  assert.match(storage, /async function signPaymentProof\(request, env, user\)/);
  assert.match(storage, /if \(!isAdmin\(user\)\)/);
  assert.match(retiredProof, /, 410/);
  assert.doesNotMatch(helper, /authorization: 'Bearer ' \+ user\.access_token/);
});

test('admin identity remains admin-only in user_roles and document-code helper is not directly executable', async () => {
  const migration = await readFile(join(root, 'supabase/migrations/20261228080000_wemabeatz263_admin_role_consistency.sql'), 'utf8');
  assert.match(migration, /create or replace function public\.handle_new_user\(\)/);
  assert.match(migration, /p\.role in \('admin', 'super_admin'\)/);
  assert.match(migration, /insert into public\.user_roles \(user_id, role\)\s*values \(new\.id, 'customer'\)/);
  assert.match(migration, /delete from public\.user_roles ur[\s\S]*?p\.role in \('admin', 'super_admin'\)[\s\S]*?ur\.role = 'customer'/);
  assert.match(migration, /revoke all on function public\.generate_doc_code\(text\) from public, anon, authenticated/i);
  assert.doesNotMatch(migration, /update public\.profiles\s+set\s+role\s*=\s*'admin'/i);
});


test('approved buyer downloads use D1 ownership checks and private R2 presigned URLs', async () => {
  const legacy = await readFile(join(root, 'functions/api/download.js'), 'utf8');
  const storage = await readFile(join(root, 'functions/api/storage/[[route]].js'), 'utf8');
  const migration = await readFile(join(root, 'supabase/migrations/20261228140000_wemabeatz263_secure_buyer_downloads.sql'), 'utf8');
  assert.match(legacy, /, 410/);
  assert.match(storage, /row\\.status==='approved'/);
  assert.match(storage, /row\\.user_id===user\\.id\\|\\|isAdmin\\(user\\)/);
  assert.match(storage, /PRIVATE_TTL/);
  assert.match(storage, /presignedUrl\\(env,'GET',row\\.object_key/);
  assert.match(migration, /o\.status in \('approved', 'auto_approved', 'paid'\)/);
  assert.match(migration, /private\.can_download_master_object\(name\)/);
  assert.match(migration, /bucket_id = 'beat-masters'/);
  assert.match(migration, /p_type = 'wav' and oi\.license_code = 'premium'/);
  assert.match(migration, /grant execute on function public\.get_approved_download_path\(uuid, text\) to authenticated/);
});

test('producer social destinations match the confirmed WEMABEATZ business handles', async () => {
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(config, /beatstars: 'https:\/\/www\.beatstars\.com\/Prodby_Wema'/);
  assert.match(config, /tiktok: 'https:\/\/tiktok\.com\/@prod\.wemabeatz'/);
  assert.match(config, /instagram: 'https:\/\/instagram\.com\/prod\.wemabeatz'/);
  assert.match(config, /youtubeUrl: env\.VITE_YOUTUBE_CHANNEL_URL \|\| 'https:\/\/www\.youtube\.com\/@Prod\.Wemabeatz263'/);
  assert.match(main, /CONFIG\.contacts\.beatstars/);
});

test('D1 account and payment-return screens render approved orders and receipts', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /api\('\/api\/commerce\/orders'\)/);
  assert.match(main, /order\.status === 'approved'/);
  assert.match(main, /Official receipt:/);
  assert.match(main, /order\.receipt_number/);
});

test('signup Terms and Privacy consent links are visibly tappable and validated before D1 registration', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const styles = await readFile(join(root, 'src/styles.css'), 'utf8');
  assert.match(main, /class="checkbox-row auth-terms-consent"/);
  assert.match(main, /id="auth-terms" name="terms" type="checkbox" required aria-required="true"/);
  assert.match(main, /class="auth-terms-link" href="\/terms"/);
  assert.match(main, /class="auth-terms-link" href="\/terms#privacy"/);
  assert.match(main, /validate\('terms', !fd\.has\('terms'\)/);
  assert.match(main, /api\('\/api\/auth\/' \+ \(isSignup \? 'register' : 'login'\)/);
  assert.match(styles, /\.auth-terms-link\{color:var\(--gold-2\)!important;font-weight:850;text-decoration:underline/);
  assert.match(styles, /\.auth-terms-consent input\[type="checkbox"\]\{width:20px!important/);
});

test('email sign-in validates visibly and posts to Cloudflare D1 login and recovery routes', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const auth = await readFile(join(root, 'functions/api/auth/[[route]].js'), 'utf8');
  assert.match(main, /api\('\/api\/auth\/' \+ \(isSignup \? 'register' : 'login'\)/);
  assert.match(main, /showAuthError\(form, error\.message/);
  assert.match(main, /id="auth-error"/);
  assert.match(main, /id="auth-error"/);
  assert.match(main, /Signing in…/);
  assert.match(main, /api\('\/api\/auth\/forgot'/);
  assert.match(main, /api\('\/api\/auth\/reset'/);
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /iterations:\s*PBKDF2_ITERATIONS/);
});

test('Google auth UI never invokes Supabase OAuth and uses the Cloudflare PKCE endpoint', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const auth = await readFile(join(root, 'functions/api/auth/[[route]].js'), 'utf8');
  assert.match(main, /window\.location\.assign\('\/api\/auth\/google\?next='/);
  assert.doesNotMatch(main, /signInWithOAuth|signInWithPassword|exchangeCodeForSession|setSession\(/);
  assert.match(auth, /accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(auth, /code_challenge_method.*S256/);
  assert.match(auth, /oauthCookie\(state\)/);
});

test('Contact page routes WhatsApp, phone, email and social cards to real configured destinations', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  const start = main.indexOf('const links = {');
  const end = main.indexOf('\n};', start);
  const links = main.slice(start, end);
  const contactStart = main.indexOf('function contactPage()');
  const contactEnd = main.indexOf('\nfunction collabPage()', contactStart);
  const contact = main.slice(contactStart, contactEnd);
  assert.match(links, /https:\/\/wa\.me\/\$\{CONFIG\.contacts\.whatsappNumber/);
  assert.match(links, /tel:\$\{CONFIG\.contacts\.callNumber\}/);
  assert.match(links, /mailto:\$\{CONFIG\.contacts\.email\}/);
  assert.match(contact, /href="\$\{esc\(name === 'mail' \? contactEmail : url\)\}"/);
  assert.match(contact, /Enquiry topic:/);
  assert.match(contact, /encodeURIComponent\(subject \|\| 'WEMABEATZ enquiry'\)/);
  assert.match(contact, /target="_blank" rel="noopener noreferrer"/);
  assert.match(config, /youtubeUrl: env\.VITE_YOUTUBE_CHANNEL_URL \|\| 'https:\/\/www\.youtube\.com\/@Prod\.Wemabeatz263'/);
  assert.match(config, /instagram: 'https:\/\/instagram\.com\/prod\.wemabeatz'/);
  assert.match(config, /tiktok: 'https:\/\/tiktok\.com\/@prod\.wemabeatz'/);
  assert.match(config, /paypal: 'https:\/\/paypal\.me\/Dreambig263'/);
});

test('D1 and R2 secure upload flow rejects unavailable admin publishing without claiming success', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const storage = await readFile(join(root, 'functions/api/storage/[[route]].js'), 'utf8');
  assert.match(main, /async function uploadD1R2File\(/);
  assert.match(main, /multipart\/start/);
  assert.match(main, /multipart\/sign-part/);
  assert.match(main, /multipart\/record-part/);
  assert.match(main, /multipart\/complete/);
  assert.match(storage, /requireD1User\(request, env\)/);
  assert.match(storage, /R2_NOT_ENABLED/);
  assert.match(main, /api\('\/api\/storage\/status'\)/);
  assert.match(main, /api\('\/api\/admin\/beats'/);
  assert.match(main, /include_premium: Boolean\(wav\)/);
  assert.match(main, /uploadD1R2File\(item\.file, item\.purpose, item\.mediaType, null, beatId\)/);
  assert.match(main, /api\('\/api\/admin\/beats\/' \+ encodeURIComponent\(beatId\) \+ '\/visibility'/);
  const adminBeats = await readFile(join(root, 'functions/api/admin/beats/[[route]].js'), 'utf8');
  assert.match(adminBeats, /status: 'draft'/);
  assert.match(adminBeats, /body\.include_premium === true/);
  assert.match(adminBeats, /INSERT INTO beat_licenses/);
});

test('Admin file selection survives SPA form redraws and cleans up preview URLs', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /selectedAdminFiles\.set\(input\.name,\{file,previewUrl\}\)/);
  assert.match(main, /function adminFileFor\(name,formData\)/);
  assert.match(main, /URL\.revokeObjectURL/);
  assert.match(main, /removeAdminFile\(button\.dataset\.file\)/);
});

test('Premium stems downloads use the private R2 route and D1 buyer authorization', async () => {
  const storage = await readFile(join(root, 'functions/api/storage/[[route]].js'), 'utf8');
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(storage, /!\['mp3','wav','stems'\]\.includes\(mediaType\)/);
  assert.match(storage, /requireD1User\(request, env\)/);
  assert.match(storage, /order_item_media/);
  assert.match(storage, /row\.user_id !== user\.id && !isAdmin\(user\)/);
  assert.match(main, /api\('\/api\/storage\/sign-download'/);
  assert.match(main, /media_type:button\.dataset\.type/);
});

test('stems archive extension validation accepts zip, rar and 7z and rejects other suffixes', async () => {
  const migration = await readFile(join(root, 'supabase/migrations/20261228152000_wemabeatz263_stems_extension_validation.sql'), 'utf8');
  assert.match(migration, /lower\(v_stems_path\) !~ '\.\*\[\.\]\(zip\|rar\|7z\)\$'/);
  assert.match(migration, /bucket_id='beat-stems'/);
});

test('catalogue saleability is derived from real private master objects and active licences', async () => {
  const catalog = await readFile(join(root, 'functions/api/catalog.js'), 'utf8');
  const migration = await readFile(join(root, 'supabase/migrations/20261228160000_wemabeatz263_saleable_media_and_youtube_admin.sql'), 'utf8');
  assert.match(catalog, /rpc\/get_public_beat_saleability/);
  assert.match(catalog, /purchasable_basic: saleabilityById\.get\(beat\.id\)\?\.purchasable_basic === true/);
  assert.match(catalog, /purchasable_premium: saleabilityById\.get\(beat\.id\)\?\.purchasable_premium === true/);
  assert.match(migration, /storage\.objects[\s\S]*?bucket_id='beat-masters'/);
  assert.match(migration, /admin_attach_beat_media/);
  assert.match(migration, /admin_list_beat_media_status/);
});

test('published YouTube beats remain purchasable before media is attached during Admin payment review', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  assert.match(main, /const canBuyBasic = !videoOnly && \(track\.licenses \|\| \[\]\)\.some\(license => license\.code === 'basic'\)/);
  assert.doesNotMatch(main, /const mediaReady = license\.code/);
  assert.doesNotMatch(main, /Master upload pending/);
  assert.match(main, /b\.bulk_eligible === true/);
  assert.match(main, /function openOrderDeliveryModal\(/);
  assert.match(main, /function saveOrderDeliveryMedia\(/);
  assert.match(main, /admin-attach-order-media/);
});

test('Admin order approval requires uploaded masters, while order creation permits delayed fulfilment', async () => {
  const migration = await readFile(join(root, 'supabase/migrations/20261228161000_wemabeatz263_order_time_media_fulfilment.sql'), 'utf8');
  assert.match(migration, /Master files are intentionally fulfilled by the producer during payment review/);
  assert.match(migration, /Payment is recorded, but delivery files are missing/);
  assert.match(migration, /oi\.license_code='premium'/);
  assert.match(migration, /bucket_id='beat-masters'/);
});
