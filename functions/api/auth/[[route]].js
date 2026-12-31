import { json, errorJson, readJson } from '../../_shared/http.js';
import {
  auditD1,
  clearSessionCookie,
  createD1Session,
  getD1User,
  readCookie,
  requireD1Admin,
  requireD1User,
  sessionCookie,
  sha256Hex
} from '../../_shared/d1-auth.js';
import {
  passwordResetEmail,
  sendEmail,
  verificationEmail
} from '../../lib/email.js';

const ADMIN_EMAIL_DEFAULT = 'wemabeatz263@gmail.com';
const PBKDF2_ITERATIONS = 100000;
const SESSION_COOKIE = 'wb_session';
const OAUTH_COOKIE = 'wb_oauth_state';
const TOKEN_LIFETIME = 60 * 60 * 24;
const RESET_LIFETIME = 60 * 60;
const TERMS_VERSION = '2026-12-26-v1';

function siteOrigin(env) {
  const url = new URL(env.SITE_URL || 'https://wemabeatz263.pages.dev');
  if (url.protocol !== 'https:' || url.hostname !== 'wemabeatz263.pages.dev') {
    throw Object.assign(new Error('Authentication site origin is not configured safely.'), { status: 503 });
  }
  return url.origin;
}

function assertSameOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (origin && origin !== siteOrigin(env)) {
    throw Object.assign(new Error('Cross-site requests are not accepted.'), { status: 403 });
  }
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return bytesToBase64Url(data);
}

function randomId() {
  return crypto.randomUUID();
}

function randomHex(bytes = 2) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function normalizeBillingAddress(value, country) {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('Billing information must be a valid object.'), { status: 400 });
  }
  const fields = ['billing_name','company','address_line1','address_line2','city','province','postal_code','country','tax_id'];
  const output = {};
  for (const field of fields) {
    const text = String(value[field] ?? '').trim();
    const max = field.startsWith('address_') ? 180 : field === 'tax_id' ? 80 : 120;
    if (text.length > max) throw Object.assign(new Error('Billing ' + field.replaceAll('_',' ') + ' is too long.'), { status: 400 });
    if (text) output[field] = text;
  }
  if (!output.country) output.country = country || 'Zimbabwe';
  return output;
}

function passwordPolicyError(value) {
  const password = String(value || '');
  if (password.length < 10 || password.length > 256) return 'Use a password with at least 10 characters (maximum 256).';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Include at least one uppercase letter, one lowercase letter and one number.';
  }
  return '';
}

function emailServiceConfigured(env) {
  return Boolean(String(env.RESEND_API_KEY || '').trim() && String(env.EMAIL_FROM || '').trim());
}

async function uniqueMemberCode(env) {
  const year = new Date().getUTCFullYear();
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const code = 'WMZ-' + year + '-' + randomHex(2);
    const existing = await env.DB.prepare('SELECT id FROM users WHERE member_code = ? LIMIT 1').bind(code).first();
    if (!existing) return code;
  }
  throw Object.assign(new Error('Could not allocate a unique member code. Please retry registration.'), { status: 503 });
}

