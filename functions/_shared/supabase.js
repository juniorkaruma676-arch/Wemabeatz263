import { requiredEnv } from './http.js';
import { getD1User, requireD1User, requireD1Admin } from './d1-auth.js';

function serviceKey(env) {
  return env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
}

export function sbHeaders(env, token = serviceKey(env)) {
  if (!token) throw Object.assign(new Error('The server-side Supabase data key is not configured.'), { status: 503 });
  const headers = {
    apikey: token,
    'content-type': 'application/json'
  };
  if (/^eyJ/.test(token)) headers.authorization = 'Bearer ' + token;
  return headers;
}

export function userRequestHeaders(env, user, extraHeaders = {}) {
  requiredEnv(env, ['SUPABASE_URL']);
  if (!user?.id) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  const token = serviceKey(env);
  if (!token) {
    throw Object.assign(new Error('This legacy Supabase data operation has not been migrated to the D1 API. Configure the server-side data key or use the D1 endpoint.'), { status: 503 });
  }
  return { ...sbHeaders(env, token), ...extraHeaders };
}

export async function sbRestAsUser(env, path, user, options = {}) {
  if (!user?.id) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  const token = serviceKey(env);
  if (!token) {
    throw Object.assign(new Error('This legacy Supabase data operation has not been migrated to the D1 API.'), { status: 503 });
  }
  return sbRest(env, path, options, token);
}

export async function sbRest(env, path, options = {}, token = serviceKey(env)) {
  requiredEnv(env, ['SUPABASE_URL']);
  if (!token) {
    throw Object.assign(new Error('The server-side Supabase data key is not configured.'), { status: 503 });
  }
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
    throw Object.assign(new Error(detail), { status: response.status });
  }
  return data;
}

// These names are retained for the existing Pages route modules, but they now
// resolve the HttpOnly Cloudflare D1 session cookie. No Supabase Auth endpoint
// or user bearer token is used to establish identity.
export async function authUser(request, env) {
  return getD1User(request, env);
}

export async function requireUser(request, env) {
  return requireD1User(request, env);
}

export async function requireAdmin(request, env) {
  return requireD1Admin(request, env);
}
