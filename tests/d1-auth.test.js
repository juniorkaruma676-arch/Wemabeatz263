import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const authUrl = new URL('../functions/api/auth/[[route]].js', import.meta.url);
const emailUrl = new URL('../functions/lib/email.js', import.meta.url);
const helperUrl = new URL('../functions/_shared/d1-auth.js', import.meta.url);
const sessionUrl = new URL('../src/lib/d1-session.js', import.meta.url);

test('D1 auth routes cover registration, verification, login, recovery, sessions and Google PKCE', async () => {
  const source = await readFile(authUrl, 'utf8');
  for (const endpoint of [
    '/api/auth/register', '/api/auth/login', '/api/auth/logout', '/api/auth/me', '/api/auth/profile', '/api/auth/session',
    '/api/auth/verify', '/api/auth/forgot', '/api/auth/reset',
    '/api/auth/resend-verification', '/api/auth/email-status', '/api/auth/health',
    '/api/auth/google', '/api/auth/callback'
  ]) assert.ok(source.includes(endpoint), 'Missing ' + endpoint);

  assert.match(source, /PBKDF2/);
  assert.match(source, /iterations:\s*PBKDF2_ITERATIONS/);
  assert.match(source, /code_challenge_method.*S256/);
  assert.match(source, /oauth2\.googleapis\.com\/token/);
  assert.match(source, /openid email profile/);
  assert.match(source, /must_reset_password/);
  assert.match(source, /super_admin/);
  assert.doesNotMatch(source, /password_hash\s*:\s*user\.password_hash/);
  const registration = source.slice(source.indexOf('async function onRegister'), source.indexOf('async function onLogin'));
  assert.match(registration, /const role = 'user'/);
  assert.doesNotMatch(registration, /ADMIN_EMAIL_DEFAULT.*super_admin/);
});

test('D1 session helper persists only SHA-256 token hashes and resolves roles from D1', async () => {
  const source = await readFile(helperUrl, 'utf8');
  assert.match(source, /SHA-256/);
  assert.match(source, /token_hash/);
  assert.match(source, /HttpOnly; Secure; SameSite=Lax/);
  assert.match(source, /requireD1Admin/);
  assert.match(source, /u\.role/);
});

test('WemaBeatz Resend emails include dark and gold branded templates and verified destinations', async () => {
  const source = await readFile(emailUrl, 'utf8');
  for (const item of [
    'verificationEmail', 'passwordResetEmail', 'orderReceivedEmail',
    'paymentApprovedEmail', 'orderRejectedEmail', 'securityNoticeEmail',
    'https://api.resend.com/emails', '#0d0d0f', '#d4af37',
    'https://www.youtube.com/@Prod.Wemabeatz263',
    'https://instagram.com/prod.wemabeatz',
    'https://tiktok.com/@prod.wemabeatz',
    'https://www.beatstars.com/Prodby_Wema',
    'mailto:wemabeatz263@gmail.com', 'reply_to: env.EMAIL_REPLY_TO || \'wemabeatz263@gmail.com\''
  ]) assert.ok(source.includes(item), 'Missing email template value: ' + item);
});

test('verified Google linking releases only the migration password-reset gate and preserves RBAC', async () => {
  const source = await readFile(authUrl, 'utf8');
  assert.ok(source.includes("email_verified = 1, avatar_url = COALESCE(avatar_url, ?), role = ?, must_reset_password = 0"));
  assert.match(source, /user\.email\.toLowerCase\(\) === adminEmail \? 'super_admin' : user\.role/);
  assert.match(source, /profile\.email_verified !== true/);
});

test('email verification and password reset consume tokens and change accounts in one D1 batch', async () => {
  const source = await readFile(authUrl, 'utf8');
  assert.match(source, /async function uniqueMemberCode/);
  assert.match(source, /attempt < 16/);
  assert.equal((source.match(/await env\.DB\.batch\(\[/g) || []).length >= 3, true);
  assert.match(source, /purpose = 'verify_email' AND consumed_at = \?/);
  assert.match(source, /purpose = 'reset_password' AND consumed_at = \?/);
  assert.equal((source.match(/const claim = now \+ ':' \+ randomToken\(8\)/g) || []).length, 2);
  assert.match(source, /DELETE FROM sessions WHERE user_id = \?/);
});

test('D1 auth health endpoint exposes only secret-presence booleans and probes D1', async () => {
  const source = await readFile(authUrl, 'utf8');
  assert.match(source, /path === '\/api\/auth\/health' && method === 'GET'/);
  assert.match(source, /await env\.DB\.prepare\('SELECT 1 AS ok'\)\.first\(\)/);
  for (const key of ['google_client_id_set','google_client_secret_set','resend_set','email_from_set','site_url']) {
    assert.ok(source.includes(key), 'Missing safe health flag: ' + key);
  }
  assert.match(source, /let d1 = false/);
  assert.match(source, /site_url: validSiteUrl/);
  assert.match(source, /google_client_id: googleClientId \|\| null/);
  assert.match(source, /google_redirect_uri: validSiteUrl \? siteUrl \+ '\/api\/auth\/callback' : null/);
  assert.doesNotMatch(source, /d1:\s*'ok'/);
  assert.doesNotMatch(source, /google_client_secret:\s*env\.GOOGLE_CLIENT_SECRET/);
  assert.doesNotMatch(source, /google_client_secret:\s*env\.GOOGLE_CLIENT_SECRET/);
});

test('D1 auth contract marks successful register/login and reports explicit authentication state', async () => {
  const source = await readFile(authUrl, 'utf8');
  assert.match(source, /ok:\s*true/);
  assert.match(source, /authenticated:\s*false/);
  assert.match(source, /}, 401, \{ 'cache-control': 'no-store' \}\)/);
  assert.match(source, /authenticated:\s*true/);
  assert.match(source, /path === '\/api\/auth\/profile' && method === 'PUT'/);
});

test('browser session state uses a no-store D1 session endpoint while strict me returns 401 when logged out', async () => {
  const auth = await readFile(authUrl, 'utf8');
  const client = await readFile(sessionUrl, 'utf8');
  assert.match(auth, /path === '\/api\/auth\/session' && method === 'GET'/);
  assert.match(auth, /async function onSession\(request, env\)/);
  assert.match(auth, /authenticated:\s*Boolean\(user\)/);
  assert.match(client, /fetch\('\/api\/auth\/session'/);
  assert.doesNotMatch(client, /fetch\('\/api\/auth\/me'/);
});
