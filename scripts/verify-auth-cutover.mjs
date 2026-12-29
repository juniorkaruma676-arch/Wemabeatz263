import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const roots = ['src', 'public', 'dist', 'functions'];

async function walk(directory) {
  const result = [];
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return result;
    throw error;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(path));
    else if (entry.isFile() && /\.(?:[cm]?js|html|json|css|txt|toml)$/i.test(entry.name)) result.push(path);
  }
  return result;
}

const files = [];
for (const directory of roots) files.push(...await walk(join(root, directory)));
const checks = [
  {
    name: 'SUPABASE_AUTH',
    pattern: /mmwhjmexjy\.supabase\.co|supabase\.auth|signInWithOAuth|signInWithPassword|auth\/v1\/(?:authorize|settings)/i
  },
  { name: 'PAYNOW', pattern: /paynow/i }
];
let failed = false;
for (const check of checks) {
  const matches = [];
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    if (check.pattern.test(source)) matches.push(path);
  }
  process.stdout.write(check.name + '_MATCHES=' + matches.length + '\n');
  for (const path of matches) process.stdout.write('  ' + path + '\n');
  if (matches.length) failed = true;
}
process.stdout.write('SCANNED_FILES=' + files.length + '\n');
if (failed) process.exitCode = 1;
