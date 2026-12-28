import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
const databaseId = process.env.D1_DATABASE_ID;

if (!accountId || !apiToken || !databaseId) {
  throw new Error('Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN and D1_DATABASE_ID before running this migration.');
}

const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database/' + databaseId + '/query';

async function query(sql) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + apiToken,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ sql })
  });
  const payload = await response.json();
  if (!response.ok || payload.success !== true || (payload.errors || []).length) {
    const detail = (payload.errors || []).map(item => item.message).join('; ');
    throw new Error('D1 query failed with HTTP ' + response.status + (detail ? ': ' + detail : '.'));
  }
  return payload.result || [];
}

function rows(result) {
  return result?.[0]?.results || [];
}

async function existingVersions() {
  const result = await query('SELECT version FROM d1_schema_migrations ORDER BY version');
  return new Set(rows(result).map(item => String(item.version)));
}

async function bootstrapExistingSchema() {
  const result = await query("SELECT name FROM sqlite_master WHERE type='table'");
  const existing = new Set(rows(result).map(item => String(item.name)));
  const baseline = [
    'users','sessions','auth_tokens','oauth_accounts','beats','beat_licenses',
    'orders','order_items','receipts','license_agreements','inbox_messages',
    'notifications','media_uploads','media_upload_parts','beat_media',
    'order_item_media','document_sequences','bulk_packs'
  ];
  if (baseline.every(name => existing.has(name))) {
    await query(
      "INSERT OR IGNORE INTO d1_schema_migrations(version,migration_name) VALUES " +
      "('0001','wemabeatz_auth'),('0002','d1_auth_orders_storage'),('0003','d1_media_and_commerce')"
    );
  }
}

async function verify() {
  const result = await query(
    "SELECT " +
    "(SELECT COUNT(*) FROM users) AS users," +
    "(SELECT COUNT(*) FROM beats WHERE status='published') AS published_beats," +
    "(SELECT COUNT(*) FROM beat_licenses WHERE is_active=1) AS active_licences," +
    "(SELECT COUNT(*) FROM orders) AS orders," +
    "(SELECT COUNT(*) FROM d1_schema_migrations) AS migrations"
  );
  const summary = rows(result)[0];
  const expected = ['users','published_beats','active_licences','orders','migrations'];
  if (!summary || expected.some(key => !Number.isFinite(Number(summary[key])))) {
    throw new Error('D1 schema verification returned an incomplete result.');
  }
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
}

async function main() {
  await query(
    "CREATE TABLE IF NOT EXISTS d1_schema_migrations (" +
    "version TEXT PRIMARY KEY NOT NULL," +
    "migration_name TEXT NOT NULL," +
    "applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))" +
    "); CREATE INDEX IF NOT EXISTS d1_schema_migrations_applied_idx ON d1_schema_migrations(applied_at);"
  );
  await bootstrapExistingSchema();
  const applied = await existingVersions();
  const directory = resolve(process.cwd(), 'migrations');
  const files = (await readdir(directory))
    .filter(name => /^\d{4}_.+\.sql$/.test(name))
    .sort((left, right) => left.localeCompare(right));

  for (const filename of files) {
    const version = filename.slice(0, 4);
    if (applied.has(version)) continue;
    const sql = await readFile(join(directory, filename), 'utf8');
    await query(sql);
    await query(
      'INSERT OR IGNORE INTO d1_schema_migrations(version,migration_name) VALUES (' +
      "'" + version + "','" + filename.slice(5, -4).replace(/'/g, "''") + "')"
    );
    applied.add(version);
    process.stdout.write('Applied ' + filename + '\n');
  }

  await verify();
}

main().catch(error => {
  process.stderr.write('D1 migration failed: ' + error.message + '\n');
  process.exitCode = 1;
});
