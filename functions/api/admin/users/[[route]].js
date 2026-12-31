import { json, errorJson, readJson } from '../../../_shared/http.js';
import { passwordResetEmail, sendEmail } from '../../../lib/email.js';
import { requireD1Admin, sha256Hex } from '../../../_shared/d1-auth.js';

const ID_PATTERN = /^[0-9a-f-]{36}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BILLING_FIELDS = [
  'billing_name', 'company', 'address_line1', 'address_line2',
  'city', 'province', 'postal_code', 'country', 'tax_id'
];

function safeText(value, max, field, required = false) {
  const text = String(value ?? '').trim();
  if (required && text.length < 2) throw Object.assign(new Error(field + ' is required.'), { status: 400 });
  if (text.length > max) throw Object.assign(new Error(field + ' is too long.'), { status: 400 });
  return text;
}

function normalizeBilling(value, fallbackCountry) {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw Object.assign(new Error('Billing details must be an object.'), { status: 400 });
  }
  const billing = {};
  for (const field of BILLING_FIELDS) {
    const max = field === 'address_line1' || field === 'address_line2' ? 180 : field === 'tax_id' ? 80 : 120;
    const text = safeText(value[field], max, 'Billing ' + field.replaceAll('_', ' '));
    if (text) billing[field] = text;
  }
  if (!billing.country) billing.country = fallbackCountry || 'Zimbabwe';
  return billing;
}

async function listUsers(request, env) {
  const url = new URL(request.url);
  const search = String(url.searchParams.get('q') || '').trim().slice(0, 120);
  const role = String(url.searchParams.get('role') || '').trim();
  const status = String(url.searchParams.get('status') || '').trim();
  const verified = String(url.searchParams.get('verified') || '').trim();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
  const clauses = [];
  const bindings = [];
  if (search) {
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    clauses.push("(u.full_name LIKE ? ESCAPE '\\' OR COALESCE(u.display_name,'') LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR COALESCE(u.phone,'') LIKE ? ESCAPE '\\')");
    bindings.push(pattern, pattern, pattern, pattern);
  }
  if (role && ['user','admin','super_admin'].includes(role)) {
    clauses.push('u.role = ?');
    bindings.push(role);
  }
  if (status && ['active','suspended'].includes(status)) {
    clauses.push('u.account_status = ?');
    bindings.push(status);
  }
  if (verified === 'true' || verified === 'false') {
    clauses.push('u.email_verified = ?');
    bindings.push(verified === 'true' ? 1 : 0);
  }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const result = await env.DB.prepare(
    `SELECT u.id,u.member_code,u.full_name,COALESCE(NULLIF(cp.legal_name,''),u.full_name) AS legal_name,
            COALESCE(NULLIF(cp.display_name,''),NULLIF(u.display_name,''),u.full_name) AS display_name,
            u.email,u.phone,u.country,u.role,u.account_status,u.is_suspended,u.email_verified,
            u.created_at,u.last_login_at,
            COALESCE(cp.billing_json,u.billing_json,'{}') AS billing_json,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) AS total_orders,
            (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id=u.id) AS last_active_at
       FROM users u
       LEFT JOIN customer_profiles cp ON cp.user_id=u.id
       ${where}
      ORDER BY u.created_at DESC
      LIMIT ?`
  ).bind(...bindings, limit).all();
  return json({
    users: (result.results || []).map(row => ({
      ...row,
      email_verified: Boolean(row.email_verified),
      is_suspended: Boolean(row.is_suspended),
      billing: JSON.parse(row.billing_json || '{}'),
      total_orders: Number(row.total_orders || 0)
    })),
    count: (result.results || []).length,
    filters: { q: search, role, status, verified }
  }, 200, { 'cache-control': 'no-store' });
}

