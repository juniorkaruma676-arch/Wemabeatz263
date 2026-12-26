import { requiredEnv } from './http.js';

export function sbHeaders(env, token = env.SUPABASE_SERVICE_ROLE_KEY) {
  return { apikey: env.SUPABASE_ANON_KEY || token, authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}
export async function sbRest(env, path, options = {}, token = env.SUPABASE_SERVICE_ROLE_KEY) {
  requiredEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
  if (!token) throw new Error('Supabase server key is not configured.');
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, {
    ...options,
    headers: { ...sbHeaders(env, token), ...(options.headers || {}) }
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(typeof data === 'object' && data ? data.message || data.hint || data.error_description || 'Database request failed.' : `Database request failed (${response.status}).`);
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
  const rows = await sbRest(env, `user_roles?user_id=eq.${encodeURIComponent(user.id)}&role=eq.admin&select=role&limit=1`);
  if (!rows?.length) throw Object.assign(new Error('Administrator access required.'), { status: 403 });
  return user;
}
