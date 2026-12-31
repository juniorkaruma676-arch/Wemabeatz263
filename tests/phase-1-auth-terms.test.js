import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = async path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('D1 signup requires explicit consent, current version and a strong password without creating an unverified session', async () => {
  const auth = await read('functions/api/auth/[[route]].js');
  const register = auth.slice(auth.indexOf('async function onRegister'), auth.indexOf('async function onLogin'));
  assert.match(register, /passwordPolicyError\(password\)/);
  assert.match(register, /termsAccepted/);
  assert.match(register, /termsVersion !== TERMS_VERSION/);
  assert.match(register, /terms_version[\s\S]{0,240}terms_accepted_at/);
  assert.match(register, /verification_email_sent:true/);
  assert.match(register, /emailServiceConfigured\(env\)/);
  assert.match(register, /customer_profiles/);
  assert.doesNotMatch(register, /createD1Session\(/);
  assert.match(auth, /function passwordPolicyError/);
  assert.match(auth, /Use a password with at least 10 characters/);
});

test('verification consumes a one-time token and creates the session only after verified status is saved', async () => {
  const auth = await read('functions/api/auth/[[route]].js');
  const verify = auth.slice(auth.indexOf('async function onVerify'), auth.indexOf('async function onForgot'));
  assert.match(verify, /consumed_at IS NULL AND expires_at > \?/);
  assert.match(verify, /UPDATE users SET email_verified = 1/);
  assert.match(verify, /createD1Session\(user\.id, env, request\)/);
  assert.match(verify, /sessionCookie\(session\.token\)/);
});

test('resend verification supports signed-out users by email and applies a server rate limit', async () => {
  const auth = await read('functions/api/auth/[[route]].js');
  const resend = auth.slice(auth.indexOf('async function onResendVerification'), auth.indexOf('async function onEmailStatus'));
  assert.match(resend, /body\.email \|\| sessionUser\?\.email/);
  assert.match(resend, /limited\(request, env, 'resend_verification'/);
  assert.match(resend, /emailServiceConfigured\(env\)/);
  assert.match(resend, /consumed_at = \?/);
  assert.match(resend, /deliverTokenEmail/);
});

test('Google signup captures consent in PKCE state and cancelled provider flow is handled', async () => {
  const auth = await read('functions/api/auth/[[route]].js');
  assert.match(auth, /termsVersion = url\.searchParams\.get\('terms_version'\)/);
  assert.match(auth, /terms_accepted_at/);
  assert.match(auth, /terms_accepted_at/);
  assert.match(auth, /saved\.terms_version !== TERMS_VERSION/);
  assert.match(auth, /oauthStatus = \/access_denied\|cancelled\|user_cancelled/);
  assert.match(auth, /authorize\.searchParams\.set\('code_challenge_method', 'S256'\)/);
});

test('forgot password requires email service configuration and applies strong password policy on reset', async () => {
  const auth = await read('functions/api/auth/[[route]].js');
  const forgot = auth.slice(auth.indexOf('async function onForgot'), auth.indexOf('async function onReset'));
  const reset = auth.slice(auth.indexOf('async function onReset'), auth.indexOf('async function onResendVerification'));
  assert.match(forgot, /emailServiceConfigured\(env\)/);
  assert.match(forgot, /deliverTokenEmail/);
  assert.match(reset, /passwordPolicyError\(password\)/);
  assert.match(reset, /confirm/);
});

test('Resend is server-side, requires a sending key and sender address and includes text and HTML', async () => {
  const email = await read('functions/lib/email.js');
  assert.match(email, /env\.RESEND_API_KEY/);
  assert.match(email, /env\.EMAIL_FROM/);
  assert.match(email, /https:\/\/api\.resend\.com\/emails/);
  assert.match(email, /authorization: 'Bearer '/);
  assert.match(email, /html,/);
  assert.match(email, /text,/);
  assert.match(email, /EMAIL_NOT_CONFIGURED/);
  assert.match(email, /EMAIL_PROVIDER_NETWORK/);
  assert.match(email, /EMAIL_PROVIDER_REJECTED/);
});

test('collaboration requests are persisted first and notifications use the shared server-side email service', async () => {
  const collabs = await read('functions/api/collabs.js');
  assert.ok(collabs.indexOf('INSERT INTO collaboration_requests') < collabs.indexOf('sendEmail(env, messages.admin)'));
  assert.match(collabs, /collaborationEmails\(env, requestRecord\)/);
  assert.match(collabs, /Promise\.allSettled/);
  assert.match(collabs, /email_notifications_sent/);
});

test('checkout requires current terms version, affirmative state and a server acceptance timestamp', async () => {
  const commerce = await read('functions/api/commerce/[[route]].js');
  const createOrder = commerce.slice(commerce.indexOf('async function createOrder'), commerce.indexOf('async function submitPayment'));
  assert.match(createOrder, /body\.accepted !== true \|\| body\.terms_accepted !== true/);
  assert.match(createOrder, /termsVersion !== TERMS_VERSION/);
  assert.match(createOrder, /const acceptedAt\s*=\s*new Date\(\)\.toISOString\(\)/);
  assert.match(createOrder, /terms_accepted_at/);
  assert.match(createOrder, /UPDATE users SET terms_version=\?,terms_accepted_at=\?,updated_at=\?/);
});

test('frontend sends actual signup and checkout checkbox state and links readable policy pages', async () => {
  const main = await read('src/main.js');
  assert.match(main, /terms_accepted: terms\?\.checked === true/);
  assert.match(main, /terms_version: CONFIG\.termsVersion/);
  assert.match(main, /data-auth-error="terms"/);
  assert.match(main, /\/terms#privacy/);
  assert.match(main, /terms_accepted: accepted/);
  assert.match(main, /data-checkout-terms-error/);
  assert.match(main, /startAuthCooldown\(button, 60/);
  assert.match(main, /authSubmitInFlight/);
  assert.match(main, /form\.dataset\.submitting === 'true'/);
});

test('direct password reset navigation renders the first-class reset page through the SPA fallback', async () => {
  const main = await read('src/main.js');
  const redirects = await read('public/_redirects');
  assert.match(main, /path === '\/reset-password'\) content = passwordResetPage\(\)/);
  assert.match(main, /function passwordResetPage\(\)/);
  assert.match(main, /function passwordRecoveryFormMarkup\(token = ''\)/);
  assert.match(redirects, /native SPA fallback/i);
  assert.deepEqual(redirects.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')), []);
});

test('migration adds acceptance evidence without replacing customer or order records', async () => {
  const migration = await read('migrations/0008_terms_acceptance_audit.sql');
  assert.match(migration, /ALTER TABLE users ADD COLUMN terms_version TEXT/);
  assert.match(migration, /ALTER TABLE users ADD COLUMN terms_accepted_at TEXT/);
  assert.match(migration, /ALTER TABLE orders ADD COLUMN terms_accepted_at TEXT/);
  assert.match(migration, /ALTER TABLE google_oauth_states ADD COLUMN terms_version TEXT/);
  assert.match(migration, /ALTER TABLE google_oauth_states ADD COLUMN terms_accepted_at TEXT/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM/i);
});