async function updateUser(request, env, admin, userId) {
  if (!ID_PATTERN.test(userId)) return errorJson('User identifier is invalid.', 400);
  const existing = await env.DB.prepare(
    `SELECT u.id,u.full_name,u.display_name,u.email,u.phone,u.country,u.role,u.is_suspended,
            u.account_status,u.email_verified,u.billing_json,cp.legal_name,cp.display_name AS profile_display_name,
            cp.billing_json AS profile_billing_json
       FROM users u LEFT JOIN customer_profiles cp ON cp.user_id=u.id WHERE u.id=? LIMIT 1`
  ).bind(userId).first();
  if (!existing) return errorJson('User not found.', 404);

  const body = await readJson(request, 12000);
  const legalName = body.full_name === undefined && body.legal_name === undefined
    ? (existing.legal_name || existing.full_name)
    : safeText(body.legal_name ?? body.full_name, 120, 'Full legal name', true);
  const displayName = body.display_name === undefined
    ? (existing.profile_display_name || existing.display_name || existing.full_name)
    : safeText(body.display_name, 100, 'Display name') || legalName;
  const phone = body.phone === undefined ? existing.phone : (safeText(body.phone, 32, 'Phone number') || null);
  const country = body.country === undefined ? (existing.country || 'Zimbabwe') : (safeText(body.country, 80, 'Country') || 'Zimbabwe');
  const billingSource = body.billing === undefined
    ? (existing.profile_billing_json || existing.billing_json || '{}')
    : body.billing;
  const billingInput = typeof billingSource === 'string' ? JSON.parse(billingSource) : billingSource;
  const billing = normalizeBilling(billingInput, country);

  let role = existing.role;
  if (body.role !== undefined) {
    const requestedRole = String(body.role);
    if (!['user','admin'].includes(requestedRole)) return errorJson('Role must be user or admin. Super-admin access cannot be assigned through this action.', 400);
    if (userId === admin.id && requestedRole !== existing.role) return errorJson('You cannot change your own administrator role.', 409);
    if (admin.role !== 'super_admin') return errorJson('Only a super administrator can change account roles.', 403);
    if (existing.role === 'super_admin') return errorJson('The configured super-administrator account is protected from role changes here.', 409);
    role = requestedRole;
  }

  let accountStatus = existing.account_status || (existing.is_suspended ? 'suspended' : 'active');
  if (body.account_status !== undefined) {
    const requested = String(body.account_status);
    if (!['active','suspended'].includes(requested)) return errorJson('Account status must be active or suspended.', 400);
    if (userId === admin.id && requested === 'suspended') return errorJson('You cannot suspend your own active administrator session.', 409);
    if (existing.role === 'super_admin' && admin.role !== 'super_admin') return errorJson('Only a super administrator can manage another super-administrator account.', 403);\n    if (existing.role === 'admin' && admin.role !== 'super_admin') return errorJson('Only a super administrator can suspend or reactivate an administrator account.', 403);
    if (existing.role === 'super_admin' && requested === 'suspended') {
      const active = await env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role='super_admin' AND account_status='active' AND is_suspended=0").first();
      if (Number(active?.count || 0) <= 1) return errorJson('The last active super administrator cannot be suspended.', 409);
    }
    accountStatus = requested;
  }

  const now = new Date().toISOString();
  const changes = {
    full_name: { from: existing.legal_name || existing.full_name, to: legalName },
    display_name: { from: existing.profile_display_name || existing.display_name || existing.full_name, to: displayName },
    phone: { from: existing.phone, to: phone },
    country: { from: existing.country, to: country },
    billing: { from: JSON.parse(existing.profile_billing_json || existing.billing_json || '{}'), to: billing },
    role: { from: existing.role, to: role },
    account_status: { from: existing.account_status || (existing.is_suspended ? 'suspended' : 'active'), to: accountStatus }
  };
  const statements = [
    env.DB.prepare(
      `UPDATE users SET full_name=?,display_name=?,phone=?,country=?,billing_json=?,
              role=?,account_status=?,is_suspended=?,updated_at=? WHERE id=?`
    ).bind(legalName, displayName, phone, country, JSON.stringify(billing), role, accountStatus,
      accountStatus === 'suspended' ? 1 : 0, now, userId),
    env.DB.prepare(
      `INSERT INTO customer_profiles(user_id,legal_name,display_name,phone,country,billing_json,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET legal_name=excluded.legal_name,display_name=excluded.display_name,
         phone=excluded.phone,country=excluded.country,billing_json=excluded.billing_json,updated_at=excluded.updated_at`
    ).bind(userId, legalName, displayName, phone, country, JSON.stringify(billing), now, now),
    env.DB.prepare(
      'INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), admin.id, 'admin.user_updated', 'user', userId, JSON.stringify(changes)),
    env.DB.prepare(
      'INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(), admin.id, 'user.updated', 'user', userId, JSON.stringify(changes))
  ];
  if (accountStatus === 'suspended' || role !== existing.role) {
    statements.push(env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(userId));
  }
  await env.DB.batch(statements);
  return json({ ok: true, user_id: userId, role, account_status: accountStatus, updated_at: now });
}

async function sendPasswordReset(request, env, admin, userId) {
  if (!ID_PATTERN.test(userId)) return errorJson('User identifier is invalid.', 400);
  const user = await env.DB.prepare(
    'SELECT id,email,full_name,is_suspended,account_status FROM users WHERE id=? LIMIT 1'
  ).bind(userId).first();
  if (!user) return errorJson('User not found.', 404);
  if (user.is_suspended || user.account_status === 'suspended') return errorJson('A password reset cannot be triggered for a suspended account.', 409);
  if (!String(env.RESEND_API_KEY || '').trim() || !String(env.EMAIL_FROM || '').trim()) {
    return errorJson('Password reset email is not configured: production requires RESEND_API_KEY and a verified EMAIL_FROM sender.', 503);
  }
  const now = new Date().toISOString();
  const rateBucket = await sha256Hex('admin_password_reset:' + user.id);
  const nowSeconds = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO auth_rate_limits(bucket_key,window_started_at,attempts) VALUES(?,?,1)
     ON CONFLICT(bucket_key) DO UPDATE SET
       attempts=CASE WHEN ? - auth_rate_limits.window_started_at >= 3600 THEN 1 ELSE auth_rate_limits.attempts+1 END,
       window_started_at=CASE WHEN ? - auth_rate_limits.window_started_at >= 3600 THEN ? ELSE auth_rate_limits.window_started_at END,
       updated_at=?`
  ).bind(rateBucket, nowSeconds, nowSeconds, nowSeconds, nowSeconds, now).run();
  const limit = await env.DB.prepare('SELECT attempts FROM auth_rate_limits WHERE bucket_key=?').bind(rateBucket).first();
  if (Number(limit?.attempts || 0) > 3) return errorJson('Password reset limit reached for this user. Try again later.', 429);

  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  const tokenHash = await sha256Hex(token);
  const expiresAt = nowSeconds + 3600;
  await env.DB.batch([
    env.DB.prepare("UPDATE auth_tokens SET consumed_at=? WHERE user_id=? AND purpose='reset_password' AND consumed_at IS NULL").bind(now,user.id),
    env.DB.prepare("INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'reset_password',?)").bind(tokenHash,user.id,expiresAt)
  ]);
  try {
    const mail = passwordResetEmail(env, { id:user.id, full_name:user.full_name, email:user.email }, token);
    const delivery = await sendEmail(env, { to:user.email, ...mail });
    if (!delivery.sent) throw new Error('Email provider did not confirm delivery.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(),admin.id,'admin.password_reset_sent','user',user.id,JSON.stringify({email:user.email})),
      env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(),admin.id,'user.password_reset_sent','user',user.id,JSON.stringify({delivery_id:delivery.id||null}))
    ]);
    return json({ok:true,sent:true});
  } catch (error) {
    await env.DB.prepare("UPDATE auth_tokens SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL").bind(new Date().toISOString(),tokenHash).run();
    console.error('[WEMABEATZ] Administrator password reset could not be delivered:', { status:error?.status||502 });
    return errorJson('The password reset message could not be delivered. The one-time token has been invalidated.', 502);
  }
}

export async function onRequest({ request, env }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  try {
    const admin = await requireD1Admin(request, env);
    if (request.method === 'GET' && path === '/api/admin/users') return await listUsers(request, env);
    const reset = path.match(/^\/api\/admin\/users\/([0-9a-f-]{36})\/password-reset$/i);
    if (reset && request.method === 'POST') return await sendPasswordReset(request, env, admin, reset[1]);
    const userMatch = path.match(/^\/api\/admin\/users\/([0-9a-f-]{36})$/i);
    if (userMatch && request.method === 'PUT') return await updateUser(request, env, admin, userMatch[1]);
    return errorJson('Administrator user endpoint not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    console.error('[WEMABEATZ] Administrator user request failed:', { path, status, code:error?.code||null });
    return errorJson(status >= 500 ? 'Administrator user management is temporarily unavailable.' : error.message, status);
  }
}
