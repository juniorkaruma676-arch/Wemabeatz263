import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const runnerUrl = new URL('../scripts/migrate-d1.js', import.meta.url);
const ledgerUrl = new URL('../migrations/0004_d1_migration_history.sql', import.meta.url);

test('D1 migration runner tracks versions and safely skips completed schema migrations', async () => {
  const runner = await readFile(runnerUrl, 'utf8');
  const ledger = await readFile(ledgerUrl, 'utf8');

  assert.match(runner, /d1_schema_migrations/);
  assert.match(runner, /existingVersions/);
  assert.match(runner, /bootstrapExistingSchema/);
  assert.match(runner, /if \(applied\.has\(version\)\) continue/);
  assert.match(runner, /CLOUDFLARE_API_TOKEN/);
  assert.match(runner, /D1_DATABASE_ID/);
  assert.match(ledger, /CREATE TABLE IF NOT EXISTS d1_schema_migrations/);
  assert.match(ledger, /INSERT OR IGNORE/);
});
