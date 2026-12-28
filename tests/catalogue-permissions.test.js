import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL(
  '../supabase/migrations/20261228170000_wemabeatz263_restore_public_beat_catalogue_select.sql',
  import.meta.url
);

test('public beat catalogue grant is restored without disabling row-level security', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(
    sql,
    /grant\s+select\s+on\s+table\s+public\.beats\s+to\s+anon\s*,\s*authenticated\s*;/i
  );
  assert.match(sql, /beats_public_read/i);
  assert.doesNotMatch(sql, /disable\s+row\s+level\s+security/i);
  assert.doesNotMatch(sql, /grant\s+all\s+on\s+table\s+public\.beats/i);
});
