export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'same-origin',
    cache: options.cache || 'no-store'
  });
  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) data = await response.json();
  else data = await response.text();
  if (!response.ok) {
    const message = typeof data === 'object' && data ? data.error || data.message : data;
    const error = new Error(message || 'Request failed (' + response.status + ').');
    error.status = response.status;
    error.code = typeof data === 'object' && data ? data.code || null : null;
    throw error;
  }
  return data;
}

export async function getCatalog() {
  try { return await api('/api/catalog'); }
  catch (error) { return { beats: [], youtube: [], status: 'unavailable', message: error.message }; }
}

export async function authenticatedApi(path, session, options = {}) {
  if (!session?.user) throw new Error('Please sign in to continue.');
  return api(path, options);
}
