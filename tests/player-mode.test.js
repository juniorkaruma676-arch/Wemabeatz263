import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('YouTube-only Song presentation keeps the YouTube source and timer alive', async () => {
  const player = await readFile(new URL('../src/lib/unified-player.js', import.meta.url), 'utf8');
  assert.match(player, /viewMode: 'song'/);
  assert.match(player, /function setModeUI\(viewMode, playbackMode = viewMode\)/);
  assert.match(player, /setModeUI\('song', 'video'\)/);
  assert.match(player, /slot\.classList\.toggle\('wema-youtube-audio-only', artworkOnly\)/);
  assert.match(player, /PLAYER_STATE\.youtube\.getCurrentTime/);
  assert.match(player, /PLAYER_STATE\.youtube\.getDuration/);
  assert.doesNotMatch(player, /catch\s*\{\s*\}/);
});

test('player transport tracks the media source independently of the selected presentation', async () => {
  const player = await readFile(new URL('../src/lib/player.js', import.meta.url), 'utf8');
  assert.match(player, /const source = event\.detail\?\.source/);
  assert.match(player, /source === 'youtube'/);
  assert.match(player, /source === 'audio'/);
});
