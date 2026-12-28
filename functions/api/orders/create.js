import { errorJson } from '../../_shared/http.js';

export async function onRequestPost() {
  return errorJson('This legacy checkout route has been retired. Create orders through POST /api/commerce/orders.', 410, {
    'cache-control': 'no-store'
  });
}
