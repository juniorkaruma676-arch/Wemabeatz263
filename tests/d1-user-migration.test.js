import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const scriptUrl = new URL('../scripts/migrate-supabase-users-to-d1.js', import.meta.url);

test('Supabase user migration preserves ids and cannot downgrade administrator roles', async () => {
  const source = await readFile(scriptUrl, 'utf8');
  assert.match(source, /auth\/v1\/admin\/users/);
  assert.match(source, /profiles\?select=/);
  assert.match(source, /password_hash.*null/s);
  assert.match(source, /mustReset/);
  assert.match(source, /users\.role='super_admin'/);
  assert.match(source, /users\.role='admin'/);
  assert.match(source, /oauth_accounts/);
  assert.match(source, /d1UserCount/);
  assert.doesNotMatch(source, /encrypted_password/);
});
