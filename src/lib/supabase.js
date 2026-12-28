import { createClient } from '@supabase/supabase-js';
import { CONFIG } from '../config.js';

// Supabase remains a public catalogue/data client only. Authentication and
// browser sessions are owned exclusively by the Cloudflare Pages D1 API.
let client = null;
if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey) {
  try {
    client = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        flowType: 'pkce'
      },
      global: { headers: { 'X-Client-Info': 'wemabeatz-web/1.1.0-d1-auth' } }
    });
  } catch (error) {
    console.error('[WEMABEATZ] Public catalogue data client could not initialize:', error?.message || error);
    client = null;
  }
}

export const supabase = client;

export async function currentSession() {
  const response = await fetch('/api/auth/me', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json' }
  });
  if (!response.ok) {
    if (response.status === 401) return null;
    throw new Error('Your WEMABEATZ session could not be checked. Refresh the page and try again.');
  }
  const data = await response.json();
  return data?.authenticated && data.user
    ? { user: data.user, type: 'cloudflare-d1-cookie' }
    : null;
}

export function requireSupabase() {
  if (!client) throw new Error('The public catalogue service is temporarily unavailable.');
  return client;
}
