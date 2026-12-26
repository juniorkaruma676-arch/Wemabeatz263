export const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra }
});
export const errorJson = (message, status = 400) => json({ error: message }, status);
export async function readJson(request, maxBytes = 64_000) {
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('Request is too large.');
  try { return JSON.parse(text || '{}'); } catch { throw new Error('Invalid JSON request.'); }
}
export function requiredEnv(env, names) {
  const missing = names.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Server configuration is incomplete: ${missing.join(', ')}`);
}
export function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
