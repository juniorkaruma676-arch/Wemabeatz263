export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = typeof data === 'object' && data ? data.error || data.message : data;
    throw new Error(message || `Request failed (${response.status})`);
  }
  return data;
}

export async function getCatalog() {
  try { return await api('/api/catalog'); }
  catch (error) { return { beats: [], youtube: [], status: 'unavailable', message: error.message }; }
}

export async function authenticatedApi(path, session, options = {}) {
  if (!session?.access_token) throw new Error('Please sign in to continue.');
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${session.access_token}`);
  return api(path, { ...options, headers });
}
