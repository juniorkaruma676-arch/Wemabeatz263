const env = import.meta.env || {};
// Single source of truth for support and order emails. Confirmed website address: Wematakudzwa@gmail.com.
const SUPPORT_EMAIL = 'Wematakudzwa@gmail.com';
export const CONFIG = Object.freeze({
  siteName: 'WEMABEATZ',
  producer: 'Prod. WemaBeatz',
  tagline: 'Beats That Hit Different',
  siteUrl: env.VITE_SITE_URL || 'https://wemabeatz263.pages.dev',
  supabaseUrl: env.VITE_SUPABASE_URL || 'https://ykryezwminmmwhjmexjy.supabase.co',
  supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_6tr1YG7Z73m7THc4uusZPg_PEj9LVrQ',
  youtubeUrl: env.VITE_YOUTUBE_CHANNEL_URL || 'https://www.youtube.com/@prod.wemabeatz263',
  youtubeHandle: env.VITE_YOUTUBE_CHANNEL_HANDLE || 'prod.wemabeatz263',
  googleOAuthEnabled: String(env.VITE_GOOGLE_OAUTH_ENABLED || 'false') === 'true',
  contacts: {
    whatsappNumber: '+263713057303',
    callNumber: '+263784762920',
    ecocashNumber: '0784762920',
    email: SUPPORT_EMAIL,
    paypal: 'https://paypal.me/Dreambig263',
    beatstars: 'https://bsta.rs/kXZarP',
    tiktok: 'https://tiktok.com/@prod_wemabeatz',
    instagram: 'https://instagram.com/prod.wemabeatz'
  },
  currencies: ['USD'],
  termsVersion: '2026-12-26-v1'
});

export const BULK_PACKS = Object.freeze([
  { id: 'starter', name: 'Starter Pack', beats: 5, price: 9999, label: 'For the first release', license: 'Basic', features: ['MP3 file delivery', 'Basic non-exclusive MP3 lease', 'Commercial use within terms', 'Producer credit required'] },
  { id: 'artist', name: 'Artist Pack', beats: 10, price: 17499, label: 'For consistent artists', license: 'Basic', features: ['MP3 file delivery', 'Basic non-exclusive MP3 lease', 'Commercial use within terms', 'Producer credit required', 'Priority support'] },
  { id: 'pro', name: 'Pro Pack', beats: 20, price: 29999, label: 'Most popular', license: 'Premium', popular: true, features: ['MP3 + WAV where supplied', 'Premium non-exclusive licence', 'Commercial use within terms', 'Producer credit required', 'Optional stems where supplied', 'Priority support'] },
  { id: 'label', name: 'Label Pack', beats: 30, price: 39999, label: 'For teams and labels', license: 'Premium', features: ['MP3 + WAV where supplied', 'Premium non-exclusive licence', 'Commercial use within terms', 'Producer credit required', 'Optional stems where supplied', 'Priority support', 'Custom beat selection'] },
  { id: 'custom', name: 'Custom Pack', beats: 50, price: 59999, label: 'For large projects', license: 'Premium', features: ['MP3 + WAV where supplied', 'Premium non-exclusive licence', 'Commercial use within terms', 'Producer credit required', 'Optional stems where supplied', 'Priority support', 'Tailored selection'] }
]);

export const BEAT_GENRES = Object.freeze(['Traphall','ZimDancehall','Afro','Afrobeats','Amapiano','Trap','Dancehall','Hip Hop','R&B','Gospel','Other']);

export const LICENSE_DEFAULTS = Object.freeze([
  { code: 'basic', name: 'Basic Licence', price: 2999, short: 'MP3 lease', detail: 'Non-exclusive digital lease, commercial use within the written agreement, producer credit required.' },
  { code: 'premium', name: 'Premium Licence', price: 4999, short: 'WAV + MP3 lease', detail: 'Non-exclusive premium lease, expanded usage limits, producer credit required.' },
  { code: 'exclusive', name: 'Exclusive Rights', price: null, short: 'Quote on request', detail: 'Availability and price confirmed individually. A completed exclusive sale removes the beat from future exclusive listings.' }
]);
