const YT = 'https://youtube.googleapis.com/youtube/v3';

async function youtubeJson(url, key) {
  const response = await fetch(`${url}${url.includes('?')?'&':'?'}key=${encodeURIComponent(key)}`);
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error?.message || `YouTube API request failed (${response.status})`);
  return data;
}
async function supabase(env, path, options={}) {
  const apiKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: apiKey, 'content-type': 'application/json', ...(options.headers || {}) };
  // Modern sb_secret_ keys are API keys, not JWTs. Only legacy service_role JWTs belong in Authorization.
  if (/^eyJ/.test(apiKey || '')) headers.authorization = 'Bearer ' + apiKey;
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/,'') + '/rest/v1/' + path, {
    ...options,
    headers
  });
  const text=await response.text();
  if(!response.ok) throw new Error('Supabase write failed (' + response.status + '): ' + text.slice(0,300));
  try{return text?JSON.parse(text):null;}catch{return text;}
}
async function getChannel(env) {
  if(env.YOUTUBE_CHANNEL_ID) {
    const data=await youtubeJson(`${YT}/channels?part=contentDetails&id=${encodeURIComponent(env.YOUTUBE_CHANNEL_ID)}`,env.YOUTUBE_API_KEY);
    return data.items?.[0];
  }
  const handle=(env.YOUTUBE_CHANNEL_HANDLE || 'prod.wemabeatz263').replace(/^@/,'');
  const data=await youtubeJson(`${YT}/channels?part=contentDetails&forHandle=${encodeURIComponent(handle)}`,env.YOUTUBE_API_KEY);
  return data.items?.[0];
}
async function sync(env) {
  const supabaseKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  for(const [name,value] of [['YOUTUBE_API_KEY',env.YOUTUBE_API_KEY],['SUPABASE_URL',env.SUPABASE_URL],['SUPABASE_SECRET_KEY',supabaseKey]]) {
    if(!value) throw new Error(name + ' is not configured');
  }
  const channel=await getChannel(env);
  const uploads=channel?.contentDetails?.relatedPlaylists?.uploads;
  if(!uploads) throw new Error('Could not resolve the channel uploads playlist. Confirm the YouTube channel handle or channel ID.');
  const playlistItems=[];
  let pageToken='';
  // Walk every page of the uploads playlist so the first sync imports the full public catalogue.
  while(true) {
    const query=new URLSearchParams({part:'snippet,contentDetails',playlistId:uploads,maxResults:'50'});
    if(pageToken) query.set('pageToken',pageToken);
    const result=await youtubeJson(`${YT}/playlistItems?${query.toString()}`,env.YOUTUBE_API_KEY);
    playlistItems.push(...(result.items||[]));
    pageToken=result.nextPageToken||'';
    if(!pageToken) break;
  }
  const discoveredIds=[...new Set(playlistItems.map(item=>item.contentDetails?.videoId).filter(id=>/^[A-Za-z0-9_-]{11}$/.test(id||'')))];
  const suppressedIds=new Set();
  for(let start=0;start<discoveredIds.length;start+=250) {
    const batch=discoveredIds.slice(start,start+250);
    const query='suppressed_youtube_ids?is_active=eq.true&video_id=in.('+batch.join(',')+')&select=video_id&limit='+batch.length;
    const rows=await supabase(env,query);
    for(const row of rows||[]) if(row.video_id) suppressedIds.add(row.video_id);
  }
  const ids=discoveredIds.filter(id=>!suppressedIds.has(id));
  const suppressedCount=discoveredIds.length-ids.length;
  let synced=0;
  for(let start=0;start<ids.length;start+=50) {
    const batch=ids.slice(start,start+50);
    const videos=await youtubeJson(`${YT}/videos?part=snippet,statistics,status&id=${batch.map(encodeURIComponent).join(',')}`,env.YOUTUBE_API_KEY);
    const returnedIds=new Set((videos.items||[]).map(v=>v.id));
    const hiddenIds=(videos.items||[]).filter(v=>v.status?.privacyStatus!=='public').map(v=>v.id);
    const unavailableIds=batch.filter(id=>!returnedIds.has(id));
    const privateIds=[...new Set([...hiddenIds,...unavailableIds])].filter(id=>/^[A-Za-z0-9_-]{11}$/.test(id));
    if(privateIds.length) {
      const encoded=privateIds.map(id=>`\"${id}\"`).join(',');
      await supabase(env,`youtube_imports?video_id=in.(${encoded})`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({privacy_status:'private',synced_at:new Date().toISOString()})});
    }
    const publicRows=(videos.items||[]).filter(v=>v.status?.privacyStatus==='public').map(v=>({
      video_id:v.id,
      title:v.snippet?.title || 'Untitled WEMABEATZ release',
      description:(v.snippet?.description || '').slice(0,5000),
      thumbnail_url:v.snippet?.thumbnails?.maxres?.url || v.snippet?.thumbnails?.high?.url || v.snippet?.thumbnails?.medium?.url || null,
      published_at:v.snippet?.publishedAt || null,
      view_count:Number(v.statistics?.viewCount || 0),
      like_count:Number(v.statistics?.likeCount || 0),
      comment_count:Number(v.statistics?.commentCount || 0),
      video_url:`https://www.youtube.com/watch?v=${v.id}`,
      privacy_status:'public',
      synced_at:new Date().toISOString()
    }));
    if(publicRows.length) {
      const from=new Date(Date.now()-26*60*60*1000).toISOString();
      const snapshots=await supabase(env,`youtube_view_snapshots?captured_at=gte.${encodeURIComponent(from)}&select=video_id,view_count,captured_at&order=captured_at.asc&limit=2000`);
      const oldest=new Map();
      for(const snap of snapshots||[]) if(!oldest.has(snap.video_id)) oldest.set(snap.video_id,Number(snap.view_count));
      for(const row of publicRows) {
        const earlier=oldest.get(row.video_id);
        const views24h=earlier==null?0:Math.max(0,row.view_count-earlier);
        row.trending_score=views24h + row.like_count*2 + row.comment_count*3;
      }
      await supabase(env,'youtube_imports?on_conflict=video_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(publicRows)});
      await supabase(env,'youtube_view_snapshots',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(publicRows.map(row=>({video_id:row.video_id,view_count:row.view_count})))});
      synced += publicRows.length;
    }
  }
  return {ok:true,synced,channel:channel.snippet?.title || 'WEMABEATZ',checked:discoveredIds.length,suppressed:suppressedCount,updated_at:new Date().toISOString()};
}


