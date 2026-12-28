import { json, errorJson, readJson } from '../../../_shared/http.js';
import { requireD1Admin } from '../../../_shared/d1-auth.js';

const idPattern = /^[0-9a-f-]{36}$/i;
const safeText = (value, max, label, required = false) => {
  const result = String(value ?? '').trim();
  if (required && !result) throw Object.assign(new Error(label + ' is required.'), { status: 400 });
  if (result.length > max) throw Object.assign(new Error(label + ' is too long.'), { status: 400 });
  return result;
};

async function inventory(env) {
  const [beats, licences, media] = await Promise.all([
    env.DB.prepare('SELECT id,slug,youtube_video_id,title,producer,featured_artist,genre,bpm,musical_key,description,cover_url,preview_url,status,is_featured,bulk_eligible,exclusive_sold,play_count,like_count,created_at,updated_at FROM beats ORDER BY created_at DESC LIMIT 300').all(),
    env.DB.prepare('SELECT id,beat_id,license_code,license_name,price_cents,terms_version,terms_text,is_active FROM beat_licenses ORDER BY license_code').all(),
    env.DB.prepare('SELECT beat_id,media_type FROM beat_media').all()
  ]);
  const byBeat = new Map();
  for (const item of licences.results || []) {
    if (!byBeat.has(item.beat_id)) byBeat.set(item.beat_id, []);
    byBeat.get(item.beat_id).push(item);
  }
  const mediaByBeat = new Map();
  for (const item of media.results || []) {
    if (!mediaByBeat.has(item.beat_id)) mediaByBeat.set(item.beat_id, new Set());
    mediaByBeat.get(item.beat_id).add(item.media_type);
  }
  return (beats.results || []).map(beat => {
    const uploaded = mediaByBeat.get(beat.id) || new Set();
    return {
    ...beat,
    has_mp3: uploaded.has('mp3'),
    has_wav: uploaded.has('wav'),
    has_stems: uploaded.has('stems'),
    is_featured: Boolean(beat.is_featured),
    beat_licenses: (byBeat.get(beat.id) || []).map(item => ({
      ...item,
      is_active: Boolean(item.is_active)
    }))
  };
  });
}

