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
    env.DB.prepare('SELECT id,catalogue_id,slug,youtube_video_id,title,producer,featured_artist,collaborator,tags_json,genre,bpm,musical_key,description,cover_url,preview_url,status,workflow_status,is_featured,is_trending,bulk_eligible,exclusive_sold,play_count,like_count,admin_overrides_json,created_at,updated_at FROM beats ORDER BY created_at DESC LIMIT 500').all(),
    env.DB.prepare('SELECT id,beat_id,tier_code AS license_code,name AS license_name,price_cents,terms_version,terms_text,is_active,is_quote_only,currency,formats_json,permissions_json,royalties_json,restrictions_json FROM beat_licence_offers ORDER BY tier_code').all(),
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
      is_active: Boolean(item.is_active),
      is_quote_only: Boolean(item.is_quote_only),
      formats: JSON.parse(item.formats_json || '[\"mp3\"]'),
      permissions: JSON.parse(item.permissions_json || '{}'),
      royalties: JSON.parse(item.royalties_json || '{}'),
      restrictions: JSON.parse(item.restrictions_json || '{}')
    }))
  };
  });
}

export async function onRequest({ request, env }) {
  try {
    const admin = await requireD1Admin(request, env);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const match = path.match(/^\/api\/admin\/beats\/([0-9a-f-]{36})(?:\/(visibility|feature|exclusive|archive))?$/i);
    if (request.method === 'GET' && path === '/api/admin/beats') {
      return json({ beats: await inventory(env) }, 200, { 'cache-control': 'no-store' });
    }
    if (request.method === 'POST' && path === '/api/admin/beats') {
      const body = await readJson(request, 12000);
      const title = safeText(body.title, 120, 'Beat title', true);
      if (title.length < 2) return errorJson('Beat title must contain at least two characters.', 400);
      const genre = safeText(body.genre || 'Traphall', 40, 'Genre', true);
      const featuredArtist = safeText(body.featured_artist, 120, 'Featured artist') || null;
      const collaborator = safeText(body.collaborator, 160, 'Collaborator') || null;
      const tags = Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(',');
      const cleanTags = [...new Set(tags.map(tag => safeText(tag, 40, 'Beat tag')).filter(Boolean))].slice(0,20);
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
      const catalogueId = 'WBZ-' + id.replaceAll('-','').slice(0,12).toUpperCase();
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
      const basicLicenseId=crypto.randomUUID();
      const statements = [
        env.DB.prepare(
          'INSERT INTO beats(id,catalogue_id,slug,youtube_video_id,title,producer,featured_artist,collaborator,tags_json,genre,bpm,musical_key,description,status,workflow_status,is_featured,is_trending,bulk_eligible,metadata_source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,\'draft\',\'draft\',?,?,0,\'admin\',?,?)'
        ).bind(id,catalogueId,slug,youtubeId,title,'Prod.Wemabeatz',featuredArtist,collaborator,JSON.stringify(cleanTags),genre,bpm,musicalKey,description,body.featured===true?1:0,body.is_trending===true?1:0,now,now),
        env.DB.prepare(
          'INSERT INTO beat_licenses(id,beat_id,license_code,license_name,price_cents,terms_version,terms_text,is_active) VALUES(?,?,?,?,?,?,?,1)'
        ).bind(basicLicenseId,id,'basic','Basic Licence',basicPrice,templates.basic.terms_version,templates.basic.terms_text),
        env.DB.prepare(
          `INSERT INTO beat_licence_offers(id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,terms_version,terms_text,formats_json,permissions_json,royalties_json,restrictions_json,admin_overrides_json,created_by,created_at,updated_at)
           VALUES(?,?,'basic','Basic Licence',?,'USD',0,1,?,?,?, ?,?,?,?, ?,?,?)`
        ).bind(basicLicenseId,id,basicPrice,String(templates.basic.terms_version||'base-v1'),templates.basic.terms_text,
          JSON.stringify(['mp3']),JSON.stringify({commercial_audio_streaming:true,digital_downloads:true,live_performance:true}),
          JSON.stringify({master_royalty_points:0}),JSON.stringify({standalone_beat_resale:false,content_id_claim:false}),
          JSON.stringify({source:'admin'}),admin.id,now,now),
        env.DB.prepare(
          'INSERT INTO licence_versions(id,tier_code,beat_id,beat_license_id,beat_licence_offer_id,version_tag,terms_json,effective_from,created_by) VALUES(?,?,?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(),'basic',id,basicLicenseId,basicLicenseId,String(templates.basic.terms_version||'base-v1'),
          JSON.stringify({price_cents:basicPrice,currency:'USD',terms_text:templates.basic.terms_text}),now,admin.id)
      ];
      if (body.include_premium === true) {
        const premiumId=crypto.randomUUID();
        statements.push(env.DB.prepare(
          'INSERT INTO beat_licenses(id,beat_id,license_code,license_name,price_cents,terms_version,terms_text,is_active) VALUES(?,?,?,?,?,?,?,1)'
        ).bind(premiumId,id,'premium','Premium Licence',premiumPrice,templates.premium.terms_version,templates.premium.terms_text));
        statements.push(env.DB.prepare(
          `INSERT INTO beat_licence_offers(id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,terms_version,terms_text,formats_json,permissions_json,royalties_json,restrictions_json,admin_overrides_json,created_by,created_at,updated_at)
           VALUES(?,?,'premium','Premium Licence',?,'USD',0,1,?,?,?, ?,?,?,?, ?,?,?)`
        ).bind(premiumId,id,premiumPrice,String(templates.premium.terms_version||'base-v1'),templates.premium.terms_text,
          JSON.stringify(['mp3','wav']),JSON.stringify({commercial_audio_streaming:true,digital_downloads:true,live_performance:true,monetised_music_video:true,radio_airplay:true}),
          JSON.stringify({master_royalty_points:0}),JSON.stringify({standalone_beat_resale:false,content_id_claim:false}),
          JSON.stringify({source:'admin'}),admin.id,now,now));
        statements.push(env.DB.prepare(
          'INSERT INTO licence_versions(id,tier_code,beat_id,beat_license_id,beat_licence_offer_id,version_tag,terms_json,effective_from,created_by) VALUES(?,?,?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(),'premium',id,premiumId,premiumId,String(templates.premium.terms_version||'base-v1'),
          JSON.stringify({price_cents:premiumPrice,currency:'USD',terms_text:templates.premium.terms_text}),now,admin.id));
      }
      const extraOffers=Array.isArray(body.offers)?body.offers:[];
      const allowedTiers=new Set(['unlimited','exclusive','free_non_profit']);
      for(const offer of extraOffers){
        const code=String(offer.tier_code||'');
        if(!allowedTiers.has(code))return errorJson('Additional licence tier is not supported.',400);
        const name=safeText(offer.name||code.replaceAll('_',' '),80,'Licence name',true);
        const quoteOnly=offer.is_quote_only===true||code==='exclusive';
        const price=quoteOnly?null:Number(offer.price_cents);
        if(!quoteOnly&&(!Number.isSafeInteger(price)||price<0||price>100000000))return errorJson('Additional licence price is invalid.',400);
        const terms=safeText(offer.terms_text,12000,'Licence terms',true);
        if(terms.length<20)return errorJson('Additional licence terms must contain at least 20 characters.',400);
        const offerId=crypto.randomUUID();
        const formats=Array.isArray(offer.formats)?offer.formats:['mp3','wav'];
        if(!formats.length||formats.some(x=>!['mp3','wav','stems','trackouts'].includes(x)))return errorJson('Licence delivery formats are invalid.',400);
        statements.push(env.DB.prepare(
          `INSERT INTO beat_licence_offers(id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,terms_version,terms_text,formats_json,permissions_json,royalties_json,restrictions_json,admin_overrides_json,created_by,created_at,updated_at)
           VALUES(?,?,?,?,?,'USD',?,1,?,?,?,?,?,?,?,?,?,?)`
        ).bind(offerId,id,code,name,price,quoteOnly?1:0,String(offer.terms_version||'admin-v1'),terms,
          JSON.stringify(formats),JSON.stringify(offer.permissions||{}),JSON.stringify(offer.royalties||{}),
          JSON.stringify(offer.restrictions||{}),JSON.stringify({source:'admin'}),admin.id,now,now));
        statements.push(env.DB.prepare(
          'INSERT INTO licence_versions(id,tier_code,beat_id,beat_licence_offer_id,version_tag,terms_json,effective_from,created_by) VALUES(?,?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(),code,id,offerId,String(offer.terms_version||'admin-v1'),
          JSON.stringify({name,price_cents:price,currency:'USD',is_quote_only:quoteOnly,terms_text:terms,formats,permissions:offer.permissions||{},royalties:offer.royalties||{},restrictions:offer.restrictions||{}}),now,admin.id));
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
      const body = await readJson(request, 20000);
      const current = await env.DB.prepare(
        'SELECT id,title,genre,bpm,musical_key,featured_artist,description,youtube_video_id,collaborator,tags_json,is_featured,is_trending,admin_overrides_json FROM beats WHERE id=? LIMIT 1'
      ).bind(beatId).first();
      const title = body.title === undefined ? current.title : safeText(body.title,120,'Beat title',true);
      if(title.length<2)return errorJson('Beat title must contain at least two characters.',400);
      const genre = body.genre === undefined ? current.genre : safeText(body.genre,40,'Genre',true);
      if(!genre||genre.length<2)return errorJson('Genre must contain at least two characters.',400);
      const bpm = body.bpm === undefined ? current.bpm : (body.bpm===null||body.bpm===''?null:Number(body.bpm));
      if(bpm!==null&&(!Number.isInteger(bpm)||bpm<40||bpm>240))return errorJson('BPM must be a whole number between 40 and 240.',400);
      const featuredArtist = body.featured_artist === undefined ? current.featured_artist : (safeText(body.featured_artist,120,'Featured artist')||null);
      const collaborator = body.collaborator === undefined ? current.collaborator : (safeText(body.collaborator,160,'Collaborator')||null);
      const key = body.musical_key === undefined ? current.musical_key : (safeText(body.musical_key,20,'Musical key')||null);
      const description = body.description === undefined ? current.description : safeText(body.description,1500,'Description');
      const youtubeId = body.youtube_video_id === undefined ? current.youtube_video_id : (safeText(body.youtube_video_id,11,'YouTube video ID')||null);
      if(youtubeId&&!/^[A-Za-z0-9_-]{11}$/.test(youtubeId))return errorJson('YouTube video ID must contain exactly 11 valid characters.',400);
      if(youtubeId){
        const duplicate=await env.DB.prepare('SELECT id FROM beats WHERE youtube_video_id=? AND id<>? LIMIT 1').bind(youtubeId,beatId).first();
        if(duplicate)return errorJson('This YouTube video is already linked to another WEMABEATZ beat.',409);
      }
      const tags = body.tags === undefined
        ? JSON.parse(current.tags_json||'[]')
        : (Array.isArray(body.tags)?body.tags:String(body.tags||'').split(','));
      const cleanTags=[...new Set(tags.map(tag=>safeText(tag,40,'Beat tag')).filter(Boolean))].slice(0,20);
      const featured=body.is_featured===undefined?(current.is_featured?1:0):(body.is_featured===true?1:0);
      const trending=body.is_trending===undefined?(current.is_trending?1:0):(body.is_trending===true?1:0);
      const now=new Date().toISOString();
      const overrideFields={title:true,genre:true,bpm:true,musical_key:true,featured_artist:true,collaborator:true,tags:true,youtube_video_id:true,is_featured:true,is_trending:true};
      const overrides={...JSON.parse(current.admin_overrides_json||'{}'),...overrideFields};
      const statements=[
        env.DB.prepare(
          `UPDATE beats SET title=?,featured_artist=?,collaborator=?,genre=?,bpm=?,musical_key=?,description=?,
            youtube_video_id=?,tags_json=?,is_featured=?,is_trending=?,admin_overrides_json=?,metadata_source='admin',updated_at=?
           WHERE id=?`
        ).bind(title,featuredArtist,collaborator,genre,bpm,key,description,youtubeId,JSON.stringify(cleanTags),
          featured,trending,JSON.stringify(overrides),now,beatId)
      ];
      const prices=Array.isArray(body.prices)?body.prices:[];
      const offers=Array.isArray(body.offers)?body.offers:[];
      const changes=[];
      for(const price of prices){
        const offerId=String(price.license_id||price.offer_id||'');
        if(!idPattern.test(offerId))return errorJson('One of the submitted licence offer IDs is invalid.',400);
        const old=await env.DB.prepare(
          'SELECT id,tier_code,name,price_cents,is_quote_only,terms_version,terms_text,formats_json,permissions_json,royalties_json,restrictions_json FROM beat_licence_offers WHERE id=? AND beat_id=? AND is_active=1 LIMIT 1'
        ).bind(offerId,beatId).first();
        if(!old)return errorJson('A selected active licence offer was not found for this beat.',409);
        const quoteOnly=price.is_quote_only===undefined?Boolean(old.is_quote_only):price.is_quote_only===true;
        const cents=quoteOnly?null:Number(price.price_cents);
        if(!quoteOnly&&(!Number.isSafeInteger(cents)||cents<0||cents>100000000))return errorJson('Licence price is invalid.',400);
        const terms=price.terms_text===undefined?old.terms_text:safeText(price.terms_text,12000,'Licence terms',true);
        if(!terms||terms.length<20)return errorJson('Each active licence requires complete terms of at least 20 characters.',400);
        const name=price.name===undefined?old.name:safeText(price.name,80,'Licence name',true);
        const formats=price.formats===undefined?JSON.parse(old.formats_json||'[]'):price.formats;
        if(!Array.isArray(formats)||!formats.length||formats.some(x=>!['mp3','wav','stems','trackouts'].includes(x)))return errorJson('Licence delivery formats are invalid.',400);
        const permissions=price.permissions===undefined?JSON.parse(old.permissions_json||'{}'):price.permissions;
        const royalties=price.royalties===undefined?JSON.parse(old.royalties_json||'{}'):price.royalties;
        const restrictions=price.restrictions===undefined?JSON.parse(old.restrictions_json||'{}'):price.restrictions;
        const changed=Number(old.price_cents)!==Number(cents)||Boolean(old.is_quote_only)!==quoteOnly||
          terms!==old.terms_text||name!==old.name||JSON.stringify(formats)!==old.formats_json||
          JSON.stringify(permissions)!==old.permissions_json||JSON.stringify(royalties)!==old.royalties_json||
          JSON.stringify(restrictions)!==old.restrictions_json;
        if(!changed)continue;
        const versionTag='admin-'+now.replace(/[^0-9]/g,'').slice(0,17);
        statements.push(env.DB.prepare(
          `UPDATE beat_licence_offers SET name=?,price_cents=?,is_quote_only=?,terms_text=?,terms_version=?,
             formats_json=?,permissions_json=?,royalties_json=?,restrictions_json=?,admin_overrides_json=?,
             updated_at=? WHERE id=? AND beat_id=? AND is_active=1`
        ).bind(name,cents,quoteOnly?1:0,terms,versionTag,JSON.stringify(formats),JSON.stringify(permissions),
          JSON.stringify(royalties),JSON.stringify(restrictions),JSON.stringify({source:'admin',price:true,terms:true}),now,offerId,beatId));
        const legacy=await env.DB.prepare('SELECT id FROM beat_licenses WHERE id=? AND beat_id=? AND is_active=1 LIMIT 1').bind(offerId,beatId).first();
        if(legacy){
          statements.push(env.DB.prepare('UPDATE beat_licenses SET license_name=?,price_cents=?,terms_version=?,terms_text=? WHERE id=? AND beat_id=? AND is_active=1')
            .bind(name,quoteOnly?0:cents,versionTag,terms,offerId,beatId));
        }
        statements.push(env.DB.prepare(
          'INSERT INTO licence_versions(id,tier_code,beat_id,beat_license_id,beat_licence_offer_id,version_tag,terms_json,effective_from,created_by) VALUES(?,?,?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(),old.tier_code,beatId,legacy?.id||null,offerId,versionTag,
          JSON.stringify({name,price_cents:cents,currency:'USD',is_quote_only:quoteOnly,terms_text:terms,formats,permissions,royalties,restrictions}),now,admin.id));
        changes.push({offer_id:offerId,tier_code:old.tier_code,version:versionTag});
      }
      for(const offer of offers){
        const code=String(offer.tier_code||'');
        if(!['basic','premium','unlimited','exclusive','free_non_profit'].includes(code))return errorJson('Licence tier code is unsupported.',400);
        const name=safeText(offer.name||code.replaceAll('_',' '),80,'Licence name',true);
        const quoteOnly=offer.is_quote_only===true||code==='exclusive';
        const cents=quoteOnly?null:Number(offer.price_cents);
        if(!quoteOnly&&(!Number.isSafeInteger(cents)||cents<0||cents>100000000))return errorJson('Licence price is invalid.',400);
        const terms=safeText(offer.terms_text,12000,'Licence terms',true);
        if(terms.length<20)return errorJson('Licence terms must contain at least 20 characters.',400);
        const formats=Array.isArray(offer.formats)?offer.formats:['mp3'];
        if(!formats.length||formats.some(x=>!['mp3','wav','stems','trackouts'].includes(x)))return errorJson('Licence delivery formats are invalid.',400);
        const id=crypto.randomUUID();
        const versionTag=String(offer.version_tag||'admin-'+now.replace(/[^0-9]/g,'').slice(0,17));
        statements.push(env.DB.prepare(
          `INSERT INTO beat_licence_offers(
             id,beat_id,tier_code,name,price_cents,currency,is_quote_only,is_active,terms_version,terms_text,
             formats_json,permissions_json,royalties_json,restrictions_json,admin_overrides_json,created_by,created_at,updated_at
           ) VALUES(?,?,?,?,?,'USD',?,1,?,?,?,?,?,?,?,?,?,?)`
        ).bind(id,beatId,code,name,cents,quoteOnly?1:0,versionTag,terms,JSON.stringify(formats),
          JSON.stringify(offer.permissions||{}),JSON.stringify(offer.royalties||{}),JSON.stringify(offer.restrictions||{}),
          JSON.stringify({source:'admin'}),admin.id,now,now));
        statements.push(env.DB.prepare(
          'INSERT INTO licence_versions(id,tier_code,beat_id,beat_licence_offer_id,version_tag,terms_json,effective_from,created_by) VALUES(?,?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(),code,beatId,id,versionTag,
          JSON.stringify({name,price_cents:cents,currency:'USD',is_quote_only:quoteOnly,terms_text:terms,formats,permissions:offer.permissions||{},royalties:offer.royalties||{},restrictions:offer.restrictions||{}}),now,admin.id));
        changes.push({offer_id:id,tier_code:code,version:versionTag});
      }
      const results=await env.DB.batch(statements);
      if(Number(results[0]?.meta?.changes||0)!==1)return errorJson('Beat could not be updated.',409);
      await env.DB.batch([
        env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.updated','beat',beatId,JSON.stringify({title,genre,bpm,musical_key:key,collaborator,tags:cleanTags,licence_versions:changes,is_featured:Boolean(featured),is_trending:Boolean(trending)})),
        env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.updated','beat',beatId,JSON.stringify({title,genre,bpm,musical_key:key,collaborator,tags:cleanTags,prices_changed:prices.length,is_featured:Boolean(featured),is_trending:Boolean(trending)}))
      ]);
      return json({ok:true,beat_id:beatId});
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
      const now=new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('UPDATE beats SET status=?,workflow_status=?,updated_at=? WHERE id=?')
          .bind(publish?'published':'draft',publish?'published':'draft',now,beatId),
        env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,publish?'beat.published':'beat.unpublished','beat',beatId,'{}'),
        env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,publish?'beat.published':'beat.unpublished','beat',beatId,JSON.stringify({status:publish?'published':'draft'}))
      ]);
      return json({ ok: true, status: publish ? 'published' : 'draft' });
    }
    if (request.method === 'POST' && action === 'exclusive') {
      const body=await readJson(request,6000);
      const sold=body.sold===true;
      const reason=safeText(body.reason,500,'Exclusive sale reason');
      if(sold&&!reason)return errorJson('Add an audit reason for marking exclusive rights sold.',400);
      if(!sold){
        const history=await env.DB.prepare(
          `SELECT COUNT(*) AS count FROM order_items oi JOIN orders o ON o.id=oi.order_id
           WHERE oi.beat_id=? AND oi.exclusive_rights=1 AND o.status='approved'`
        ).bind(beatId).first();
        if(Number(history?.count||0)>0)return errorJson('This beat has a historical approved exclusive order. Its sold lock cannot be removed.',409);
      }
      const now=new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('UPDATE beats SET exclusive_sold=?,updated_at=? WHERE id=?').bind(sold?1:0,now,beatId),
        env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.exclusive_sold_changed','beat',beatId,JSON.stringify({exclusive_sold:sold,reason})),
        env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.exclusive_sold_changed','beat',beatId,JSON.stringify({exclusive_sold:sold,reason}))
      ]);
      return json({ok:true,exclusive_sold:sold});
    }

    if (request.method === 'POST' && action === 'archive') {
      const body=await readJson(request,6000);
      const reason=safeText(body.reason||'Archived by administrator',500,'Archive reason',true);
      const linked=await env.DB.prepare('SELECT COUNT(*) AS count FROM order_items WHERE beat_id=?').bind(beatId).first();
      const now=new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare("UPDATE beats SET status='archived',workflow_status='archived',updated_at=? WHERE id=?").bind(now,beatId),
        env.DB.prepare('INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.archived','beat',beatId,JSON.stringify({reason,historical_order_items:Number(linked?.count||0)})),
        env.DB.prepare('INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)')
          .bind(crypto.randomUUID(),admin.id,'beat.archived','beat',beatId,JSON.stringify({reason,historical_order_items:Number(linked?.count||0)}))
      ]);
      return json({ok:true,status:'archived',historical_order_items:Number(linked?.count||0)});
    }

    return errorJson('Administrator beat action not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    console.error('[WEMABEATZ] D1 administrator beat operation failed:', { status });
    return errorJson(status >= 500 ? 'Administrator beat service is temporarily unavailable.' : error.message, status);
  }
}
