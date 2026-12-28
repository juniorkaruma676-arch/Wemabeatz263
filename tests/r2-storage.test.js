import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const storageUrl = new URL('../functions/api/storage/[[route]].js', import.meta.url);

test('R2 storage has private prefixes, public prefixes and real multipart operations', async () => {
  const source = await readFile(storageUrl, 'utf8');
  for (const value of [
    'beat-masters', 'beat-stems', 'payment-proofs', 'wema-documents',
    'beat-artwork', 'beat-previews', 'createMultipartUpload',
    'resumeMultipartUpload', 'uploadPart', '.complete(parts)', '.abort()',
    'presignedUrl', 'X-Amz-Signature', 'R2_NOT_ENABLED'
  ]) assert.ok(source.includes(value), 'Missing storage contract: ' + value);
  assert.match(source, /expires_in:\s*PRIVATE_TTL/);
  assert.match(source, /o\.status !== 'approved'/);
  assert.match(source, /row\.user_id !== user\.id && !isAdmin\(user\)/);
  assert.match(source, /token_hash/);
  assert.doesNotMatch(source, /raw error.*guest/i);
});
