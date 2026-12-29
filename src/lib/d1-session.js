export async function currentSession() {
  const response = await fetch('/api/auth/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json' }
  });
  if (!response.ok) {
    throw new Error('Your WEMABEATZ session could not be checked. Refresh the page and try again.');
  }
  const data = await response.json();
  return data?.authenticated && data.user
    ? { user: data.user, type: 'cloudflare-d1-cookie' }
    : null;
}
