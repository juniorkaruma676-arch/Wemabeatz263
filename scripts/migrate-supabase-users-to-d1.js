import { randomUUID } from 'node:crypto';

const required = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'D1_DATABASE_ID'
];

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error('Missing required environment variable: ' + name);
  return value;
}

function quote(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function normalizeRole(value, email, adminEmail) {
  if (String(email || '').toLowerCase() === adminEmail) return 'super_admin';
  return value === 'super_admin' ? 'super_admin' : value === 'admin' ? 'admin' : 'user';
}

async function supabaseJson(path, headers) {
  const response = await fetch(path, { headers });
  const data = await response.json();
  if (!response.ok) {
    throw new Error('Supabase account migration read failed: HTTP ' + response.status);
  }
  return data;
}

async function readSupabaseUsers(baseUrl, serviceKey) {
  const headers = {
    apikey: serviceKey,
    authorization: 'Bearer ' + serviceKey,
    'content-type': 'application/json'
  };
  const users = [];
  for (let page = 1; page <= 100; page += 1) {
    const payload = await supabaseJson(
      baseUrl + '/auth/v1/admin/users?page=' + page + '&per_page=1000',
      headers
    );
    const pageUsers = Array.isArray(payload.users) ? payload.users : [];
    users.push(...pageUsers);
    if (pageUsers.length < 1000) break;
  }
  if (users.length >= 100000) throw new Error('User migration exceeded the configured safe record limit.');
  const profiles = await supabaseJson(
    baseUrl + '/rest/v1/profiles?select=id,email,full_name,username,phone,country,avatar_url,artist_name,role,member_code,is_verified,is_suspended,created_at&limit=10000',
    headers
  );
  if (!Array.isArray(profiles)) throw new Error('The Supabase profile query returned an unexpected response.');
  return { users, profiles };
}

function buildStatements(users, profiles, adminEmail) {
  const profileMap = new Map(profiles.map(profile => [profile.id, profile]));
  const statements = [];
  const importedIds = new Set();

  for (const user of users) {
    if (!user.id || !user.email) continue;
    const profile = profileMap.get(user.id) || {};
    const email = String(user.email).trim().toLowerCase();
    const metadata = user.user_metadata || {};
    const appMetadata = user.app_metadata || {};
    const identities = Array.isArray(user.identities) ? user.identities : [];
    const google = identities.find(identity => identity.provider === 'google');
    const hasEmailPassword = identities.some(identity => identity.provider === 'email') ||
      (Array.isArray(appMetadata.providers) && appMetadata.providers.includes('email'));
    const mustReset = hasEmailPassword ? 1 : 0;
    const role = normalizeRole(profile.role, email, adminEmail);
    const fullName = String(profile.full_name || metadata.full_name || metadata.name || email.split('@')[0]).trim().slice(0, 120);
    const memberCode = String(profile.member_code || ('WMZ-' + new Date(user.created_at || Date.now()).getUTCFullYear() + '-' + user.id.replaceAll('-', '').slice(0, 4).toUpperCase()));
    const createdAt = profile.created_at || user.created_at || new Date().toISOString();
    const verified = profile.is_verified === true || Boolean(user.email_confirmed_at) || metadata.email_verified === true;
    const values = [
      user.id, memberCode, fullName, email, null, null, role, verified ? 1 : 0,
      profile.country || metadata.country || 'Zimbabwe',
      profile.phone || metadata.phone || null,
      profile.username || null,
      profile.avatar_url || metadata.avatar_url || metadata.picture || null,
      profile.artist_name || null,
      profile.is_suspended ? 1 : 0,
      mustReset,
      createdAt,
      new Date().toISOString()
    ];
    statements.push(
      'INSERT INTO users(id,member_code,full_name,email,password_hash,password_salt,role,email_verified,country,phone,username,avatar_url,artist_name,is_suspended,must_reset_password,created_at,updated_at) VALUES (' +
      values.map(quote).join(',') +
      ') ON CONFLICT(id) DO UPDATE SET ' +
      'member_code=excluded.member_code, full_name=excluded.full_name, email=excluded.email, ' +
      'email_verified=MAX(users.email_verified,excluded.email_verified), country=COALESCE(excluded.country,users.country), ' +
      'phone=COALESCE(excluded.phone,users.phone), username=COALESCE(excluded.username,users.username), ' +
      'avatar_url=COALESCE(excluded.avatar_url,users.avatar_url), artist_name=COALESCE(excluded.artist_name,users.artist_name), ' +
      'is_suspended=excluded.is_suspended, ' +
      "role=CASE WHEN users.role='super_admin' THEN 'super_admin' WHEN excluded.role='super_admin' THEN 'super_admin' WHEN users.role='admin' THEN 'admin' WHEN excluded.role='admin' THEN 'admin' ELSE 'user' END, " +
      'must_reset_password=CASE WHEN users.password_hash IS NOT NULL THEN users.must_reset_password ELSE excluded.must_reset_password END, ' +
      'updated_at=excluded.updated_at;'
    );
    importedIds.add(user.id);

    if (google) {
      const providerId = google.id || google.identity_data?.sub || google.identity_data?.id;
      if (providerId) {
        statements.push(
          'INSERT OR IGNORE INTO oauth_accounts(id,user_id,provider,provider_user_id,provider_email) VALUES (' +
          [randomUUID(), user.id, 'google', String(providerId), email].map(quote).join(',') + ');'
        );
      }
    }
  }
  return { statements, importedIds };
}

async function writeD1(sql) {
  const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' +
    env('CLOUDFLARE_ACCOUNT_ID') + '/d1/database/' + env('D1_DATABASE_ID') + '/query';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env('CLOUDFLARE_API_TOKEN'),
      'content-type': 'application/json'
    },
    body: JSON.stringify({ sql })
  });
  const result = await response.json();
  if (!response.ok || result.success !== true || (result.errors || []).length) {
    throw new Error('Cloudflare D1 migration write failed with HTTP ' + response.status + '.');
  }
  return result;
}

