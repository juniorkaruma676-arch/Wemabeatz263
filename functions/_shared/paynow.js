import { safeCompare } from './http.js';

export function paynowHash(fields, integrationKey) {
  const joined = Object.entries(fields).filter(([key]) => key.toLowerCase() !== 'hash').map(([, value]) => String(value ?? '')).join('') + integrationKey;
  return crypto.subtle.digest('SHA-512', new TextEncoder().encode(joined)).then((buffer) => [...new Uint8Array(buffer)].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase());
}
export async function verifyPaynow(fields, integrationKey) {
  const supplied = fields.hash ?? fields.Hash;
  if (!supplied) return false;
  const expected = await paynowHash(fields, integrationKey);
  return safeCompare(expected, String(supplied).toUpperCase());
}
export function parsePaynow(text) {
  // Paynow examples use mixed-case response keys (e.g. BrowserUrl/Hash),
  // while callbacks may use lower-case keys. Normalise names but retain the
  // original field order because the integration hash is order-sensitive.
  const params = new URLSearchParams(text);
  const fields = {};
  for (const [key, value] of params.entries()) fields[key.toLowerCase()] = value;
  return fields;
}
export function isSafePollUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.paynow.co.zw' && url.pathname.toLowerCase().startsWith('/interface/checkpayment');
  } catch { return false; }
}

export function isSafeCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['www.paynow.co.zw','paynow.co.zw'].includes(url.hostname) && url.pathname.toLowerCase().startsWith('/');
  } catch { return false; }
}
