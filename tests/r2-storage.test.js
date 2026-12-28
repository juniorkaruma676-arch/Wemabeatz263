import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const storageUrl = new URL('../functions/api/storage/[[route]].js', import.meta.url);

test('R2 storage has private prefixes, public prefixes and real presigned multipart operations', async () => {
  const source = await readFile(storageUrl, 'utf8');
  for (const value of [
    'beat-masters', 'beat-stems', 'payment-proofs', 'wema-documents',
    'beat-artwork', 'beat-previews', 'createMultipartUpload',
    'resumeMultipartUpload', 'presignedUrl(env, \'PUT\'', 'partNumber', 'signPaymentProof',
    '.complete(parts)', '.abort()', 'X-Amz-Signature', 'R2_NOT_ENABLED'
  ]) assert.ok(source.includes(value), 'Missing storage contract: ' + value);
  assert.match(source, /expires_in:\s*PRIVATE_TTL/);
  assert.match(source, /row\.status !== 'approved'/);
  assert.match(source, /\/api\/storage\/admin\/sign-proof/);
  assert.match(source, /row\.user_id !== user\.id && !isAdmin\(user\)/);
  assert.match(source, /requireD1User\(request, env\)/);
  assert.match(source, /sha256Hex/);
  assert.match(source, /beat-stems.*fileName/s);
  assert.doesNotMatch(source, /raw error.*guest/i);
});
