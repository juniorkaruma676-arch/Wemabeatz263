import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { BULK_PACKS, LICENSE_DEFAULTS, CONFIG } from '../src/config.js';
import { parsePaynow, paynowHash, verifyPaynow, isSafePollUrl, isSafeCheckoutUrl } from '../functions/_shared/paynow.js';
import { parseYouTubeAtomFeed } from '../functions/api/catalog.js';
import { parseYouTubeAtomFeed } from '../functions/api/catalog.js';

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

test('Paynow form fields preserve value order and verify the provider hash', async () => {
  const key = 'unit-test-integration-key';
  const values = new URLSearchParams();
  values.set('Status', 'Ok');
  values.set('BrowserUrl', 'https://www.paynow.co.zw/payment/123');
  values.set('PollUrl', 'https://www.paynow.co.zw/interface/checkpayment/?guid=abc');
  values.set('Reference', 'WBZ-TEST');
  const parsed = parsePaynow(values.toString());
  parsed.hash = await paynowHash(parsed, key);
  assert.equal(await verifyPaynow(parsed, key), true);
  parsed.reference = 'WBZ-TAMPERED';
  assert.equal(await verifyPaynow(parsed, key), false);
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

test('Paynow destinations are restricted to provider HTTPS endpoints', () => {
  assert.equal(isSafeCheckoutUrl('https://www.paynow.co.zw/Payment/abc'), true);
  assert.equal(isSafeCheckoutUrl('https://attacker.example/paynow'), false);
  assert.equal(isSafeCheckoutUrl('http://www.paynow.co.zw/payment'), false);
  assert.equal(isSafePollUrl('https://www.paynow.co.zw/interface/checkpayment/?guid=abc'), true);
  assert.equal(isSafePollUrl('https://www.paynow.co.zw/evil'), false);
});

test('database migration contains server-authoritative order and immutable ticket controls', async () => {
  const sql = await readFile(join(root, 'supabase/migrations/0001_wemabeatz.sql'), 'utf8');
  for (const token of [
    'enable row level security',
    'create or replace function public.create_order',
    'create or replace function public.issue_ticket_and_licences',
    'create trigger immutable_order_ticket_code',
    'create or replace function public.apply_paynow_status',
    'create or replace function public.admin_review_manual_payment',
    'create or replace function public.admin_publish_beat',
    "bucket_id='beat-masters'",
    "v_template.code='premium'"
  ]) assert.ok(sql.toLowerCase().includes(token.toLowerCase()), `missing SQL control: ${token}`);
});

test('download endpoint checks paid ownership and licence file permissions', async () => {
  const source = await readFile(join(root, 'functions/api/download.js'), 'utf8');
  assert.match(source, /item\.orders\?\.user_id !== user\.id/);
  assert.match(source, /item\.orders\?\.status !== 'paid'/);
  assert.match(source, /type === 'wav' && item\.license_code !== 'premium'/);
  assert.match(source, /expiresIn:120/);
});

test('YouTube Worker uses the channel uploads playlist and a scheduled trigger', async () => {
  const worker = await readFile(join(root, 'youtube-sync-worker/src/index.js'), 'utf8');
  const wrangler = await readFile(join(root, 'youtube-sync-worker/wrangler.toml'), 'utf8');
  assert.match(worker, /relatedPlaylists\?\.uploads/);
  assert.match(worker, /playlistItems\?/);
  assert.match(worker, /videos\?part=snippet,statistics,status/);
  assert.match(wrangler, /crons\s*=\s*\["0 \* \* \* \*"\]/);
});

test('no private credentials are placed in browser config', async () => {
  const config = await readFile(join(root, 'src/config.js'), 'utf8');
  assert.doesNotMatch(config, /SERVICE_ROLE|PAYNOW_INTEGRATION_KEY|YOUTUBE_API_KEY|SMTP_PASS/i);
  assert.match(config, /whatsappNumber/);
  assert.match(config, /paypal\.me/);
});


test('admin inventory editing supports unpublished items and hides invalid feature actions', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const sql = await readFile(join(root, 'supabase/migrations/0001_wemabeatz.sql'), 'utf8');
  assert.match(main, /state\.adminBeats\.find\(item=>item\.id===beatId\) \|\| state\.catalog\.beats\.find/);
  assert.match(main, /state\.adminBeats\.find\(item=>item\.id===beatId\) \|\| state\.catalog\.beats\.find/);
  assert.match(main, /beat\.status==='published'\?`<button class="btn btn-sm btn-ghost" data-action="feature-beat"/);
  assert.match(main, /step="0\.01"/);
  assert.match(sql, /create or replace function public\.admin_update_beat/);
  assert.match(sql, /create or replace function public\.admin_set_beat_visibility/);
  assert.match(sql, /create or replace function public\.admin_set_beat_featured/);
  assert.match(sql, /awaiting_delivery/);
  assert.doesNotMatch(sql, /gen_random_bytes/i);
});

test('all static action controls have a delegated click handler', async () => {
  const main = await readFile(join(root, 'src/main.js'), 'utf8');
  const actions = new Set([...main.matchAll(/data-action=["']([^"']+)["']/g)].map(match => match[1]));
  const handlers = new Set([...main.matchAll(/action===['"]([^'"]+)['"]/g)].map(match => match[1]));
  for (const action of actions) assert.ok(handlers.has(action), `missing delegated click handler for ${action}`);
  assert.match(main, /action==='buy-track'/); // dynamic template action
});

test('admin credentials are never copied into the rebuilt project', async () => {
  const files = await walk(root);
  const contents = await Promise.all(files.filter(file => !file.includes('tests')).map(file => readFile(file, 'utf8')));
  const combined = contents.join('\n');
  assert.doesNotMatch(combined, /(?:const|let|var)\s+ADMIN_PASSWORD\s*=/i);
  assert.doesNotMatch(combined, /VITE_SUPABASE_SERVICE_ROLE_KEY/i);
});
