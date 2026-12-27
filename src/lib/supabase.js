import { createClient } from '@supabase/supabase-js';
import { CONFIG } from '../config.js';

let client = null;
if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey) {
  try {
    client = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' },
      global: { headers: { 'X-Client-Info': 'wemabeatz-web/1.0.0' } }
    });
  } catch {
    client = null;
  }
}
export const supabase = client;
export const authReady = Boolean(client);

export async function currentSession() {
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function requireSupabase() {
  if (!client) throw new Error('Account services are not configured yet. Please contact WEMABEATZ support.');
  return client;
}
