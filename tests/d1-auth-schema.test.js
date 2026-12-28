import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../migrations/0001_wemabeatz_auth.sql', import.meta.url);

test('D1 auth schema stores only token hashes and supports account recovery and OAuth state', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  for (const table of [
    'users',
    'sessions',
    'email_verification_tokens',
    'password_reset_tokens',
    'google_oauth_states',
    'site_settings',
    'auth_rate_limits',
    'audit_logs',
    'profile_change_requests'
  ]) {
    assert.match(sql, new RegExp('CREATE TABLE IF NOT EXISTS ' + table + '\\b', 'i'));
  }

  assert.match(sql, /role IN \\('user', 'admin', 'super_admin'\\)/i);
  assert.match(sql, /token_hash TEXT PRIMARY KEY[\\s\\S]{0,100}length\\(token_hash\\) = 64/i);
  assert.match(sql, /PBKDF2-SHA256/i);
  assert.match(sql, /ON DELETE CASCADE/i);
  assert.doesNotMatch(sql, /INSERT INTO users/i);
});
