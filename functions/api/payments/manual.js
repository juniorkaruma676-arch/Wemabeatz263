import { errorJson } from '../../_shared/http.js';

export async function onRequestPost() {
  return errorJson('This legacy payment route has been retired. Submit payment proof through POST /api/commerce/orders/{order_id}/payment after secure R2 upload.', 410, {
    'cache-control': 'no-store'
  });
}
