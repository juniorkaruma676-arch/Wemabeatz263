import { json } from './http.js';

const SESSION_COOKIE = 'wb_session';

export function readCookie(request, name) {
  const cookie = request.headers.get('cookie') || '';
  const prefix = name + '=';
  for (const part of cookie.split(';')) {
    const entry = part.trim();
    if (entry.startsWith(prefix)) return decodeURIComponent(entry.slice(prefix.length));
  }
  return '';
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function sessionCookie(token, maxAgeSeconds = 60 * 60 * 24 * 30) {
  return SESSION_COOKIE + '=' + encodeURIComponent(token) + '; Path=/; Max-Age=' + maxAgeSeconds + '; HttpOnly; Secure; SameSite=Lax';
}

export function clearSessionCookie() {
  return SESSION_COOKIE + '=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
}

export async function getD1User(request, env) {
  if (!env.DB) return null;
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 256) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.full_name, u.display_name, u.role, u.member_code, u.email_verified,
            u.country, u.phone, u.username, u.avatar_url, u.artist_name, u.is_suspended,
            u.account_status, u.last_login_at, u.must_reset_password,
            cp.billing_json
       FROM sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN customer_profiles cp ON cp.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`
  ).bind(hash, Math.floor(Date.now() / 1000)).first();
  if (!row || row.is_suspended || row.account_status === 'suspended') return null;
  await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?')
    .bind(new Date().toISOString(), hash).run();
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    display_name: row.display_name || row.full_name,
    role: row.role,
    member_code: row.member_code,
    email_verified: Boolean(row.email_verified),
    country: row.country,
    phone: row.phone,
    username: row.username,
    avatar_url: row.avatar_url,
    artist_name: row.artist_name,
    billing: row.billing_json ? JSON.parse(row.billing_json) : {},
    last_login_at: row.last_login_at || null,
    account_status: row.account_status || 'active',
    must_reset_password: Boolean(row.must_reset_password),
    is_suspended: false
  };
}

export async function requireD1User(request, env) {
  const user = await getD1User(request, env);
  if (!user) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  if (!user.email_verified) throw Object.assign(new Error('Verify your email address before using your account.'), { status: 403, code: 'EMAIL_NOT_VERIFIED' });
  if (user.must_reset_password) throw Object.assign(new Error('Set a new password before using your migrated account.'), { status: 403, code: 'PASSWORD_RESET_REQUIRED' });
  return user;
}

export async function requireD1Admin(request, env) {
  const user = await requireD1User(request, env);
  if (!['admin', 'super_admin'].includes(user.role)) {
    throw Object.assign(new Error('Administrator access required.'), { status: 403 });
  }
  return user;
}

export async function createD1Session(userId, env, request) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  const tokenHash = await sha256Hex(token);
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  await env.DB.prepare(
    'INSERT INTO sessions(token_hash, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)'
  ).bind(tokenHash, userId, expiresAt, (request.headers.get('user-agent') || '').slice(0, 300)).run();
  return { token, expiresAt };
}

export async function auditD1(env, actorUserId, action, entity, entityId, details = {}) {
  if (!env.DB) return;
  const detailsJson = JSON.stringify(details);
  await env.DB.prepare(
    'INSERT INTO audit_logs(id, actor_user_id, action, entity, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), actorUserId || null, action, entity, entityId || null, detailsJson).run();
  if (actorUserId) {
    await env.DB.prepare(
      `INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json)
       SELECT ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND role IN ('admin','super_admin'))`
    ).bind(crypto.randomUUID(), actorUserId, action, entity, entityId || null, detailsJson, actorUserId).run();
  }
}

export function d1Error(error, fallback = 'The request could not be completed.') {
  const status = Number(error?.status) || 500;
  const message = status >= 500 ? fallback : (error?.message || fallback);
  return json({ error: message }, status);
}
