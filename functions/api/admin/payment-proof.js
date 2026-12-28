import { errorJson } from '../../_shared/http.js';

export async function onRequestGet() {
  return errorJson('This legacy payment-proof route has been retired. Use POST /api/storage/admin/sign-proof with a D1 administrator session.', 410, {
    'cache-control': 'no-store'
  });
}