export async function onRequest({ request, env }) {
  try {
    const admin = await requireD1Admin(request, env);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const match = path.match(/^\/api\/admin\/beats\/([0-9a-f-]{36})(?:\/(visibility|feature))?$/i);
    if (request.method === 'GET' && path === '/api/admin/beats') {
      return json({ beats: await inventory(env) }, 200, { 'cache-control': 'no-store' });
    }
    if (request.method === 'POST' && path === '/api/admin/beats') {
      const body = await readJson(request, 12000);
      const title = safeText(body.title, 120, 'Beat title', true);
      if (title.length < 2) return errorJson('Beat title must contain at least two characters.', 400);
      const genre = safeText(body.genre || 'Traphall', 40, 'Genre', true);
      const featuredArtist = safeText(body.featured_artist, 120, 'Featured artist') || null;
      const bpm = body.bpm === null || body.bpm === '' || body.bpm === undefined ? null : Number(body.bpm);
      if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) return errorJson('BPM must be a whole number between 40 and 240.', 400);
      const musicalKey = safeText(body.musical_key, 20, 'Musical key') || null;
      const description = safeText(body.description, 1500, 'Description');
      const youtubeId = safeText(body.youtube_video_id, 11, 'YouTube video ID') || null;
      if (youtubeId && !/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) return errorJson('YouTube video ID must contain exactly 11 valid characters.', 400);
      if (youtubeId) {
        const duplicate = await env.DB.prepare('SELECT id,status FROM beats WHERE youtube_video_id=? LIMIT 1').bind(youtubeId).first();
        if (duplicate) return errorJson('This YouTube video is already linked to a WEMABEATZ beat.', 409);
      }
      const basicPrice = Number(body.basic_price_cents);
      const premiumPrice = Number(body.premium_price_cents);
      if (!Number.isSafeInteger(basicPrice) || basicPrice < 99 || basicPrice > 100000000) return errorJson('Basic licence price is invalid.', 400);
      if (!Number.isSafeInteger(premiumPrice) || premiumPrice < 99 || premiumPrice > 100000000) return errorJson('Premium licence price is invalid.', 400);
      const id = crypto.randomUUID();
      let slug = title.toLowerCase().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
      if (!slug) slug = 'wema-release';
      slug = slug + '-' + id.slice(0, 8);
      const templates = {};
      for (const code of ['basic', 'premium']) {
        const row = await env.DB.prepare(
          'SELECT terms_version,terms_text FROM beat_licenses WHERE license_code=? AND is_active=1 LIMIT 1'
        ).bind(code).first();
        if (!row) return errorJson('D1 is missing the active ' + code + ' licence template. Restore the licence seed data before publishing.', 503);
        templates[code] = row;
      }
      const now = new Date().toISOString();
      const statements = [
        env.DB.prepare(
          'INSERT INTO beats(id,slug,youtube_video_id,title,producer,featured_artist,genre,bpm,musical_key,description,status,is_featured,bulk_eligible,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,\'draft\',?,?,?,?)'
        ).bind(id, slug, youtubeId, title, 'Prod.Wemabeatz', featuredArtist, genre, bpm, musicalKey, description, body.featured === true ? 1 : 0, 0, now, now),
        env.DB.prepare(
          'INSERT INTO beat_licenses(id,beat_id,license_code,license_name,price_cents,terms_version,terms_text,is_active) VALUES(?,?,?,?,?,?,?,1)'
        ).bind(crypto.randomUUID(), id, 'basic', 'Basic Licence', basicPrice, templates.basic.terms_version, templates.basic.terms_text)
      ];
      if (body.include_premium === true) {
        statements.push(env.DB.prepare(
          'INSERT INTO beat_licenses(id,beat_id,license_code,license_name,price_cents,terms_version,terms_text,is_active) VALUES(?,?,?,?,?,?,?,1)'
        ).bind(crypto.randomUUID(), id, 'premium', 'Premium Licence', premiumPrice, templates.premium.terms_version, templates.premium.terms_text));
      }
      await env.DB.batch(statements);
      await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), admin.id, 'beat.draft_created', 'beat', id, JSON.stringify({ title, genre, youtube_video_id: youtubeId })).run();
      return json({ ok: true, beat_id: id, slug, status: 'draft' }, 201);
    }
    if (!match || !idPattern.test(match[1])) return errorJson('Administrator beat endpoint not found.', 404);
    const beatId = match[1];
    const action = match[2] || '';
    const beat = await env.DB.prepare('SELECT id,status FROM beats WHERE id=? LIMIT 1').bind(beatId).first();
    if (!beat) return errorJson('Beat not found.', 404);

    if (request.method === 'PUT' && !action) {
      const body = await readJson(request, 12000);
      const title = safeText(body.title, 120, 'Beat title', true);
      if (title.length < 2) return errorJson('Beat title must contain at least two characters.', 400);
      const genre = safeText(body.genre, 40, 'Genre', true);
      if (genre.length < 2) return errorJson('Genre must contain at least two characters.', 400);
      const bpm = body.bpm === null || body.bpm === '' || body.bpm === undefined ? null : Number(body.bpm);
      if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) return errorJson('BPM must be a whole number between 40 and 240.', 400);
      const featuredArtist = safeText(body.featured_artist, 120, 'Featured artist') || null;
      const key = safeText(body.musical_key, 20, 'Musical key') || null;
      const description = safeText(body.description, 1500, 'Description');
      const featured = body.is_featured === true ? 1 : 0;
      const now = new Date().toISOString();
      const statements = [
        env.DB.prepare('UPDATE beats SET title=?,featured_artist=?,genre=?,bpm=?,musical_key=?,description=?,is_featured=?,updated_at=? WHERE id=?')
          .bind(title, featuredArtist, genre, bpm, key, description, featured, now, beatId)
      ];
      const prices = Array.isArray(body.prices) ? body.prices : [];
      for (const price of prices) {
        const licenseId = String(price.license_id || '');
        const cents = Number(price.price_cents);
        if (!idPattern.test(licenseId) || !Number.isSafeInteger(cents) || cents < 99 || cents > 100000000) {
          return errorJson('One of the submitted licence prices is invalid.', 400);
        }
        statements.push(env.DB.prepare('UPDATE beat_licenses SET price_cents=? WHERE id=? AND beat_id=? AND is_active=1')
          .bind(cents, licenseId, beatId));
      }
      const results = await env.DB.batch(statements);
      if (Number(results[0]?.meta?.changes || 0) !== 1) return errorJson('Beat could not be updated.', 409);
      for (let i = 1; i < results.length; i += 1) {
        if (Number(results[i]?.meta?.changes || 0) !== 1) return errorJson('A selected active licence was not found for this beat.', 409);
      }
      await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), admin.id, 'beat.updated', 'beat', beatId, JSON.stringify({ prices_changed: prices.length, is_featured: Boolean(featured) })).run();
      return json({ ok: true, beat_id: beatId });
    }

    if (request.method === 'POST' && action === 'feature') {
      const body = await readJson(request, 4000);
      const featured = body.featured === true ? 1 : 0;
      await env.DB.prepare('UPDATE beats SET is_featured=?,updated_at=? WHERE id=?')
        .bind(featured, new Date().toISOString(), beatId).run();
      await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), admin.id, 'beat.featured_changed', 'beat', beatId, JSON.stringify({ featured: Boolean(featured) })).run();
      return json({ ok: true, is_featured: Boolean(featured) });
    }

    if (request.method === 'POST' && action === 'visibility') {
      const body = await readJson(request, 4000);
      const publish = body.published === true;
      if (publish) {
        const [media, licence] = await Promise.all([
          env.DB.prepare("SELECT media_type FROM beat_media WHERE beat_id=? AND media_type IN ('mp3','wav')").bind(beatId).all(),
          env.DB.prepare('SELECT COUNT(*) AS count FROM beat_licenses WHERE beat_id=? AND is_active=1').bind(beatId).first()
        ]);
        const types = new Set((media.results || []).map(row => row.media_type));
        if (!types.has('mp3')) return errorJson('Attach a private MP3 master through the D1/R2 publishing flow before publishing this beat.', 409);
        if (!Number(licence?.count || 0)) return errorJson('Add at least one active licence before publishing this beat.', 409);
        const premium = await env.DB.prepare("SELECT COUNT(*) AS count FROM beat_licenses WHERE beat_id=? AND is_active=1 AND license_code='premium'").bind(beatId).first();
        if (Number(premium?.count || 0) && !types.has('wav')) return errorJson('Attach the Premium WAV master before publishing this beat.', 409);
      }
      await env.DB.prepare('UPDATE beats SET status=?,updated_at=? WHERE id=?')
        .bind(publish ? 'published' : 'draft', new Date().toISOString(), beatId).run();
      await env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), admin.id, publish ? 'beat.published' : 'beat.unpublished', 'beat', beatId, '{}').run();
      return json({ ok: true, status: publish ? 'published' : 'draft' });
    }
    return errorJson('Administrator beat action not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    console.error('[WEMABEATZ] D1 administrator beat operation failed:', { status });
    return errorJson(status >= 500 ? 'Administrator beat service is temporarily unavailable.' : error.message, status);
  }
}