function constantTimeEqual(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

async function hashPassword(password, saltBytes = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return {
    password_hash: bytesToBase64Url(new Uint8Array(bits)),
    password_salt: bytesToBase64Url(saltBytes)
  };
}

async function verifyPassword(password, hash, salt) {
  const saltBytes = salt ? base64UrlToBytes(salt) : new Uint8Array(16);
  const derived = await hashPassword(password, saltBytes);
  return constantTimeEqual(derived.password_hash, hash || randomToken(32));
}

async function limited(request, env, action, identity, limit = 8, windowSeconds = 900) {
  const now = Math.floor(Date.now() / 1000);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = await sha256Hex(action + ':' + ip + ':' + String(identity || '').toLowerCase());
  await env.DB.prepare(
    `INSERT INTO auth_rate_limits(bucket_key, window_started_at, attempts)
     VALUES (?, ?, 1)
     ON CONFLICT(bucket_key) DO UPDATE SET
       attempts = CASE WHEN ? - auth_rate_limits.window_started_at >= ? THEN 1 ELSE auth_rate_limits.attempts + 1 END,
       window_started_at = CASE WHEN ? - auth_rate_limits.window_started_at >= ? THEN ? ELSE auth_rate_limits.window_started_at END,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).bind(key, now, now, windowSeconds, now, windowSeconds, now).run();
  const row = await env.DB.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket_key = ?').bind(key).first();
  if (Number(row?.attempts || 0) > limit) {
    throw Object.assign(new Error('Too many attempts. Please try again later.'), { status: 429 });
  }
}

async function createActionToken(env, userId, purpose, expirySeconds) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = Math.floor(Date.now() / 1000) + expirySeconds;
  await env.DB.prepare(
    'INSERT INTO auth_tokens(token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)'
  ).bind(tokenHash, userId, purpose, expiresAt).run();
  return token;
}

async function deliverTokenEmail(env, user, purpose, token) {
  const message = purpose === 'verify_email'
    ? verificationEmail(env, user, token)
    : passwordResetEmail(env, user, token);
  try {
    return await sendEmail(env, { to: user.email, ...message });
  } catch (error) {
    console.error('[WEMABEATZ] Authentication email delivery failed:', {
      purpose,
      status: error?.status || 502
    });
    return {
      sent: false,
      reason: error?.code === 'EMAIL_NOT_CONFIGURED' ? 'not_configured' : 'provider_error'
    };
  }
}

function sanitizedUser(user) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    display_name: user.display_name || user.full_name,
    role: user.role,
    member_code: user.member_code,
    email_verified: Boolean(user.email_verified),
    country: user.country || 'Zimbabwe',
    phone: user.phone || null,
    billing: user.billing || {},
    username: user.username || null,
    avatar_url: user.avatar_url || null,
    artist_name: user.artist_name || null
  };
}

function redirectResponse(url, cookies = []) {
  const headers = new Headers({ location: url, 'cache-control': 'no-store' });
  for (const value of cookies) headers.append('set-cookie', value);
  return new Response(null, { status: 302, headers });
}

function safeNext(value, role) {
  const path = String(value || '/account');
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    return role === 'admin' || role === 'super_admin' ? '/admin' : '/account';
  }
  const pathname = new URL(path, 'https://wemabeatz263.pages.dev').pathname;
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return role === 'admin' || role === 'super_admin' ? path : '/account';
  }
  return path;
}

function oauthCookie(state, maxAge = 600) {
  return OAUTH_COOKIE + '=' + encodeURIComponent(state) + '; Path=/api/auth; Max-Age=' + maxAge + '; HttpOnly; Secure; SameSite=Lax';
}

function clearOauthCookie() {
  return OAUTH_COOKIE + '=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
}

async function onRegister(request, env) {
  assertSameOrigin(request, env);
  const body = await readJson(request, 20000);
  const fullName = String(body.full_name || body.legal_name || body.name || '').trim();
  const displayName = String(body.display_name || '').trim() || fullName;
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const termsAccepted = body.terms_accepted === true || body.accepted_terms === true || body.terms === true;
  const termsVersion = String(body.terms_version || '').trim();
  if (fullName.length < 2 || fullName.length > 120) return errorJson('Enter your full legal name (2–120 characters).', 400);
  if (displayName.length < 2 || displayName.length > 100) return errorJson('Display name must contain 2–100 characters.', 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return errorJson('Enter a valid email address.', 400);
  const passwordError = passwordPolicyError(password);
  if (passwordError) return errorJson(passwordError, 400);
  if (!termsAccepted) return errorJson('Accept the WEMABEATZ Terms and Privacy information to create an account.', 400);
  if (termsVersion !== TERMS_VERSION) return errorJson('The Terms and Privacy version has changed. Refresh the page and review the latest policy before creating your account.', 409);
  if (!emailServiceConfigured(env)) {
    return errorJson('Email verification is not configured. WEMABEATZ cannot create an email/password account until a verified EMAIL_FROM sender is configured. Google sign-up remains available.', 503);
  }
  const country = String(body.country || 'Zimbabwe').trim().slice(0, 80) || 'Zimbabwe';
  const phone = String(body.phone || '').trim().slice(0, 32) || null;
  const billing = normalizeBillingAddress(body.billing, country);
  const billingJson = JSON.stringify(billing);
  await limited(request, env, 'register', email, 5, 3600);
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').bind(email).first();
  if (existing) return errorJson('An account already exists for this email. Sign in or use Forgot password?', 409);

  const passwordData = await hashPassword(password);
  const userId = randomId();
  const memberCode = await uniqueMemberCode(env);
  const role = 'user';
  const now = new Date().toISOString();
  const verificationToken = randomToken(32);
  const verificationHash = await sha256Hex(verificationToken);
  const verificationExpiry = Math.floor(Date.now() / 1000) + TOKEN_LIFETIME;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users(id,member_code,full_name,display_name,email,password_hash,password_salt,role,
        email_verified,country,phone,billing_json,must_reset_password,terms_version,terms_accepted_at,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,0,?,?,?,0,?,?,?,?)`
    ).bind(userId,memberCode,fullName,displayName,email,passwordData.password_hash,passwordData.password_salt,role,
      country,phone,billingJson,TERMS_VERSION,now,now,now),
    env.DB.prepare(
      `INSERT INTO customer_profiles(user_id,legal_name,display_name,phone,country,billing_json,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)`
    ).bind(userId,fullName,displayName,phone,country,billingJson,now,now),
    env.DB.prepare(
      'INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,?,?)'
    ).bind(verificationHash,userId,'verify_email',verificationExpiry),
    env.DB.prepare(
      `INSERT INTO agreement_acceptances(id,user_id,agreement_id,agreement_version,accepted_at,acceptance_type,metadata_json)
       VALUES(?,?,?,?,?,'terms_privacy',?)`
    ).bind(randomId(),userId,'terms-and-privacy',TERMS_VERSION,now,JSON.stringify({ source:'email_signup', user_agent:(request.headers.get('user-agent')||'').slice(0,300) }))
  ]);
  const delivery = await deliverTokenEmail(env, { id:userId, full_name:fullName, email }, 'verify_email', verificationToken);
  if (!delivery.sent) {
    await env.DB.prepare('UPDATE auth_tokens SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL').bind(new Date().toISOString(),verificationHash).run();
    return errorJson('The verification email could not be delivered. The verification token has been invalidated; retry after email service is restored.', 502);
  }
  await auditD1(env,userId,'auth.register','user',userId,{role,terms_accepted:true,terms_version:TERMS_VERSION,email_delivery_sent:true});
  return json({
    ok:true,
    user:sanitizedUser({id:userId,email,full_name:fullName,display_name:displayName,role,member_code:memberCode,email_verified:false,country,phone}),
    redirect:'/account',
    verification_email_sent:true,
    verification_email_error:null,
    verification_required:true,
    terms_version:TERMS_VERSION
  },201);
}