async function d1UserCount() {
  const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' +
    env('CLOUDFLARE_ACCOUNT_ID') + '/d1/database/' + env('D1_DATABASE_ID') + '/query';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env('CLOUDFLARE_API_TOKEN'),
      'content-type': 'application/json'
    },
    body: JSON.stringify({ sql: 'SELECT COUNT(*) AS users FROM users;' })
  });
  const result = await response.json();
  if (!response.ok || result.success !== true) throw new Error('Could not verify the D1 user migration.');
  return Number(result.result?.[0]?.results?.[0]?.users || 0);
}

async function main() {
  for (const name of required) env(name);
  const baseUrl = env('SUPABASE_URL').replace(/\/$/, '');
  const adminEmail = String(process.env.ADMIN_EMAIL || 'wemabeatz263@gmail.com').trim().toLowerCase();
  const { users, profiles } = await readSupabaseUsers(baseUrl, env('SUPABASE_SERVICE_ROLE_KEY'));
  const { statements, importedIds } = buildStatements(users, profiles, adminEmail);
  for (let offset = 0; offset < statements.length; offset += 40) {
    await writeD1(statements.slice(offset, offset + 40).join('\n'));
  }
  const d1Count = await d1UserCount();
  const expectedMinimum = importedIds.size;
  if (d1Count < expectedMinimum) {
    throw new Error('D1 user count verification failed: expected at least ' + expectedMinimum + ', found ' + d1Count + '.');
  }
  process.stdout.write(JSON.stringify({
    source_users: users.length,
    profiles_read: profiles.length,
    users_migrated: importedIds.size,
    d1_users_after: d1Count,
    password_users_require_reset: users.filter(user => {
      const providers = user.app_metadata?.providers || [];
      return providers.includes('email') || (user.identities || []).some(identity => identity.provider === 'email');
    }).length,
    note: 'Password hashes were not copied. Existing Supabase users can continue using the old auth path until D1 password reset and application cutover are verified.'
  }, null, 2) + '\n');
}

main().catch(error => {
  process.stderr.write('WEMABEATZ user migration failed: ' + error.message + '\n');
  process.exitCode = 1;
});
