import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const redirectsUrl = new URL('../public/_redirects', import.meta.url);
const headersUrl = new URL('../public/_headers', import.meta.url);
const routesUrl = new URL('../public/_routes.json', import.meta.url);

test('Pages SPA fallback does not contain the rejected catch-all rewrite', async () => {
  const redirects = await readFile(redirectsUrl, 'utf8');

  assert.match(redirects, /native SPA fallback/i);
  const activeRules = redirects.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  assert.deepEqual(activeRules, [], 'Do not add route rewrites to /index.html; they canonicalize to /.');
});

test('Pages API requests are routed to Cloudflare Functions', async () => {
  const routes = JSON.parse(await readFile(routesUrl, 'utf8'));
  assert.equal(routes.version, 1);
  assert.ok(routes.include.includes('/api'));
  assert.ok(routes.include.includes('/api/*'));
  assert.ok(routes.include.includes('/beat/*'), 'The existing functions/beat/[slug].js metadata handler must be invoked.');
  assert.deepEqual(routes.exclude, []);
});

test('production security headers allow required WEMABEATZ media and identity origins', async () => {
  const headers = await readFile(headersUrl, 'utf8');
  const csp = headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m)?.[1] || '';

  assert.ok(csp, 'Content-Security-Policy must be present');
  assert.match(csp, /frame-src[^;]*youtube-nocookie\.com/i);
  assert.match(csp, /script-src[^;]*accounts\.google\.com/i);
  assert.match(csp, /connect-src[^;]*oauth2\.googleapis\.com/i);
  assert.match(csp, /img-src[^;]*googleusercontent\.com/i);
  assert.match(csp, /connect-src[^;]*supabase\.co/i);
  assert.match(csp, /connect-src[^;]*r2\.dev/i);
  assert.match(csp, /font-src[^;]*fonts\.gstatic\.com/i);
  assert.match(csp, /object-src\s+'none'/i);
});