async function onLogin(request, env) {
  assertSameOrigin(request, env);
  const body = await readJson(request, 12000);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!email || !password || email.length > 200 || password.length > 256) return errorJson('Enter your email address and password.', 400);
  await limited(request, env, 'login', email, 10, 900);
  const user = await env.DB.prepare(
    `SELECT id,email,full_name,display_name,role,member_code,email_verified,country,phone,username,
            avatar_url,artist_name,is_suspended,account_status,must_reset_password,password_hash,password_salt
       FROM users WHERE email=? COLLATE NOCASE LIMIT 1`
  ).bind(email).first();
  const valid = await verifyPassword(password,user?.password_hash,user?.password_salt);
  if (!user) return errorJson('Email or password was not accepted. Use Forgot password? if you need to set a new password.',401);
  if (user.is_suspended || user.account_status === 'suspended') return errorJson('This account is currently restricted. Contact WEMABEATZ support.',403);
  if (user.must_reset_password) return json({error:'Set a new password for your migrated account before signing in. Use Forgot password? to receive a secure reset link.',code:'PASSWORD_RESET_REQUIRED',redirect:'/account'},403);
  if (!user.password_hash || !valid) return errorJson('Email or password was not accepted. Use Forgot password? if you need to set a new password.',401);
  if (!user.email_verified) return json({error:'Confirm your email address before signing in. Use Resend verification to receive a new link.',code:'EMAIL_NOT_VERIFIED'},403);
  const now = new Date().toISOString();
  await env.DB.prepare('UPDATE users SET last_login_at=?,updated_at=? WHERE id=? AND account_status=\'active\' AND is_suspended=0')
    .bind(now,now,user.id).run();
  const session = await createD1Session(user.id,env,request);
  await auditD1(env,user.id,'auth.login','user',user.id);
  user.last_login_at = now;
  return json({
    ok:true,
    user:sanitizedUser(user),
    redirect:['admin','super_admin'].includes(user.role)?'/admin':'/account'
  },200,{'set-cookie':sessionCookie(session.token)});
}

async function onLogout(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && env.DB) {
    try {
      const hash = await sha256Hex(token);
      const session = await env.DB.prepare('SELECT user_id FROM sessions WHERE token_hash = ? LIMIT 1').bind(hash).first();
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
      if (session?.user_id) await auditD1(env, session.user_id, 'auth.logout', 'user', session.user_id);
    } catch (error) {
      console.error('[WEMABEATZ] Session revocation failed during logout:', { status: error?.status || 500 });
    }
  }
  return json({ success: true }, 200, { 'set-cookie': clearSessionCookie() });
}
async function onSession(request, env) {
  const user = await getD1User(request, env);
  return json({
    authenticated: Boolean(user),
    user: user ? sanitizedUser(user) : null
  }, 200, { 'cache-control': 'no-store' });
}

async function onMe(request, env) {
  const user = await getD1User(request, env);
  if (!user) {
    return json({
      authenticated: false,
      user: null,
      error: 'No active WEMABEATZ session.'
    }, 401, { 'cache-control': 'no-store' });
  }
  return json({
    authenticated: true,
    user: sanitizedUser(user)
  }, 200, { 'cache-control': 'no-store' });
}

async function onProfileUpdate(request, env) {
  assertSameOrigin(request,env);
  const current = await getD1User(request,env);
  if (!current) return errorJson('Sign in to update your account profile.',401);
  if (!current.email_verified || current.must_reset_password) {
    return errorJson('Verify your email and complete any required password reset before changing account settings.',403);
  }
  const body = await readJson(request,12000);
  const fullName = body.full_name === undefined && body.legal_name === undefined
    ? current.full_name : String(body.legal_name ?? body.full_name).trim();
  const displayName = body.display_name === undefined
    ? (current.display_name || current.full_name) : String(body.display_name).trim();
  const phone = body.phone === undefined ? (current.phone || null) : (String(body.phone).trim().slice(0,32) || null);
  const country = body.country === undefined ? (current.country || 'Zimbabwe') : (String(body.country).trim().slice(0,80) || 'Zimbabwe');
  if (fullName.length < 2 || fullName.length > 120) return errorJson('Full legal name must contain 2–120 characters.',400);
  if (displayName.length < 2 || displayName.length > 100) return errorJson('Display name must contain 2–100 characters.',400);
  if (phone && phone.length < 7) return errorJson('Enter a valid phone number.',400);
  const billing = normalizeBillingAddress(body.billing === undefined ? current.billing : body.billing,country);
  const billingJson = JSON.stringify(billing);
  const now = new Date().toISOString();
  const changes = { full_name:fullName, display_name:displayName, phone, country, billing };
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET full_name=?,display_name=?,phone=?,country=?,billing_json=?,updated_at=? WHERE id=?')
      .bind(fullName,displayName,phone,country,billingJson,now,current.id),
    env.DB.prepare(
      `INSERT INTO customer_profiles(user_id,legal_name,display_name,phone,country,billing_json,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET legal_name=excluded.legal_name,display_name=excluded.display_name,
         phone=excluded.phone,country=excluded.country,billing_json=excluded.billing_json,updated_at=excluded.updated_at`
    ).bind(current.id,fullName,displayName,phone,country,billingJson,now,now),
    env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
      .bind(randomId(),current.id,'profile.updated','user',current.id,JSON.stringify(changes))
  ]);
  const user = await env.DB.prepare(
    `SELECT u.id,u.email,u.full_name,u.display_name,u.role,u.member_code,u.email_verified,u.country,u.phone,
            u.username,u.avatar_url,u.artist_name,u.must_reset_password,cp.billing_json
       FROM users u LEFT JOIN customer_profiles cp ON cp.user_id=u.id WHERE u.id=?`
  ).bind(current.id).first();
  return json({ok:true,user:sanitizedUser({...user,billing:user.billing_json?JSON.parse(user.billing_json):billing})});
}

