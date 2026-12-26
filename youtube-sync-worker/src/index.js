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
  const ids=[...new Set(playlistItems.map(item=>item.contentDetails?.videoId).filter(Boolean))];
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
  return {ok:true,synced,channel:channel.snippet?.title || 'WEMABEATZ',checked:ids.length,updated_at:new Date().toISOString()};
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
  async scheduled(_event,env,ctx) { ctx.waitUntil(sync(env).catch(error=>console.error('[WEMABEATZ YouTube sync] scheduled run failed:',error))); }
};
