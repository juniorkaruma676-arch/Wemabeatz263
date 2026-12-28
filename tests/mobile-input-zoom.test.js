import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const cssUrl = new URL('../src/styles.css', import.meta.url);

test('mobile input controls prevent auto-zoom and retain 44px tap targets', async () => {
  const css = await readFile(cssUrl, 'utf8');
  assert.match(css, /body input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="range"\]\)[\s\S]*?font-size:\s*max\(16px,\s*1rem\)/);
  assert.match(css, /body select,[\s\S]*?font-size:\s*max\(16px,\s*1rem\)/);
  assert.match(css, /body textarea\s*\{[\s\S]*?font-size:\s*max\(16px,\s*1rem\)/);
  assert.match(css, /\.icon-btn,[\s\S]*?min-height:\s*44px/);
  assert.match(css, /\.icon-btn\s*\{[\s\S]*?min-width:\s*44px/);
  assert.match(css, /\.nav-actions \.icon-btn\s*\{[\s\S]*?width:\s*44px/);
});
