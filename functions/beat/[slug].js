import { sbRest } from '../_shared/supabase.js';
const escapeAttr = (s='') => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function onRequest(context) {
  const response = await context.next();
  const type=response.headers.get('content-type')||'';
  if(!type.includes('text/html') || !context.env.SUPABASE_URL || !context.env.SUPABASE_ANON_KEY) return response;
  const slug=String(context.params.slug||'').toLowerCase();
  try {
    const rows=await sbRest(context.env,`beats?slug=eq.${encodeURIComponent(slug)}&status=eq.published&select=title,description,cover_url,producer,featured_artist&limit=1`, {}, context.env.SUPABASE_ANON_KEY);
    const beat=rows?.[0];
    if(!beat) return response;
    const html=await response.text();
    const title=`${beat.title}${beat.featured_artist?` ft. ${beat.featured_artist}`:''} | WEMABEATZ`;
    const description=(beat.description||`Listen to and license ${beat.title}, an original production by ${beat.producer||'Prod. WemaBeatz'}.`).slice(0,250);
    const url=new URL(context.request.url).toString();
    const image=beat.cover_url||`${new URL(context.request.url).origin}/assets/brand-logo.webp`;
    const tags=`<title>${escapeAttr(title)}</title><meta name="description" content="${escapeAttr(description)}"><link rel="canonical" href="${escapeAttr(url)}"><meta property="og:type" content="music.song"><meta property="og:title" content="${escapeAttr(title)}"><meta property="og:description" content="${escapeAttr(description)}"><meta property="og:image" content="${escapeAttr(image)}"><meta property="og:url" content="${escapeAttr(url)}"><meta name="twitter:card" content="summary_large_image">`;
    const output=html.replace(/<title>[\s\S]*?<\/title>/i,tags);
    const headers=new Headers(response.headers); headers.set('cache-control','public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    return new Response(output,{status:response.status,statusText:response.statusText,headers});
  } catch { return response; }
}
