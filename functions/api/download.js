import { errorJson } from '../_shared/http.js';

export async function onRequestGet() {
  return errorJson('This legacy download route has been retired. Request an authorised private download through POST /api/storage/sign-download.', 410, {
    'cache-control': 'no-store'
  });
}
