import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function walk(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await walk(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

test('active frontend and Pages Function code has no retired Supabase Auth or PayNow calls', async () => {
  const sources = [];
  for (const directory of ['src', 'public', 'functions']) {
    sources.push(...await walk(join(root, directory)));
  }
  const content = (await Promise.all(sources.map(path => readFile(path, 'utf8')))).join('\n');
  assert.doesNotMatch(content, /mmwhjmexjy\.supabase\.co|supabase\.auth|signInWithOAuth|signInWithPassword|auth\/v1\/(?:authorize|settings)/i);
  assert.doesNotMatch(content, /paynow/i);
});

test('D1 play counter is public, origin-checked and deduplicates repeat plays', async () => {
  const endpoint = await readFile(join(root, 'functions/api/engagement/plays.js'), 'utf8');
  const migration = await readFile(join(root, 'migrations/0007_d1_beat_play_visitor_dedup.sql'), 'utf8');
  assert.match(endpoint, /export async function onRequestPost/);
  assert.match(endpoint, /new URL\(origin\)\.origin !== new URL\(request\.url\)\.origin/);
  assert.match(endpoint, /ON CONFLICT\(beat_id, visitor_id\) DO UPDATE/);
  assert.match(endpoint, /julianday\(excluded\.last_played_at\)/);
  assert.match(endpoint, /UPDATE beats SET play_count = play_count \+ 1/);
  assert.match(migration, /PRIMARY KEY \(beat_id, visitor_id\)/);
});