async function onVerify(request, env) {
  const token = new URL(request.url).searchParams.get('token') || '';
  const tokenHash = await sha256Hex(token);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const now = new Date().toISOString();
  const claim = now + ':' + randomToken(8);
  const row = await env.DB.prepare(
    `SELECT user_id FROM auth_tokens
      WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > ? LIMIT 1`
  ).bind(tokenHash, nowSeconds).first();
  if (!row) return redirectResponse(siteOrigin(env) + '/account?verified=expired');
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE auth_tokens SET consumed_at = ?
        WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at IS NULL AND expires_at > ?`
    ).bind(claim, tokenHash, nowSeconds),
    env.DB.prepare(
      `UPDATE users SET email_verified = 1, updated_at = ?
        WHERE id = ? AND EXISTS (
          SELECT 1 FROM auth_tokens
           WHERE token_hash = ? AND purpose = 'verify_email' AND consumed_at = ?
        )`
    ).bind(now, row.user_id, tokenHash, claim)
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) {
    return redirectResponse(siteOrigin(env) + '/account?verified=expired');
  }
  const user = await env.DB.prepare('SELECT id FROM users WHERE id = ? AND email_verified = 1 LIMIT 1').bind(row.user_id).first();
  if (!user) return redirectResponse(siteOrigin(env) + '/account?verified=expired');
  const session = await createD1Session(user.id, env, request);
  await auditD1(env, row.user_id, 'auth.email_verified', 'user', row.user_id);
  return redirectResponse(siteOrigin(env) + '/account?verified=1', [sessionCookie(session.token)]);
}
async function onForgot(request, env) {
  assertSameOrigin(request, env);
  if (!emailServiceConfigured(env)) {
    return errorJson('Password reset email sending is not configured yet. Add RESEND_API_KEY and EMAIL_FROM in Cloudflare Pages Production.', 503);
  }
  const body = await readJson(request, 8000);
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return errorJson('Enter a valid email address.', 400);
  await limited(request, env, 'forgot', email, 5, 3600);
  const user = await env.DB.prepare(
    'SELECT id, email, full_name FROM users WHERE email = ? COLLATE NOCASE AND is_suspended = 0 LIMIT 1'
  ).bind(email).first();
  if (user) {
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND purpose = 'reset_password' AND consumed_at IS NULL"
    ).bind(now, user.id).run();
    const token = await createActionToken(env, user.id, 'reset_password', RESET_LIFETIME);
    const delivery = await deliverTokenEmail(env, user, 'reset_password', token);
    if (!delivery.sent) return errorJson('We could not send the password reset email. Please try again later.', 502);
    await auditD1(env, user.id, 'auth.password_reset_requested', 'user', user.id, { email_delivery_sent: true });
  }
  return json({ success: true, message: 'If an account matches that address, a password reset email has been sent.' });
}
async function onReset(request, env) {
  assertSameOrigin(request, env);
  const body = await readJson(request, 10000);
  const token = String(body.token || '');
  const password = String(body.password || '');
  const confirm = String(body.confirm_password || body.confirmPassword || '');
  const passwordError = passwordPolicyError(password);
  if (passwordError) return errorJson(passwordError, 400);
  if (password !== confirm) return errorJson('Your password confirmation does not match.', 400);
  if (token.length < 20 || token.length > 256) return errorJson('This password reset link is invalid or expired.', 400);
  const tokenHash = await sha256Hex(token);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const now = new Date().toISOString();
  const claim = now + ':' + randomToken(8);
  const tokenRow = await env.DB.prepare(
    `SELECT user_id FROM auth_tokens
      WHERE token_hash = ? AND purpose = 'reset_password' AND consumed_at IS NULL AND expires_at > ? LIMIT 1`
  ).bind(tokenHash, nowSeconds).first();
  if (!tokenRow) return errorJson('This password reset link is invalid or expired.', 400);
  const passwordData = await hashPassword(password);
  const resetResults = await env.DB.batch([
    env.DB.prepare(
      `UPDATE auth_tokens SET consumed_at = ?
        WHERE token_hash = ? AND purpose = 'reset_password' AND consumed_at IS NULL AND expires_at > ?`
    ).bind(claim, tokenHash, nowSeconds),
    env.DB.prepare(
      `UPDATE users SET password_hash = ?, password_salt = ?, must_reset_password = 0,
        password_changed_at = ?, updated_at = ?
        WHERE id = ? AND is_suspended = 0 AND EXISTS (
          SELECT 1 FROM auth_tokens
           WHERE token_hash = ? AND purpose = 'reset_password' AND consumed_at = ?
        )`
    ).bind(passwordData.password_hash, passwordData.password_salt, now, now, tokenRow.user_id, tokenHash, claim),
    env.DB.prepare(
      `DELETE FROM sessions WHERE user_id = ?
        AND EXISTS (
          SELECT 1 FROM auth_tokens
           WHERE token_hash = ? AND purpose = 'reset_password' AND consumed_at = ?
        )`
    ).bind(tokenRow.user_id, tokenHash, claim)
  ]);
  if (Number(resetResults[0]?.meta?.changes || 0) !== 1 || Number(resetResults[1]?.meta?.changes || 0) !== 1) {
    return errorJson('This password reset link is invalid or expired.', 400);
  }
  const user = await env.DB.prepare('SELECT id, email, full_name FROM users WHERE id = ?').bind(tokenRow.user_id).first();
  await auditD1(env, tokenRow.user_id, 'auth.password_changed', 'user', tokenRow.user_id);
  if (user) {
    const { securityNoticeEmail } = await import('../../lib/email.js');
    const message = securityNoticeEmail(env, user, 'Your account password was changed. All previous sessions were signed out');
    await sendEmail(env, { to: user.email, ...message }).catch(error => {
      console.error('[WEMABEATZ] Security notice email failed:', { status: error?.status || 502 });
    });
  }
  return json({ success: true, redirect: '/account?password=updated' });
}

async function onResendVerification(request, env) {
  assertSameOrigin(request, env);
  if (!emailServiceConfigured(env)) {
    return errorJson('Verification email sending is not configured yet. Add RESEND_API_KEY and EMAIL_FROM in Cloudflare Pages Production.', 503);
  }
  const body = await readJson(request, 8000);
  const sessionUser = await getD1User(request, env);
  const email = String(body.email || sessionUser?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return errorJson('Enter a valid email address to resend verification.', 400);
  }
  await limited(request, env, 'resend_verification', email, 5, 3600);
  const user = await env.DB.prepare(
    'SELECT id,email,full_name,email_verified,is_suspended FROM users WHERE email = ? COLLATE NOCASE LIMIT 1'
  ).bind(email).first();
  if (!user || user.is_suspended || user.email_verified) {
    return json({ success: true, email_sent: false, message: 'If this address belongs to an unverified WEMABEATZ account, a verification email will be sent.' });
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND purpose = 'verify_email' AND consumed_at IS NULL"
  ).bind(now, user.id).run();
  const token = await createActionToken(env, user.id, 'verify_email', TOKEN_LIFETIME);
  const delivery = await deliverTokenEmail(env, user, 'verify_email', token);
  if (!delivery.sent) return errorJson('We could not send the verification email. Please try again later.', 502);
  return json({ success: true, email_sent: true, message: 'Verification email sent. Check your inbox and Spam folder.' });
}
async function onEmailStatus(request, env) {
  const user = await requireD1Admin(request, env);
  return json({
    configured: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
    sender: env.EMAIL_FROM || null,
    provider: 'resend',
    checked_by: user.email
  });
}

async function onProfileChangeRequest(request, env) {
  assertSameOrigin(request, env);
  const user = await requireD1User(request, env);
  const body = await readJson(request, 10000);
  const fields = Array.isArray(body.requested_fields) ? body.requested_fields : [];
  const proposed = body.proposed_values && typeof body.proposed_values === 'object' ? body.proposed_values : {};
  const allowed = new Set(['full_name', 'phone', 'username', 'artist_name']);
  const requested = [...new Set(fields.map(value => String(value || '').trim()))];
  if (!requested.length || requested.length > 4 || requested.some(field => !allowed.has(field))) {
    return errorJson('Choose supported identity details. Email-address changes require a separate verified email-change process.', 400);
  }
  const changes = {};
  for (const field of requested) {
    const value = String(proposed[field] || '').trim();
    const max = field === 'full_name' || field === 'artist_name' ? 120 : 80;
    if (!value || value.length > max || (field === 'full_name' && value.length < 2)) {
      return errorJson('Enter a valid proposed value for ' + field.replace('_', ' ') + '.', 400);
    }
    changes[field] = value;
  }
  const reason = String(body.reason || '').trim();
  if (reason.length < 10 || reason.length > 1000) return errorJson('Explain the requested change in 10–1000 characters.', 400);
  const id = randomId();
  await env.DB.prepare(
    'INSERT INTO profile_change_requests(id,user_id,requested_changes_json,status) VALUES(?,?,?,?)'
  ).bind(id, user.id, JSON.stringify({ requested_fields: requested, proposed_values: changes, reason }), 'pending').run();
  await auditD1(env, user.id, 'profile.change_requested', 'profile_change_request', id, { fields: requested });
  return json({ ok: true, request_id: id, status: 'pending' }, 201);
}

async function onAdminProfileChanges(request, env) {
  const admin = await requireD1Admin(request, env);
  const result = await env.DB.prepare(
    'SELECT r.id,r.user_id,r.requested_changes_json,r.status,r.review_reason,r.created_at,u.email,u.full_name AS account_name ' +
    'FROM profile_change_requests r JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 100'
  ).all();
  const requests = (result.results || []).map(row => {
    let parsed = {};
    try { parsed = JSON.parse(row.requested_changes_json || '{}'); }
    catch {
      console.error('[WEMABEATZ] Invalid profile-change payload in D1:', { request_id: row.id });
    }
    return {
      id: row.id,
      user_id: row.user_id,
      email: row.email,
      account_name: row.account_name,
      requested_fields: Array.isArray(parsed.requested_fields) ? parsed.requested_fields : [],
      proposed_values: parsed.proposed_values || {},
      old_values: {},
      reason: parsed.reason || '',
      status: row.status,
      review_note: row.review_reason || null,
      created_at: row.created_at
    };
  });
  return json({ requests, checked_by: admin.id });
}

async function onReviewProfileChange(request, env, requestId) {
  const admin = await requireD1Admin(request, env);
  const body = await readJson(request, 5000);
  const approve = body.approve === true;
  const note = String(body.note || '').trim();
  if (!approve && note.length < 5) return errorJson('Enter a clear rejection reason of at least 5 characters.', 400);
  const item = await env.DB.prepare(
    "SELECT id,user_id,requested_changes_json FROM profile_change_requests WHERE id=? AND status='pending' LIMIT 1"
  ).bind(requestId).first();
  if (!item) return errorJson('This identity request is no longer pending.', 409);
  let payload;
  try { payload = JSON.parse(item.requested_changes_json || '{}'); }
  catch { return errorJson('This identity request contains invalid data and cannot be approved.', 409); }
  const changes = payload.proposed_values && typeof payload.proposed_values === 'object' ? payload.proposed_values : {};
  const allowed = new Set(['full_name', 'phone', 'username', 'artist_name']);
  const statements = [];
  const now = new Date().toISOString();
  if (approve) {
    for (const [field, value] of Object.entries(changes)) {
      if (!allowed.has(field)) return errorJson('This request includes an unsupported identity field.', 409);
      const text = String(value || '').trim();
      if (!text) return errorJson('This request contains an empty identity value.', 409);
      statements.push(env.DB.prepare('UPDATE users SET ' + field + '=?,updated_at=? WHERE id=?')
        .bind(text, now, item.user_id));
    }
  }
  statements.push(env.DB.prepare(
    "UPDATE profile_change_requests SET status=?,reviewed_by=?,review_reason=?,reviewed_at=? WHERE id=? AND status='pending'"
  ).bind(approve ? 'approved' : 'rejected', admin.id, note || (approve ? 'Approved after administrator review.' : null), now, requestId));
  const results = await env.DB.batch(statements);
  const last = results[results.length - 1];
  if (Number(last?.meta?.changes || 0) !== 1) return errorJson('This identity request was already reviewed.', 409);
  await auditD1(env, admin.id, approve ? 'profile.change_approved' : 'profile.change_rejected', 'profile_change_request', requestId, {
    target_user_id: item.user_id,
    fields: Object.keys(changes),
    note: note || null
  });
  return json({ ok: true, status: approve ? 'approved' : 'rejected' });
}

async function onGoogleStart(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return errorJson('Google sign-in is not configured on this deployment yet.', 503);
  }
  const url = new URL(request.url);
  const nextPath = safeNext(url.searchParams.get('next'), 'user');
  const termsVersion = url.searchParams.get('terms_version') === TERMS_VERSION && url.searchParams.get('terms_accepted') === 'true' ? TERMS_VERSION : null;
  const termsAcceptedAt = termsVersion ? new Date().toISOString() : null;
  const state = randomToken(32);
  const verifier = randomToken(48);
  const challengeBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = bytesToBase64Url(new Uint8Array(challengeBytes));
  const stateHash = await sha256Hex(state);
  const expiresAt = Math.floor(Date.now() / 1000) + 600;
  await env.DB.prepare(
    'INSERT INTO google_oauth_states(state_hash, code_verifier, next_path, terms_version, terms_accepted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(stateHash, verifier, nextPath, termsVersion, termsAcceptedAt, expiresAt).run();
  const callback = siteOrigin(env) + '/api/auth/callback';
  const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorize.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', callback);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', 'openid email profile');
  authorize.searchParams.set('state', state);
  authorize.searchParams.set('code_challenge', challenge);
  authorize.searchParams.set('code_challenge_method', 'S256');
  authorize.searchParams.set('prompt', 'select_account');
  return redirectResponse(authorize.toString(), [oauthCookie(state)]);
}

async function onGoogleCallback(request, env) {
  const url = new URL(request.url);
  const providerError = url.searchParams.get('error') || '';
  if (providerError) {
    const oauthStatus = /access_denied|cancelled|user_cancelled/i.test(providerError) ? 'cancelled' : 'failed';
    return redirectResponse(siteOrigin(env) + '/account?oauth=' + oauthStatus, [clearOauthCookie()]);
  }
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const cookieState = readCookie(request, OAUTH_COOKIE);
  if (!state || !code || !cookieState || !constantTimeEqual(state, cookieState)) {
    return redirectResponse(siteOrigin(env) + '/account?oauth=invalid', [clearOauthCookie()]);
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return redirectResponse(siteOrigin(env) + '/account?oauth=not_configured', [clearOauthCookie()]);
  }
  const stateHash = await sha256Hex(state);
  const saved = await env.DB.prepare(
    'SELECT code_verifier, next_path, terms_version, terms_accepted_at FROM google_oauth_states WHERE state_hash = ? AND expires_at > ? LIMIT 1'
  ).bind(stateHash, Math.floor(Date.now() / 1000)).first();
  if (!saved) return redirectResponse(siteOrigin(env) + '/account?oauth=expired', [clearOauthCookie()]);
  await env.DB.prepare('DELETE FROM google_oauth_states WHERE state_hash = ?').bind(stateHash).run();

  const callback = siteOrigin(env) + '/api/auth/callback';
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callback,
      grant_type: 'authorization_code',
      code_verifier: saved.code_verifier
    })
  });
  if (!tokenResponse.ok) return redirectResponse(siteOrigin(env) + '/account?oauth=failed', [clearOauthCookie()]);
  const tokenData = await tokenResponse.json();
  const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: 'Bearer ' + tokenData.access_token }
  });
  if (!profileResponse.ok) return redirectResponse(siteOrigin(env) + '/account?oauth=failed', [clearOauthCookie()]);
  const profile = await profileResponse.json();
  const email = String(profile.email || '').trim().toLowerCase();
  const providerId = String(profile.sub || '');
  if (!email || !providerId || profile.email_verified !== true) {
    return redirectResponse(siteOrigin(env) + '/account?oauth=unverified_email', [clearOauthCookie()]);
  }

  const linked = await env.DB.prepare(
    'SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ? LIMIT 1'
  ).bind('google', providerId).first();
  let user = linked
    ? await env.DB.prepare('SELECT id,email,full_name,display_name,role,member_code,email_verified,country,phone,username,avatar_url,artist_name,is_suspended,account_status,must_reset_password FROM users WHERE id = ?').bind(linked.user_id).first()
    : await env.DB.prepare('SELECT id,email,full_name,display_name,role,member_code,email_verified,country,phone,username,avatar_url,artist_name,is_suspended,account_status,must_reset_password FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').bind(email).first();

  if (user && user.email.toLowerCase() !== email) {
    return redirectResponse(siteOrigin(env) + '/account?oauth=account_mismatch', [clearOauthCookie()]);
  }
  const adminEmail = String(env.ADMIN_EMAIL || ADMIN_EMAIL_DEFAULT).trim().toLowerCase();
  if (!user) {
    if (saved.terms_version !== TERMS_VERSION || !saved.terms_accepted_at) {
      return redirectResponse(siteOrigin(env) + '/account?oauth=terms_required', [clearOauthCookie()]);
    }
    const id = randomId();
    const memberCode = await uniqueMemberCode(env);
    const fullName = String(profile.name || email.split('@')[0]).trim().slice(0, 120);
    await env.DB.prepare(
      `INSERT INTO users(id,member_code,full_name,display_name,email,role,email_verified,avatar_url,country,must_reset_password,terms_version,terms_accepted_at,last_login_at)
       VALUES(?,?,?,?,?,?,1,?,'Zimbabwe',0,?,?,?)`
    ).bind(id,memberCode,fullName,fullName,email,email === adminEmail ? 'super_admin' : 'user',profile.picture || null,TERMS_VERSION,saved.terms_accepted_at,new Date().toISOString()).run();
    user = await env.DB.prepare(
      'SELECT id,email,full_name,display_name,role,member_code,email_verified,country,phone,username,avatar_url,artist_name,is_suspended,account_status,must_reset_password FROM users WHERE id = ?'
    ).bind(id).first();
  } else {
    const nextRole = user.email.toLowerCase() === adminEmail ? 'super_admin' : user.role;
    await env.DB.prepare(
      'UPDATE users SET email_verified = 1, avatar_url = COALESCE(avatar_url, ?), role = ?, must_reset_password = 0, updated_at = ? WHERE id = ?'
    ).bind(profile.picture || null, nextRole, new Date().toISOString(), user.id).run();
    if (saved.terms_version === TERMS_VERSION && saved.terms_accepted_at) {
      await env.DB.prepare(
        'UPDATE users SET terms_version = ?, terms_accepted_at = ?, updated_at = ? WHERE id = ?'
      ).bind(TERMS_VERSION, saved.terms_accepted_at, new Date().toISOString(), user.id).run();
    }
    user.role = nextRole;
    user.email_verified = 1;
  }
  if (user.is_suspended || user.account_status === 'suspended') return redirectResponse(siteOrigin(env) + '/account?oauth=suspended', [clearOauthCookie()]);
  const loginAt = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET last_login_at=?,updated_at=? WHERE id=?').bind(loginAt,loginAt,user.id),
    env.DB.prepare(
      `INSERT INTO customer_profiles(user_id,legal_name,display_name,phone,country,billing_json,created_at,updated_at)
       SELECT id,full_name,COALESCE(NULLIF(trim(display_name),''),full_name),phone,country,billing_json,?,?
         FROM users WHERE id=?
       ON CONFLICT(user_id) DO UPDATE SET
         legal_name=excluded.legal_name,
         display_name=COALESCE(NULLIF(customer_profiles.display_name,''),excluded.display_name),
         phone=COALESCE(customer_profiles.phone,excluded.phone),
         country=COALESCE(NULLIF(customer_profiles.country,''),excluded.country),
         updated_at=excluded.updated_at`
    ).bind(loginAt,loginAt,user.id)
  ]);
  if (saved.terms_version === TERMS_VERSION && saved.terms_accepted_at) {
    await env.DB.prepare(
      `INSERT INTO agreement_acceptances(id,user_id,agreement_id,agreement_version,accepted_at,acceptance_type,metadata_json)
       VALUES(?,?, 'terms-and-privacy', ?, ?, 'terms_privacy', ?)`
    ).bind(randomId(),user.id,TERMS_VERSION,saved.terms_accepted_at,JSON.stringify({source:'google_oauth',provider:'google'})).run();
    await env.DB.prepare('UPDATE users SET terms_version=?,terms_accepted_at=? WHERE id=?')
      .bind(TERMS_VERSION,saved.terms_accepted_at,user.id).run();
  }
  await env.DB.prepare(
    'INSERT OR IGNORE INTO oauth_accounts(id, user_id, provider, provider_user_id, provider_email) VALUES (?, ?, ?, ?, ?)'
  ).bind(randomId(), user.id, 'google', providerId, email).run();
  const session = await createD1Session(user.id, env, request);
  await auditD1(env, user.id, 'auth.google_login', 'user', user.id, { provider: 'google' });
  const destination = ['admin', 'super_admin'].includes(user.role) ? '/admin' : safeNext(saved.next_path, user.role);
  return redirectResponse(siteOrigin(env) + destination, [sessionCookie(session.token), clearOauthCookie()]);
}

export async function onRequest({ request, env }) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method.toUpperCase();

    if (path === '/api/auth/health' && method === 'GET') {
      let d1 = false;
      let status = 200;
      try {
        if (!env.DB) throw new Error('D1 binding is missing.');
        await env.DB.prepare('SELECT 1 AS ok').first();
        d1 = true;
      } catch (error) {
        status = 503;
        console.error('[WEMABEATZ] Auth health D1 probe failed:', {
          message: String(error?.message || 'D1 health probe failed').slice(0, 160)
        });
      }
      const siteUrl = String(env.SITE_URL || '').trim();
      const googleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
      const validSiteUrl = siteUrl === 'https://wemabeatz263.pages.dev';
      return json({
        d1,
        google_client_id_set: Boolean(googleClientId),
        google_client_id: googleClientId || null,
        google_client_secret_set: Boolean(String(env.GOOGLE_CLIENT_SECRET || '').trim()),
        google_redirect_uri: validSiteUrl ? siteUrl + '/api/auth/callback' : null,
        resend_set: Boolean(String(env.RESEND_API_KEY || '').trim()),
        email_from_set: Boolean(String(env.EMAIL_FROM || '').trim()),
        site_url: validSiteUrl
      }, status, { 'cache-control': 'no-store' });
    }

    if (path === '/api/auth/logout' && method === 'POST') return await onLogout(request, env);
    if (!env.DB) return errorJson('Cloudflare D1 identity storage is unavailable.', 503);
    if (path === '/api/auth/register' && method === 'POST') return await onRegister(request, env);
    if (path === '/api/auth/login' && method === 'POST') return await onLogin(request, env);
    if (path === '/api/auth/me' && method === 'GET') return await onMe(request, env);
    if (path === '/api/auth/session' && method === 'GET') return await onSession(request, env);
    if (path === '/api/auth/profile' && method === 'PUT') return await onProfileUpdate(request, env);
    if (path === '/api/auth/profile-change-requests' && method === 'POST') return await onProfileChangeRequest(request, env);
    if (path === '/api/auth/profile-change-requests' && method === 'GET') return await onAdminProfileChanges(request, env);
    const profileReview = path.match(/^\/api\/auth\/profile-change-requests\/([0-9a-f-]{36})\/review$/i);
    if (profileReview && method === 'POST') return await onReviewProfileChange(request, env, profileReview[1]);
    if (path === '/api/auth/verify' && method === 'GET') return await onVerify(request, env);
    if (path === '/api/auth/forgot' && method === 'POST') return await onForgot(request, env);
    if (path === '/api/auth/reset' && method === 'POST') return await onReset(request, env);
    if (path === '/api/auth/resend-verification' && method === 'POST') return await onResendVerification(request, env);
    if (path === '/api/auth/email-status' && method === 'GET') return await onEmailStatus(request, env);
    if (path === '/api/auth/google' && method === 'GET') return await onGoogleStart(request, env);
    if (path === '/api/auth/callback' && method === 'GET') return await onGoogleCallback(request, env);
    return errorJson('Authentication endpoint not found.', 404);
  } catch (error) {
    console.error('[WEMABEATZ] D1 authentication request failed:', {
      path: new URL(request.url).pathname,
      status: error?.status || 500
    });
    const status = Number(error?.status) || 500;
    const message = status >= 500 ? 'Authentication is temporarily unavailable.' : error.message;
    return errorJson(message, status);
  }
}