async function platformHealthCheck(env) {
  const started = Date.now();
  const siteUrl = String(env.SITE_URL || 'https://wemabeatz263.pages.dev').replace(/\/$/, '');

  async function runCheck(name, operation) {
    const checkStarted = Date.now();
    try {
      const result = await operation();
      return {
        name,
        status: result?.status || 'healthy',
        duration_ms: Date.now() - checkStarted,
        details: result?.details || {}
      };
    } catch (error) {
      return {
        name,
        status: 'critical',
        duration_ms: Date.now() - checkStarted,
        error: String(error?.message || error).slice(0, 240)
      };
    }
  }

  const checks = await Promise.all([
    runCheck('website', async () => {
      const response = await fetch(siteUrl, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Production homepage returned HTTP ' + response.status);
      return { details: { http_status: response.status } };
    }),
    runCheck('catalogue_api', async () => {
      const response = await fetch(siteUrl + '/api/catalog', {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Catalogue API returned HTTP ' + response.status);
      const data = await response.json();
      if (data.status !== 'ready' || !Array.isArray(data.beats) || !Array.isArray(data.youtube)) {
        throw new Error('Catalogue API response is missing expected data');
      }
      return { details: { status: data.status, beats: data.beats.length, youtube_previews: data.youtube.length } };
    }),
    runCheck('cloudflare_d1_google_auth', async () => {
      const response = await fetch(siteUrl + '/api/auth/health', {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error('Cloudflare auth health returned HTTP ' + response.status);
      const health = await response.json();
      if (health.d1 !== true) throw new Error('Cloudflare D1 auth is unavailable');
      const googleConfigured = health.google_client_id_set === true && health.google_client_secret_set === true;
      return {
        status: googleConfigured ? 'healthy' : 'warning',
        details: {
          d1: health.d1,
          google_oauth_configured: googleConfigured,
          resend_configured: health.resend_set === true,
          email_sender_configured: health.email_from_set === true
        }
      };
    }),
    runCheck('youtube_database_access', async () => {
      const rows = await supabase(env, 'youtube_imports?select=video_id,synced_at&order=synced_at.desc&limit=1');
      const latest = rows?.[0];
      if (!latest) {
        return { status: 'warning', details: { access: 'ok', imported_videos: 0, note: 'No YouTube imports recorded yet' } };
      }
      const ageMinutes = Math.max(0, Math.round((Date.now() - new Date(latest.synced_at).getTime()) / 60000));
      return {
        status: ageMinutes <= 90 ? 'healthy' : 'warning',
        details: { access: 'ok', latest_synced_at: latest.synced_at, age_minutes: ageMinutes }
      };
    }),
    runCheck('github_ci', async () => {
      const response = await fetch('https://api.github.com/repos/juniorkaruma676-arch/Wemabeatz263/actions/workflows/ci.yml/runs?per_page=1', {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'WEMABEATZ-Health-Monitor' },
        signal: AbortSignal.timeout(10000)
      });
      if (response.status === 403) {
        return {
          status: 'warning',
          details: {
            http_status: 403,
            note: 'GitHub API rate limit or access restriction; latest CI status could not be confirmed by the public probe'
          }
        };
      }
      if (!response.ok) throw new Error('GitHub Actions API returned HTTP ' + response.status);
      const data = await response.json();
      const latest = data.workflow_runs?.[0];
      if (!latest) return { status: 'warning', details: { note: 'No CI runs found' } };
      const passed = latest.status === 'completed' && latest.conclusion === 'success';
      return {
        status: passed ? 'healthy' : 'warning',
        details: { run_status: latest.status, conclusion: latest.conclusion || null, updated_at: latest.updated_at }
      };
    })
  ]);

  const overall_status = checks.some(item => item.status === 'critical')
    ? 'critical'
    : checks.some(item => item.status !== 'healthy') ? 'warning' : 'healthy';
  const record = {
    checked_at: new Date().toISOString(),
    overall_status,
    checks,
    duration_ms: Date.now() - started
  };

  try {
    await supabase(env, 'platform_health_checks', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(record)
    });
  } catch (error) {
    console.error('[WEMABEATZ Health] Could not save check record:', error?.message || error);
  }

  console.log('[WEMABEATZ Health]', JSON.stringify({
    checked_at: record.checked_at,
    overall_status,
    checks: checks.map(({ name, status, duration_ms, error }) => ({ name, status, duration_ms, error }))
  }));
  return record;
}

function constantTimeEqual(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let mismatch=0;
  for(let i=0;i<a.length;i++) mismatch |= a.charCodeAt(i)^b.charCodeAt(i);
  return mismatch===0;
}

export default {
  async fetch(request,env) {
    if(request.method!=='POST') return new Response('Method Not Allowed',{status:405});
    const supplied=request.headers.get('x-sync-secret') || '';
    if(!env.SYNC_SECRET || !constantTimeEqual(supplied,env.SYNC_SECRET)) return Response.json({error:'Forbidden'},{status:403});
    try { return Response.json(await sync(env)); }
    catch(error) { return Response.json({error:error.message},{status:502}); }
  },
  async scheduled(event,env,ctx) {
    const scheduledAt = new Date(event.scheduledTime || Date.now());
    ctx.waitUntil(platformHealthCheck(env).catch(error => console.error('[WEMABEATZ Health] scheduled check failed:', error)));
    // The cron runs every ten minutes; keep the YouTube statistics import hourly.
    if (scheduledAt.getUTCMinutes() === 0) {
      ctx.waitUntil(sync(env).catch(error => console.error('[WEMABEATZ YouTube sync] scheduled run failed:', error)));
    }
  }
};
