import { requiredEnv } from './http.js';

export function serviceKey(env) {
  return env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
}

export function sbHeaders(env, token = serviceKey(env)) {
  if (!token) throw new Error('Supabase server key is not configured.');
  const headers = {
    apikey: token,
    'content-type': 'application/json'
  };
  // Modern sb_secret_ keys are API keys rather than JWTs. Only legacy
  // service_role JWTs should be sent as bearer tokens.
  if (/^eyJ/.test(token)) headers.authorization = 'Bearer ' + token;
  return headers;
}

export function userRequestHeaders(env, user, extraHeaders = {}) {
  requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  if (!user || !user.access_token) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  return { apikey: env.SUPABASE_ANON_KEY, authorization: 'Bearer ' + user.access_token, 'content-type': 'application/json', ...extraHeaders };
}

export async function sbRestAsUser(env, path, user, options = {}) {
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + path, {
    ...options, headers: { ...userRequestHeaders(env, user), ...(options.headers || {}) }
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const detail = typeof data === 'object' && data ? data.message || data.hint || data.error_description || 'Database request failed.' : 'Database request failed (' + response.status + ').';
    throw Object.assign(new Error(detail), { status: response.status });
  }
  return data;
}
export async function sbRest(env, path, options = {}, token = serviceKey(env)) {
  requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  if (!token) throw new Error('Supabase server key is not configured.');
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, {
    ...options,
    headers: { ...sbHeaders(env, token), ...(options.headers || {}) }
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const detail = typeof data === 'object' && data
      ? data.message || data.hint || data.error_description || 'Database request failed.'
      : `Database request failed (${response.status}).`;
    throw new Error(detail);
  }
  return data;
}

export async function authUser(request, env) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` }
  });
  if (!response.ok) return null;
  return { ...(await response.json()), access_token: token };
}

export async function requireUser(request, env) {
  const user = await authUser(request, env);
  if (!user?.id) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  return user;
}

export async function requireAdmin(request, env) {
  const user = await requireUser(request, env);
  const rows = await sbRestAsUser(
    env,
    `profiles?id=eq.${encodeURIComponent(user.id)}&role=in.(admin,super_admin)&is_suspended=eq.false&select=role&limit=1`,
    user
  );
  if (!rows?.length) throw Object.assign(new Error('Administrator access required.'), { status: 403 });
  return user;
}
