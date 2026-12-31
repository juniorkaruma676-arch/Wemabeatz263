import * as tus from 'tus-js-client';
import './lib/unified-player.js';
import './styles.css';
import { CONFIG, BULK_PACKS, LICENSE_DEFAULTS, BEAT_GENRES } from './config.js';
import { currentSession } from './lib/d1-session.js';
import { api, authenticatedApi, getCatalog } from './lib/api.js';
import { esc, money, compact, date, slugify } from './lib/format.js';
import { toast, clearToasts } from './lib/toast.js';
import { playTrack, pauseTrack, resumeTrack, next, previous, seek, getCurrentTrack, setQueue, queueLength } from './lib/player.js';
import { downloadPurchaseTicket, downloadLicenceAgreement } from './lib/documents.js';

const $ = (selector, root = document) => root.querySelector(selector);
let modalReturnFocus = null;
let modalReturnScrollY = 0;
let drawerReturnFocus = null;
let mobileNavReturnFocus = null;

const ModalLockManager = (() => {
  const owners = [];
  const previousElements = new Map();
  const styleProperties = [
    'position','top','left','right','width','overflow','overscroll-behavior'
  ];
  let savedBodyStyles = null;
  let savedHtmlStyles = null;
  let savedScrollY = 0;
  let bodyHadModalOpen = false;
  let fixedBodyLock = false;

  const overlaySelectors = {
    modal: '#modal-root',
    drawer: '#cart-drawer',
    mobile: '#mobile-nav',
    player: '#expanded-player'
  };

  const backgroundSelectors = [
    '.site-header',
    '#main-content',
    '.site-footer',
    '#player-bar',
    '#modal-root',
    '#cart-drawer',
    '#mobile-nav',
    '#expanded-player'
  ];

  function snapshotStyles(element) {
    return new Map(styleProperties.map(property => [
      property,
      { value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) }
    ]));
  }

  function restoreStyles(element, snapshot) {
    for (const [property, item] of snapshot) {
      if (item.value) element.style.setProperty(property, item.value, item.priority);
      else element.style.removeProperty(property);
    }
  }

  function saveElement(element) {
    if (previousElements.has(element)) return previousElements.get(element);
    const previous = {
      inert: Boolean(element.inert),
      ariaHidden: element.getAttribute('aria-hidden'),
      hadBlockedClass: element.classList.contains('overlay-background-inert')
    };
    previousElements.set(element, previous);
    return previous;
  }

  function restoreElement(element, previous) {
    element.inert = previous.inert;
    if (previous.ariaHidden === null) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', previous.ariaHidden);
    if (!previous.hadBlockedClass) element.classList.remove('overlay-background-inert');
  }

  function applyBackgroundState() {
    const top = owners[owners.length - 1] || null;
    const allowedSelector = top ? overlaySelectors[top] : null;
    for (const selector of backgroundSelectors) {
      for (const element of qsa(selector)) {
        const previous = saveElement(element);
        const isAllowed = Boolean(allowedSelector && element.matches(allowedSelector));
        if (isAllowed) {
          restoreElement(element, previous);
        } else {
          element.inert = true;
          element.setAttribute('aria-hidden', 'true');
          element.classList.add('overlay-background-inert');
        }
      }
    }
  }

  function beginLock() {
    savedScrollY = Math.max(0, window.scrollY || window.pageYOffset || 0);
    savedBodyStyles = snapshotStyles(document.body);
    savedHtmlStyles = snapshotStyles(document.documentElement);
    bodyHadModalOpen = document.body.classList.contains('modal-open');
    fixedBodyLock = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches === true;

    document.documentElement.style.setProperty('overscroll-behavior','none');
    if (fixedBodyLock) {
      document.documentElement.style.setProperty('overflow','hidden');
      document.body.style.setProperty('position','fixed');
      document.body.style.setProperty('top','-' + savedScrollY + 'px');
      document.body.style.setProperty('left','0');
      document.body.style.setProperty('right','0');
      document.body.style.setProperty('width','100%');
      document.body.style.setProperty('overflow','hidden');
    }
    document.body.style.setProperty('overscroll-behavior','none');
    document.body.classList.add('modal-open');
  }

  function endLock() {
    for (const [element, previous] of previousElements) restoreElement(element, previous);
    previousElements.clear();
    if (savedBodyStyles) restoreStyles(document.body, savedBodyStyles);
    if (savedHtmlStyles) restoreStyles(document.documentElement, savedHtmlStyles);
    if (!bodyHadModalOpen) document.body.classList.remove('modal-open');
    else document.body.classList.add('modal-open');
    bodyHadModalOpen = false;
    savedBodyStyles = null;
    savedHtmlStyles = null;

    const previousScroll = savedScrollY;
    savedScrollY = 0;
    fixedBodyLock = false;
    // Restore the previous viewport for mouse, touch and keyboard users.
    const restoreScrollPosition = () => {
      if (owners.length > 0) return;
      const root = document.documentElement;
      const oldScrollBehavior = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      window.scrollTo({ left: 0, top: previousScroll, behavior: 'instant' });
      if (oldScrollBehavior) root.style.scrollBehavior = oldScrollBehavior;
      else root.style.removeProperty('scroll-behavior');
    };
    restoreScrollPosition();
    requestAnimationFrame(() => {
      restoreScrollPosition();
      requestAnimationFrame(restoreScrollPosition);
    });
  }

  return {
    lock(owner) {
      if (!overlaySelectors[owner]) throw new Error('Unknown overlay lock owner: ' + owner);
      const alreadyLocked = owners.includes(owner);
      if (!alreadyLocked && owners.length === 0) beginLock();
      if (alreadyLocked) owners.splice(owners.indexOf(owner), 1);
      owners.push(owner);
      try {
        applyBackgroundState();
      } catch (error) {
        owners.splice(owners.lastIndexOf(owner), 1);
        if (owners.length === 0) endLock();
        throw error;
      }
    },
    unlock(owner) {
      const index = owners.lastIndexOf(owner);
      if (index < 0) return;
      owners.splice(index, 1);
      if (owners.length === 0) endLock();
      else {
        try {
          applyBackgroundState();
        } catch (error) {
          owners.length = 0;
          endLock();
          throw error;
        }
      }
    },
    reset() {
      if (!owners.length) return;
      owners.length = 0;
      endLock();
    },
    refresh() {
      if (owners.length) applyBackgroundState();
    },
    top() {
      return owners[owners.length - 1] || null;
    },
    target() {
      const top = owners[owners.length - 1];
      if (top === 'modal') return $('#active-modal .modal');
      if (top === 'drawer') return $('#cart-drawer.open .drawer');
      if (top === 'mobile') return $('#mobile-nav.open .mobile-nav-panel');
      if (top === 'player') return $('#expanded-player.open .expanded-inner');
      return null;
    },
    isLocked() {
      return owners.length > 0;
    }
  };
})();

function storageGet(key, fallback=null) { try { const value=localStorage.getItem(key); return value===null?fallback:value; } catch { return fallback; } }
function storageSet(key,value) { try { localStorage.setItem(key,value); return true; } catch { return false; } }
function storageRemove(key) { try { localStorage.removeItem(key); return true; } catch { return false; } }
function safeTheme(value) { return ['dark','light','white-blue','blue-white'].includes(value)?value:'dark'; }
const THEME_OPTIONS=[{id:'dark',label:'WEMABEATZ Dark'},{id:'light',label:'White & Gold'},{id:'white-blue',label:'White & Blue'},{id:'blue-white',label:'Blue & White'}];
const qsa = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const state = {
  route: location.pathname,
  catalog: { beats: [], youtube: [], status: 'loading' },
  user: null,
  profile: null,
  isAdmin: false,
  cart: loadCart(),
  theme: safeTheme(storageGet('wb-theme','dark')),
  search: '',
  genre: 'All',
  listFilter: 'all',
  sort: 'newest',
  favourites: new Set(),
  likes: new Set(),
  notifications: [],
  currentPlayer: null,
  adminTab: 'overview',
  adminBeats: [],
  selectedBulkPack: null,
  pendingManualOrder: null,
  manualPaymentSettings: null,
  authCallbackError: null,
  pendingPasswordRecovery: false,
  accountSuspended: false,
  youtubeDraft: null,
  youtubeDraftError: null,
  businessCardFlipped: false
};
const selectedAdminFiles = new Map();
const activeTusUploads = new Map();
let adminUploadCancelRequested = false;

function loadCart() {
  try {
    const value=JSON.parse(storageGet('wb-cart','[]'));
    if(!Array.isArray(value))return [];
    return value.filter(item=>item&&typeof item==='object'&&typeof item.beat_id==='string'&&typeof item.title==='string'&&typeof item.license_id==='string'&&Number.isFinite(Number(item.price_cents))&&Number(item.price_cents)>=0).slice(0,50);
  } catch { return []; }
}
function saveCart() {
  storageSet('wb-cart', JSON.stringify(state.cart));
  const accepted = $('#cart-terms-accept');
  if (accepted) { accepted.checked = false; accepted.removeAttribute('aria-invalid'); }
  const error = $('#cart-terms-error');
  if (error) error.hidden = true;
  updateCartCount();
  updateCartDrawerState();
}
function cartSubtotalCents() {
  const packCode=storageGet('wb-cart-pack');
  const pack=packCode ? BULK_PACKS.find(item=>item.id===packCode) : null;
  if(pack) return Number(pack.price||0);
  return state.cart.reduce((sum,item)=>sum+Math.max(0,Number(item.price_cents)||0),0);
}
function updateCartTotals() {
  const packCode=storageGet('wb-cart-pack');
  const pack=packCode ? BULK_PACKS.find(item=>item.id===packCode) : null;
  const label=$('#cart-subtotal-label');
  const value=$('#cart-subtotal');
  if(label) label.textContent=pack ? 'Pack total' : 'Subtotal';
  if(value) value.textContent=money(cartSubtotalCents());
}
function updateCartCount() { const count=$('#cart-count'); if(count){count.textContent=String(state.cart.length);count.setAttribute('aria-label',`${state.cart.length} item${state.cart.length===1?'':'s'} in cart`);} }
function updateCartDrawerState() { const empty=state.cart.length===0; const items=$('#cart-items'); if(items) items.innerHTML=renderCartItems(); ['[data-action="checkout"]','[data-action="clear-cart"]'].forEach(sel=>{const b=$('#cart-drawer')?.querySelector(sel);if(b){b.disabled=empty;b.setAttribute('aria-disabled',String(empty));}}); updateCartTotals(); }
function applyTheme(theme) { state.theme=safeTheme(theme); document.documentElement.dataset.theme=state.theme; storageSet('wb-theme',state.theme); }
function genreCounts() {
  const counts = new Map();
  currentCatalogue().forEach(track => {
    const label = String(track.genre || '').trim();
    if (!label) return;
    const key = label.toLocaleLowerCase();
    if (counts.has(key)) counts.get(key).count += 1;
    else counts.set(key, { label, count: 1 });
  });
  return [...counts.values()].sort((a, b) => {
    const aOrder = BEAT_GENRES.findIndex(value => value.toLocaleLowerCase() === a.label.toLocaleLowerCase());
    const bOrder = BEAT_GENRES.findIndex(value => value.toLocaleLowerCase() === b.label.toLocaleLowerCase());
    if (aOrder >= 0 && bOrder >= 0) return aOrder - bOrder;
    if (aOrder >= 0) return -1;
    if (bOrder >= 0) return 1;
    return a.label.localeCompare(b.label);
  });
}
function availableGenres() { return genreCounts().map(item => item.label); }
function genreFilterMarkup() {
  const genres = genreCounts();
  const total = genres.reduce((sum, item) => sum + item.count, 0);
  return '<div class="feed-tabs genre-filter" style="margin-bottom:12px">' +
    '<button type="button" class="chip ' + (state.genre === 'All' ? 'active' : '') + '" data-action="genre" data-genre="All">All Beats (' + total + ')</button>' +
    genres.map(item => '<button type="button" class="chip ' + (state.genre.toLocaleLowerCase() === item.label.toLocaleLowerCase() ? 'active' : '') + '" data-action="genre" data-genre="' + esc(item.label) + '">' + esc(item.label) + ' (' + item.count + ')</button>').join('') +
    '</div>';
}
applyTheme(state.theme);

const navItems = [
  ['Home', '/'], ['Discover', '/discover'], ['Beat Store', '/store'], ['Bulk Deals', '/bulk'],
  ['About', '/about'], ['Placements', '/placements'], ['Services', '/services'], ['Contact', '/contact']
];
const links = {
  whatsapp: `https://wa.me/${CONFIG.contacts.whatsappNumber.replace(/\D/g, '')}?text=${encodeURIComponent('Hi WemaBeatz, I would like to enquire about your beats and services.')}`,
  call: `tel:${CONFIG.contacts.callNumber}`,
  email: `mailto:${CONFIG.contacts.email}?subject=${encodeURIComponent('WEMABEATZ enquiry')}`,
  youtube: 'https://www.youtube.com/@Prod.Wemabeatz263',
  beatstars: CONFIG.contacts.beatstars,
  tiktok: CONFIG.contacts.tiktok,
  instagram: CONFIG.contacts.instagram,
  paypal: CONFIG.contacts.paypal,
  ecocashDial: 'tel:*151%23'
};

function icon(name, size = 18) {
  const paths = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>',
    cart: '<path d="M3 4h2l2.2 11h10.6l2-8H6"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    palette: '<circle cx="12" cy="12" r="9"/><path d="M7 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4m4-5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m-3 7h1a2 2 0 0 0 0-4h-1a2 2 0 0 0-2 2 2 2 0 0 0 2 2Z"/>',
    play: '<path d="m8 5 11 7-11 7z"/>', pause: '<path d="M8 5h3v14H8zm6 0h3v14h-3z"/>',
    prev: '<path d="M6 5v14M19 5 8 12l11 7z"/>', next: '<path d="M18 5v14M5 5l11 7-11 7z"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>', external: '<path d="M14 4h6v6m0-6-9 9"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
    heart: '<path d="M20.8 8.8c0 5.2-8.8 10.2-8.8 10.2S3.2 14 3.2 8.8A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.6Z"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    shield: '<path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z"/><path d="m8.5 12 2.2 2.2 4.8-4.8"/>',
    headphones: '<path d="M3 13v-1a9 9 0 0 1 18 0v1M3 13h4v7H5a2 2 0 0 1-2-2zm18 0h-4v7h2a2 2 0 0 0 2-2z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    phone: '<path d="M7 3h4l2 5-3 2a14 14 0 0 0 4 4l2-3 5 2v4a2 2 0 0 1-2 2C10 19 5 14 5 5a2 2 0 0 1 2-2Z"/>',
    zap: '<path d="m13 2-3 9h7l-6 11 2-9H6z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4L7.7 15a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8H14l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1-.1 1.8Z"/>',
    menuDots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.zap}</svg>`;
}

function socialIcon(name) {
  const assets = {
    youtube: '/assets/icons/youtube.svg',
    instagram: '/assets/icons/instagram.svg',
    tiktok: '/assets/icons/tiktok.svg',
    whatsapp: '/assets/icons/whatsapp.svg',
    paypal: '/assets/icons/paypal.svg'
  };
  const source = assets[name];
  if (!source) return icon('external', 22);
  const label = ({youtube:'YouTube',instagram:'Instagram',tiktok:'TikTok',whatsapp:'WhatsApp',paypal:'PayPal'})[name] || name;
  return `<img class="social-svg social-svg-${esc(name)}" src="${source}" alt="${esc(label)}" width="24" height="24" decoding="async">`;
}

function header() {
  const active = state.route;
  const unreadNotifications = Array.isArray(state.notifications) ? state.notifications.filter(item => !item.read_at && !item.read && !item.is_read).length : 0;
  return `<header class="site-header"><div class="container nav-wrap">
    <a class="brand" href="/" data-link aria-label="WEMABEATZ home"><img src="/assets/brand-logo.webp" alt="WEMABEATZ logo"><span class="brand-copy"><strong>WEMABEATZ</strong><span>BEATS THAT HIT DIFFERENT</span></span></a>
    <nav class="nav-links" aria-label="Main navigation">${[...navItems, ...(state.user && state.isAdmin ? [['Admin Studio','/admin']] : [])].map(([label, href]) => `<a href="${href}" data-link class="${active === href || (href !== '/' && active.startsWith(href)) ? 'active' : ''}">${label}</a>`).join('')}</nav>
    <div class="nav-actions">
      <button type="button" class="icon-btn search-top" data-action="focus-search" aria-label="Search beats">${icon('search')}</button>
      <div class="theme-wrap"><button type="button" class="icon-btn" data-action="theme-menu" aria-label="Choose theme" aria-haspopup="true" aria-expanded="false">${icon('palette')}</button><div id="theme-menu" class="panel hidden theme-menu" role="menu" aria-label="Website themes">${THEME_OPTIONS.map(theme=>`<button type="button" role="menuitemradio" aria-checked="${state.theme===theme.id}" class="chip ${state.theme===theme.id?'active':''}" data-action="set-theme" data-theme="${theme.id}">${theme.label}</button>`).join('')}</div></div>
      <button type="button" class="icon-btn notification-btn" data-action="notifications" aria-label="${unreadNotifications ? `Notifications, ${unreadNotifications} unread` : 'Notifications'}">${icon('bell')}${unreadNotifications > 0 ? `<span class="pill-count notification-count">${unreadNotifications > 9 ? '9+' : unreadNotifications}</span>` : ''}</button>
      <button type="button" class="icon-btn cart-btn" data-action="cart" aria-label="Open cart"><span class="header-action-icon">${icon('cart')}</span><span class="pill-count cart-count" id="cart-count">${state.cart.length}</span></button>
      ${state.user && state.isAdmin ? `<a class="btn btn-sm btn-admin-studio" href="/admin" data-link>Admin Studio</a>` : ''}
      ${state.user ? `<a class="btn btn-sm btn-ghost login-btn" href="/account" data-link>My Account</a>` : `<button type="button" class="btn btn-sm btn-primary login-btn" data-action="auth">Sign In</button>`}
      <button type="button" class="icon-btn mobile-menu-btn" data-action="mobile-menu" aria-label="Open menu" aria-controls="mobile-nav" aria-expanded="false">${icon('menu')}</button>
    </div>
  </div></header>`;
}

function footer() {
  return `<footer class="site-footer"><div class="container"><div class="footer-grid">
    <div class="footer-brand"><img src="/assets/brand-logo.webp" alt="WEMABEATZ logo"><strong style="letter-spacing:.14em">WEMABEATZ</strong><p>Connecting Zimbabwean creativity with Jamaican energy through modern Traphall production. Born and bred in Mhangura. Producing since 2019.</p><div class="footer-social-links"><a class="icon-btn" href="https://www.youtube.com/@Prod.Wemabeatz263" target="_blank" rel="noopener noreferrer" aria-label="YouTube">${socialIcon('youtube')}</a><a class="icon-btn" href="${links.instagram}" target="_blank" rel="noopener noreferrer" aria-label="Instagram">${socialIcon('instagram')}</a><a class="icon-btn" href="${links.tiktok}" target="_blank" rel="noopener noreferrer" aria-label="TikTok">${socialIcon('tiktok')}</a><a class="icon-btn" href="${links.whatsapp}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp">${socialIcon('whatsapp')}</a></div><nav class="footer-official-links" aria-label="Official social profiles"><a href="https://www.youtube.com/@Prod.Wemabeatz263" target="_blank" rel="noopener noreferrer">YouTube</a><a href="${links.instagram}" target="_blank" rel="noopener noreferrer">Instagram</a><a href="${links.tiktok}" target="_blank" rel="noopener noreferrer">TikTok</a><a href="${links.beatstars}" target="_blank" rel="noopener noreferrer">BeatStars</a><a href="mailto:wemabeatz263@gmail.com">Email support</a></nav></div>
    <div class="footer-col"><h4>Explore</h4><div class="footer-links"><a href="/" data-link>Home</a><a href="/discover" data-link>Discover</a><a href="/store" data-link>Beat Store</a><a href="/bulk" data-link>Bulk Beat Deals</a><a href="/about" data-link>About WemaBeatz</a><a href="/placements" data-link>Placements</a><a href="/services" data-link>Services</a></div></div>
    <div class="footer-col"><h4>Work with Wema</h4><div class="footer-links"><a href="/collab" data-link>Collaborate</a><a href="/contact" data-link>Contact</a><a href="/terms" data-link>Terms & Conditions</a><a href="/royalties" data-link>Licensing & Royalties</a><a href="${links.email}">Email support</a><a href="${links.whatsapp}" target="_blank" rel="noopener noreferrer">WhatsApp support</a></div></div>
  </div><div class="footer-bottom"><span>© ${new Date().getFullYear()} WEMABEATZ · Prod. WemaBeatz · Mhangura, Zimbabwe</span><span>REAL SOUND. REAL CULTURE. REAL IMPACT.</span></div></div></footer>`;
}

function shell(content) {
  const playerRoot = $('#player-root');
  if (playerRoot && !playerRoot.dataset.initialized) {
    playerRoot.innerHTML = playerMarkup();
    playerRoot.dataset.initialized = 'true';
  }
  $('#app').innerHTML = `${header()}<main id="main-content">${content}</main>${footer()}${mobileMenuMarkup()}${drawerMarkup()}`;
  ModalLockManager.refresh();
  updateCartCount();
  observeReveals();
  updatePlayerUI(state.currentPlayer || getCurrentTrack());
}

function pageHeading(label, title, description) {
  return `<section class="page-hero"><div class="container page-heading"><span class="eyebrow">${esc(label)}</span><h1>${title}</h1><p>${description}</p></div></section>`;
}

function currentCatalogue() {
  const manual = state.catalog.beats || [];
  const imports = state.catalog.youtube || [];
  const videoById = new Map(imports.map(video => [video.video_id, video]));
  const linkedManual = manual.map(beat => {
    const video = beat.youtube_video_id ? videoById.get(beat.youtube_video_id) : null;
    return {
      ...beat,
      source: 'manual',
      view_count: Number(video?.view_count ?? beat.view_count ?? 0),
      youtube_like_count: Number(video?.like_count ?? 0),
      youtube_trending_score: Number(video?.trending_score ?? 0),
      trending_score: Number(video?.trending_score ?? beat.trending_score ?? 0)
    };
  });
  const videos = imports.map(v => ({
    id: `yt-${v.video_id}`, youtube_video_id: v.video_id, title: v.title, producer: 'Prod. WemaBeatz',
    cover_url: v.thumbnail_url || '/assets/brand-logo.webp', genre: v.genre || 'Traphall',
    published_at: v.published_at, view_count: Number(v.view_count || 0), like_count: Number(v.like_count || 0),
    trending_score: Number(v.trending_score || 0), source: 'youtube',
    description: v.description || 'Watch the official WEMABEATZ production on YouTube.'
  }));
  return [...linkedManual, ...videos.filter(v => !manual.some(b => b.youtube_video_id === v.youtube_video_id))];
}

function formatBpm(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw || /^(?:null|undefined|nan)$/i.test(raw)) return null;
  const bpm = Number(raw);
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 240) return null;
  return bpm + ' BPM';
}

function formatMusicalKey(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^([A-G](?:#|b)?)\s*(major|maj|minor|min|m)?$/i);
  if (!match) return raw.replace(/\s+/g, ' ');
  const root = match[1];
  const mode = String(match[2] || '').toLowerCase();
  if (mode === 'minor' || mode === 'min' || mode === 'm') return root + 'm';
  if (mode === 'major' || mode === 'maj') return root;
  return raw;
}

function trackCard(track,index=0) {
  const activeTrack = getCurrentTrack();
  const isActiveTrack = Boolean(activeTrack && String(activeTrack.id) === String(track.id));
  const activeIsPlaying = isActiveTrack && Boolean(activeTrack.playing);
  const videoOnly = track.source === 'youtube' && !track.beat_id;
  const canBuyBasic = !videoOnly && (track.licenses || []).some(license => license.code === 'basic');
  const cover = track.cover_url || track.thumbnail_url || '/assets/brand-logo.webp';
  const price = track.min_price_cents ?? track.price_cents ?? null;
  const title = esc(track.title || 'Untitled beat');
  const productHref = videoOnly
    ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(track.youtube_video_id)
    : '/beat/' + encodeURIComponent(track.slug || track.id || slugify(track.title || 'beat'));
  const canEngage = !videoOnly && /^[0-9a-f-]{36}$/i.test(String(track.id || ''));
  const saved = canEngage && state.favourites.has(track.id);
  const liked = canEngage && state.likes.has(track.id);
  const popularity = Number(track.view_count || 0) + Number(track.play_count || 0);
  const priceLabel = price == null ? 'Quote' : 'From ' + money(price);
  const credit = track.featured_artist ? 'w/ ' + track.featured_artist : (track.producer || 'Prod. WemaBeatz');
  const details = [
    formatBpm(track.bpm),
    track.musical_key ? formatMusicalKey(track.musical_key) : null
  ].filter(Boolean).join(' · ') || 'Original production';
  return `<article class="track-card reveal" data-track-id="${esc(track.id)}">
    <div class="track-art">
      <a href="${productHref}" ${videoOnly ? 'target="_blank" rel="noopener noreferrer"' : 'data-link'} aria-label="Open ${title}">
        <img src="${esc(cover)}" alt="${title} cover artwork" loading="${index<4?'eager':'lazy'}" fetchpriority="${index<4?'high':'auto'}" decoding="async" width="480" height="270" data-fallback-src="/assets/brand-logo.webp">
      </a>
      <span class="track-label">${videoOnly ? 'YouTube preview' : canBuyBasic ? esc(track.genre || 'Instrumental') : 'Master pending'}</span>
      <button class="track-play ${activeIsPlaying?'is-playing':''}" data-action="play-track" data-track="${esc(track.id)}" aria-label="${activeIsPlaying?'Pause':'Play'} ${title}" aria-pressed="${activeIsPlaying}">${icon(activeIsPlaying?'pause':'play')}</button>
    </div>
    <div class="track-info">
      <h3><a href="${productHref}" ${videoOnly ? 'target="_blank" rel="noopener noreferrer"' : 'data-link'}>${title}</a></h3>
      <p>${esc(credit)}</p>
      <div class="track-meta"><span>${esc(details)}</span><span>${compact(popularity)} plays/views</span></div>
      <div class="track-foot">
        <span class="track-price">${videoOnly ? 'Official video' : canBuyBasic ? esc(priceLabel) : 'Preview only · master pending'}</span>
        ${videoOnly
          ? `<a class="btn btn-sm btn-primary" href="${productHref}" target="_blank" rel="noopener noreferrer">Watch video</a>`
          : canBuyBasic ? `<a class="btn btn-sm btn-primary" href="${productHref}" data-link>View licences</a>` : `<a class="btn btn-sm btn-ghost" href="${productHref}" data-link>View preview</a>`}
      </div>
      ${canEngage ? `<div class="track-foot"><button class="text-link" data-action="favorite-track" data-track="${esc(track.id)}" aria-pressed="${saved}">${icon('star',13)} ${saved ? 'Saved' : 'Save'}</button><button class="text-link" data-action="like-track" data-track="${esc(track.id)}" aria-pressed="${liked}">${icon('heart',13)} ${compact(track.like_count || 0)}</button></div>` : ''}
    </div>
  </article>`;
}
function gridOrEmpty(list, emptyTitle = 'No releases yet', emptyText = 'New WEMABEATZ releases will appear here as soon as they are published.') {
  if (state.catalog.status === 'loading') return `<div class="music-grid">${[1,2,3,4].map(() => '<div class="skeleton"></div>').join('')}</div>`;
  if (!Array.isArray(list) || !list.length) return `<div class="track-empty" role="status"><strong>${esc(emptyTitle)}</strong><p>${esc(emptyText)}</p><div class="hero-ctas empty-state-actions">${state.route === '/store' ? '<button type="button" class="btn btn-sm btn-primary" data-action="reset-store-filters">Reset filters</button>' : ''}<a class="btn btn-sm btn-ghost" href="${links.youtube}" target="_blank" rel="noopener noreferrer">Visit YouTube channel ${icon('external',13)}</a><a class="btn btn-sm btn-primary" href="/contact" data-link>Ask about a beat</a></div></div>`;
  return `<div class="music-grid">${list.map(trackCard).join('')}</div>`;
}

function homePage() {
  const all=currentCatalogue();
  const published=all.filter(track=>track.status==='published' || track.source==='youtube');
  const featured=published.filter(track=>track.featured||track.is_featured);
  const popularity=track=>Number(track.trending_score||0)*1000000+Number(track.view_count||0)+Number(track.play_count||0)*10+Number(track.like_count||0);
  const top=[...(featured.length?featured:published)].sort((a,b)=>popularity(b)-popularity(a)).slice(0,4);
  const topIds=new Set(top.map(track=>String(track.id)));
  const latest=[...published]
    .filter(track=>!topIds.has(String(track.id)))
    .sort((a,b)=>new Date(b.published_at||b.created_at||0)-new Date(a.published_at||a.created_at||0))
    .slice(0,4);
  const shownIds=new Set([...topIds,...latest.map(track=>String(track.id))]);
  const trending=[...published]
    .filter(track=>!shownIds.has(String(track.id)) && (Number(track.trending_score||0)>0||Number(track.view_count||0)>0||Number(track.play_count||0)>0))
    .sort((a,b)=>popularity(b)-popularity(a))
    .slice(0,4);
  const releaseSections=`
    ${top.length?`<section class="section"><div class="container"><div class="section-head"><div><span class="eyebrow">Selected productions</span><h2>Top beats.</h2><p>Preview a production and choose the licence that fits your release.</p></div><a class="text-link" href="/store" data-link>View full store ${icon('arrow',14)}</a></div><div class="music-grid">${top.map(trackCard).join('')}</div></div></section>`:''}
    ${latest.length?`<section class="section"><div class="container"><div class="section-head"><div><span class="eyebrow">Fresh from the studio</span><h2>New releases.</h2></div><a class="text-link" href="/discover" data-link>Discover releases ${icon('arrow',14)}</a></div><div class="music-grid">${latest.map(trackCard).join('')}</div></div></section>`:''}
    ${trending.length?`<section class="section-tight"><div class="container"><div class="section-head"><div><span class="eyebrow">Listener favourites</span><h2>Trending now.</h2></div></div><div class="music-grid">${trending.map(trackCard).join('')}</div></div></section>`:''}
  `;
  const latestVideo=state.catalog.youtube[0];
  const latestBeat=latestVideo ? all.find(track=>String(track.youtube_video_id||'')===String(latestVideo.video_id||'')) : null;
  const latestVideoTitle=latestBeat?.title || latestVideo?.title || 'Latest WEMABEATZ upload';
  const channelPreview=latestVideo
    ? (()=>{const videoUrl=`https://www.youtube.com/watch?v=${encodeURIComponent(latestVideo.video_id)}`;return `<a class="youtube-preview-card" href="${esc(videoUrl)}" target="_blank" rel="noopener noreferrer"><img src="${esc(latestVideo.thumbnail_url||'/assets/brand-logo.webp')}" alt="${esc(latestVideoTitle)}" loading="eager" fetchpriority="high" decoding="async"><span class="youtube-preview-overlay"><strong>${esc(latestVideoTitle)}</strong><span>Watch on YouTube ${icon('external',14)}</span></span></a>`;})()
    : `<a class="youtube-preview-fallback" href="${links.youtube}" target="_blank" rel="noopener noreferrer"><span class="youtube-fallback-icon">${socialIcon('youtube')}</span><strong>WEMABEATZ on YouTube</strong><span>Browse official instrumentals, releases and channel uploads.</span><em>Open official channel ${icon('arrow',14)}</em></a>`;
  return `<section class="hero"><div class="container"><div class="hero-content"><span class="hero-kicker">${icon('zap',13)} Zimbabwean creativity · Jamaican energy</span><h1>BEATS THAT <span>HIT DIFFERENT.</span></h1><p class="hero-sub">Original Traphall, Trap and Dancehall instrumentals built to move records. From Mhangura, Zimbabwe to the world.</p><div class="hero-ctas"><a class="btn btn-primary" href="/store" data-link>${icon('headphones')} Explore the beat store</a><a class="btn btn-ghost" href="${links.youtube}" target="_blank" rel="noopener noreferrer">${socialIcon('youtube')} Watch on YouTube</a><a class="btn btn-ghost" href="/collab" data-link>Collaborate ${icon('arrow')}</a></div><div class="hero-meta"><div><strong>2019</strong><span>Producing since</span></div><div><strong>Zimbabwe 🇿🇼</strong><span>Born and bred</span></div><div><strong>Traphall</strong><span>Signature sound</span></div></div></div></div></section>
    ${releaseSections}
    <section class="section-tight"><div class="container panel youtube-banner"><div><span class="eyebrow">The official channel</span><h3>Watch WEMABEATZ on YouTube.</h3><p class="muted">Browse official Traphall, Trap and Dancehall instrumentals and releases on the WEMABEATZ channel.</p><a class="btn btn-primary" href="${links.youtube}" target="_blank" rel="noopener noreferrer">Open YouTube channel ${icon('external',14)}</a></div><div class="youtube-frame">${channelPreview}</div></div></section>
    <section class="section-tight"><div class="container content-grid"><div><span class="eyebrow">The producer</span><h2 style="font-size:clamp(34px,5vw,56px);line-height:1.02;letter-spacing:-.05em">Born in Mhangura.<br><span class="gold">Built for the world.</span></h2><p class="copy-block">Prod. WemaBeatz blends Trap energy with Dancehall bounce, creating a modern Traphall sound that connects Zimbabwean creativity with Jamaican energy.</p><div class="hero-ctas"><a class="btn btn-primary" href="/about" data-link>Meet WemaBeatz ${icon('arrow')}</a></div></div><div class="about-photo home-producer-photo"><img src="/assets/producer-street.webp" alt="Prod. WemaBeatz wearing WEMABEATZ apparel" width="1152" height="1536" loading="lazy"></div></div></section>
    <section class="section-tight"><div class="container panel" style="padding:28px;display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap"><div><span class="eyebrow">More beats. More value.</span><h2 style="font-size:32px;margin:9px 0">Build a project with bulk deals.</h2><p class="muted" style="margin:0">Choose a package for your next release.</p></div><a class="btn btn-primary" href="/bulk" data-link>Explore bulk packs ${icon('arrow')}</a></div></section>`;
}
function discoverPage() {
  const all=currentCatalogue();
  const fresh=[...all].sort((a,b)=>new Date(b.published_at||b.created_at||0)-new Date(a.published_at||a.created_at||0));
  const top=[...all].filter(track=>Number(track.view_count||0)>0).sort((a,b)=>Number(b.view_count||0)-Number(a.view_count||0));
  return `${pageHeading('Music feed','Discover the sound.','Browse the latest WEMABEATZ productions and official channel releases.')}
    <section class="section"><div class="container">
      ${fresh.length?`<div class="section-head"><div><span class="eyebrow">Latest uploads</span><h2>Fresh releases.</h2></div></div><div class="music-grid">${fresh.slice(0,12).map(trackCard).join('')}</div>`:`<div class="track-empty"><strong>No releases are listed yet.</strong><p>Visit the official WEMABEATZ channel or contact WemaBeatz about a specific production.</p><div class="hero-ctas empty-state-actions"><a class="btn btn-primary" href="${links.youtube}" target="_blank" rel="noopener noreferrer">Open YouTube channel ${icon('external',13)}</a><a class="btn btn-ghost" href="/contact" data-link>Contact WemaBeatz</a></div></div>`}
      ${top.length?`<div class="section-head" style="margin-top:55px"><div><span class="eyebrow">Most viewed</span><h2>Audience favourites.</h2></div></div><div class="music-grid">${top.slice(0,8).map(trackCard).join('')}</div>`:''}
    </div></section>`;
}
function storePage() {
  const all = currentCatalogue();
  let filtered = all.filter(x => state.genre === 'All' || String(x.genre || '').toLowerCase() === state.genre.toLowerCase());
  if (state.listFilter === 'favorites') filtered = filtered.filter(x => state.favourites.has(x.id));
  if (state.listFilter === 'liked') filtered = filtered.filter(x => state.likes.has(x.id));
  if (state.search.trim()) {
    const q = state.search.trim().toLowerCase();
    filtered = filtered.filter(x => [x.title,x.producer,x.featured_artist,x.genre,x.description].join(' ').toLowerCase().includes(q));
  }
  if (state.sort === 'newest') filtered.sort((a,b) => new Date(b.published_at || b.created_at || 0)-new Date(a.published_at || a.created_at || 0));
  if (state.sort === 'popular') filtered.sort((a,b) => (Number(b.trending_score || 0) + Number(b.view_count || 0) + Number(b.play_count || 0))-(Number(a.trending_score || 0) + Number(a.view_count || 0) + Number(a.play_count || 0)));
  if (state.sort === 'price-low') filtered.sort((a,b) => Number(a.min_price_cents ?? a.price_cents ?? 999999)-Number(b.min_price_cents ?? b.price_cents ?? 999999));
  if (state.sort === 'price-high') filtered.sort((a,b) => Number(b.min_price_cents ?? b.price_cents ?? 0)-Number(a.min_price_cents ?? a.price_cents ?? 0));
  return `${pageHeading('Official catalogue', 'Find your next sound.', 'Browse published beat products and official YouTube previews. Saleable beats show their active licence options.')}
    <section class="section"><div class="container"><div class="store-toolbar"><div class="search-field">${icon('search')}<input id="store-search" class="field" type="search" placeholder="Search beats, artists, genres…" value="${esc(state.search)}" autocomplete="off"></div><div class="sort-select-wrap"><label class="sr-only" for="store-sort">Sort beats</label><select id="store-sort" class="field toolbar-select" aria-label="Sort beats"><option value="newest" ${state.sort==='newest'?'selected':''}>Newest first</option><option value="popular" ${state.sort==='popular'?'selected':''}>Trending / most played</option><option value="price-low" ${state.sort==='price-low'?'selected':''}>Price: low to high</option><option value="price-high" ${state.sort==='price-high'?'selected':''}>Price: high to low</option></select><svg class="select-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div>
      ${genreFilterMarkup()}
      <div class="feed-tabs" style="margin-bottom:20px"><button class="chip ${state.listFilter==='all'?'active':''}" data-action="list-filter" data-filter="all">All releases</button><button class="chip ${state.listFilter==='favorites'?'active':''}" data-action="list-filter" data-filter="favorites">My favourites</button><button class="chip ${state.listFilter==='liked'?'active':''}" data-action="list-filter" data-filter="liked">Liked</button></div>
      ${state.listFilter!=='all'&&!state.user?'<div class="notice">Sign in to see your saved or liked beats.</div>':''}
      ${gridOrEmpty(filtered, 'No beats match this view', state.listFilter==='favorites'?'Save beats to build your favourites.':state.listFilter==='liked'?'Like a beat to find it here.':'There are no published beats in this view. Browse the official channel or contact Wema about a specific production.')}
    </div></section>`;
}

function bulkPage() {
  return `${pageHeading('More beats. More value.', 'Bulk beat deals.', 'Build a catalogue for singles, EPs, albums and label projects. Select the tracks you want and the package that fits your release plan.')}
    <section class="bulk-hero"><div class="container"><div class="bulk-sub">Choose your package</div><h2 class="bulk-title">MORE BEATS.<span>MORE VALUE.</span></h2><p class="bulk-sub">One investment · Multiple hits · Endless possibilities</p><div class="bulk-grid">${BULK_PACKS.map(p => `<article class="bulk-card ${p.popular?'popular':''}"><div class="bulk-label">${esc(p.name)}</div><div class="bulk-count">${p.beats}</div><div class="bulk-beats">BEATS</div><div class="bulk-price">${money(p.price)}</div><div class="bulk-per">${p.beats} selected beats · one package price</div><ul class="bulk-list">${p.features.map(f=>`<li>${esc(f)}</li>`).join('')}</ul><button class="btn btn-primary btn-block" data-action="select-bulk" data-pack="${p.id}">Choose ${esc(p.name)}</button></article>`).join('')}</div>
    <div class="bulk-bottom"><div class="bulk-note"><h3>Basic licence · $29.99</h3><p>MP3 lease · Commercial use within the agreement · Non-exclusive · Producer credit required.</p><h3>Premium licence · $49.99</h3><p>WAV + MP3 lease · Expanded permitted use · Non-exclusive · Producer credit required.</p></div><div class="bulk-note"><h3>Why buy bulk?</h3><p>Save against individual purchases, build a consistent sound across an EP or album, and choose the productions that fit your project. Stems are included only where supplied.</p><h3>Important</h3><p>Bulk packages are non-exclusive. Exclusive rights must be negotiated and purchased separately for each available beat. No resale or redistribution of standalone instrumentals.</p></div><div class="bulk-note"><h3>Need a custom selection?</h3><p>For labels, studios and larger projects, tell WemaBeatz what you are building and receive a tailored offer.</p><a class="btn btn-lime btn-block" href="${links.whatsapp}" target="_blank" rel="noopener noreferrer">DM to discuss a custom pack</a></div></div></div></section>`;
}

function aboutPage() {
  const placements = [
    ['ANTUWANG','Jamaica','E SIM'],
    ['J SYEE','Jamaica','DARK AND PSYCHO'],
    ['MADBOSS','Artist collaboration','Production credit'],
    ['1 LETHAL','Artist collaboration','Production credit']
  ];
  const servicesOffered = [
    'Custom beat production','Beat leasing','Exclusive rights','Artist collaborations',
    'Traphall production','Trap production','Dancehall production','Mixing assistance'
  ];
  return `${pageHeading('The producer','Prod. WemaBeatz.','Born and bred in Mhangura, Zimbabwe. Connecting Zimbabwean creativity with Jamaican energy through modern Traphall production.')}
    <section class="section"><div class="container">
      <div class="identity-intro panel">
        <span class="eyebrow">WEMABEATZ · SINCE 2019</span>
        <h2>Sound that sells.</h2>
        <h3>Connecting Zimbabwean creativity with Jamaican energy.</h3>
        <p>Modern Traphall production from Mhangura, Zimbabwe, created for artists and listeners worldwide.</p>
      </div>
      <div class="identity-columns">
        <article class="identity-card">
          <span class="eyebrow">About me</span><h3>A sound with roots. A global direction.</h3>
          <p>I'm Wema, professionally known as Prod. WemaBeatz. I've been crafting hard-hitting Traphall beats since 2019.</p>
          <p>I blend the energy of Trap with the bounce of Dancehall to create records that artists can make their own.</p>
        </article>
        <article class="identity-card">
          <span class="eyebrow">The mission</span><h3>From Mhangura to the world</h3>
          <p>Push Traphall globally and represent Zimbabwe on the world stage with original production built around strong drums, memorable melodies and space for an artist's voice.</p>
        </article>
      </div>
      <div class="section-head identity-subhead"><div><span class="eyebrow">The sound</span><h2>Production signature.</h2></div></div>
      <div class="sound-pills">${['Trap','Dancehall','Traphall','Hard-hitting drums','Modern Caribbean influence'].map(x=>`<span class="sound-pill">${esc(x)}</span>`).join('')}</div>
      <div class="section-head identity-subhead"><div><span class="eyebrow">Selected work</span><h2>Placements & collaborations.</h2></div></div>
      <div class="credits-grid">${placements.map(([artist,country,track])=>`<article class="credit-card">${`<span class="eyebrow">${esc(country || 'Artist collaboration')}</span>`}<h3>${esc(artist)}</h3><p>${esc(track)}</p></article>`).join('')}</div>
      <div class="section-head identity-subhead"><div><span class="eyebrow">Production services</span><h2>What we do.</h2></div></div>
      <div class="identity-services">${servicesOffered.map(item=>`<span class="identity-service">${icon('check',14)}${esc(item)}</span>`).join('')}</div>
      <div class="hero-ctas"><a class="btn btn-primary" href="/collab" data-link>Work with WemaBeatz ${icon('arrow')}</a><a class="btn btn-ghost" href="/store" data-link>Browse the beat store ${icon('headphones')}</a></div>
    </div></section>`;
}

function placementsPage() {
  const credits=[['ANTUWANG','Jamaica','E SIM','Featured production placement'],['J SYEE','Jamaica','DARK AND PSYCHO','Featured production placement'],['MADBOSS','Artist collaboration','Production credit','Artist collaboration'],['1 LETHAL','Artist collaboration','Production credit','Artist collaboration']];
  return `${pageHeading('Real sound. Real culture. Real impact.','Placements & work.','Artists, collaborations and productions connected through the WEMABEATZ sound.')}
    <section class="section"><div class="container"><div class="credits-grid">${credits.map(([artist,country,track,detail])=>`<article class="credit-card reveal">${country?`<span class="eyebrow">${esc(country)}</span>`:''}<h3>${esc(artist)}</h3><p>${esc(track)}</p><span class="small muted">${esc(detail)}</span></article>`).join('')}</div></div></section>`;
}

const services = [
  ['headphones','Custom Beat Production','Original instrumentals shaped around your sound, mood, references and release goals.','Custom quote','Request a beat','Custom Beat'],
  ['download','Beat Leasing','Choose a published production and review its available lease options and permissions before checkout.','Prices shown per beat','Browse beats','Beat Leasing'],
  ['shield','Exclusive Rights','Ask about exclusive ownership terms, availability and usage conditions for a production.','Quote on request','Discuss rights','Exclusive Rights'],
  ['user','Artist Collaborations','Work together on a record, a remake or a production idea from first concept to final direction.','Project-based','Collaborate','Artist Collaboration'],
  ['zap','Traphall Production','Trap energy with Dancehall bounce, built around modern Caribbean-influenced rhythms.','Custom quote','Request production','Traphall Production'],
  ['globe','Trap Production','Hard-hitting drums, bass and melodic direction tailored to your vocal and artistic style.','Custom quote','Request production','Trap Production'],
  ['headphones','Dancehall Production','Rhythmic, modern Dancehall instrumentals with space for your melodies and performance.','Custom quote','Request production','Dancehall Production'],
  ['settings','Mixing Assistance','Get help refining balance, clarity and the overall presentation of your track.','Quote on request','Request assistance','Mixing Assistance']
];
function servicesPage() {
  return `${pageHeading('Industry-ready production', 'Services.', 'Production services for artists, songwriters, studios and labels. Tell us about your project to receive a quote.')}
    <section class="section"><div class="container"><div class="service-grid">${services.map(([ic,title,desc,price,cta,req])=>`<article class="service-card reveal"><div class="service-icon">${icon(ic,20)}</div><h3>${esc(title)}</h3><p>${esc(desc)}</p><div class="service-foot"><span class="quote">${esc(price)}</span><a class="btn btn-sm btn-primary" href="${title==='Beat Leasing'?'/store':`/collab?service=${encodeURIComponent(req)}`}" data-link> ${esc(cta)} ${icon('arrow',12)}</a></div></article>`).join('')}</div></div></section>`;
}

function contactPage() {
  const params = new URLSearchParams(location.search);
  const subject = String(params.get('subject') || '').trim().slice(0, 160);
  const subjectMarkup = subject ? '<div class="notice"><strong>Enquiry topic:</strong> ' + esc(subject) + '</div>' : '';
  const contactEmail = 'mailto:' + CONFIG.contacts.email + '?subject=' + encodeURIComponent(subject || 'WEMABEATZ enquiry');
  const items = [
    ['whatsapp','WhatsApp · +263 71 305 7303',links.whatsapp,'Messages and beat enquiries','whatsapp'],
    ['phone','Call · +263 78 476 2920',links.call,'Direct voice calls and EcoCash contact number','phone'],
    ['mail','Email WemaBeatz',links.email,'Send a direct email','mail'],
    ['youtube','YouTube',links.youtube,'Official channel','youtube'],
    ['external','BeatStars Store',links.beatstars,'Browse the BeatStars store','external'],
    ['tiktok','TikTok',links.tiktok,'Follow on TikTok','tiktok'],
    ['instagram','Instagram',links.instagram,'Follow on Instagram','instagram'],
    ['paypal','PayPal',links.paypal,'PayPal profile','paypal']
  ];
  return `${pageHeading('Let’s work', 'Connect with Wema.', 'For beats, custom production, licensing, collaborations and support, use the direct contact links below.')}
    <section class="section"><div class="container"><div class="contact-grid">${subjectMarkup}${items.map(([name,label,url,caption,brand])=>`<a class="contact-card reveal" href="${esc(name === 'mail' ? contactEmail : url)}" ${url.startsWith('http')?'target="_blank" rel="noopener noreferrer"':''}><span class="contact-icon">${brand==='external'?icon('external',25):socialIcon(brand)}</span><span><strong>${esc(label)}</strong><span>${esc(caption)}</span></span>${icon('arrow',15)}</a>`).join('')}</div>
    <div class="content-grid" style="margin-top:28px"><div class="panel" style="padding:24px"><img class="ecocash-logo" src="https://upload.wikimedia.org/wikipedia/commons/5/54/EcoCash.png" alt="EcoCash official logo" width="120" height="120" decoding="async" decoding="async"><small class="ecocash-logo-credit">Logo by EcoCash Holdings · <a href="https://commons.wikimedia.org/wiki/File:EcoCash.png" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0 source</a></small><h3 style="font-size:21px;margin:10px 0">EcoCash · +263 78 476 2920</h3><p class="muted small">EcoCash and direct calls use the same number: +263 78 476 2920. WhatsApp is a separate number: +263 71 305 7303. You can open the EcoCash USSD menu from your phone. A mobile number by itself does not create an automatic debit request or pre-fill an amount; the customer must confirm the actual transaction. Pay via EcoCash USSD or PayPal. Instant online checkout is coming soon.</p><div class="hero-ctas"><a class="btn btn-primary" href="${links.ecocashDial}">Open EcoCash USSD ${icon('phone',13)}</a><button class="btn btn-ghost" data-action="copy" data-copy="${CONFIG.contacts.ecocashNumber}">Copy EcoCash number</button></div></div><div class="panel" style="padding:24px"><span class="eyebrow">Need assistance?</span><h3 style="font-size:21px;margin:10px 0">Talk to the producer.</h3><p class="muted small">WhatsApp support is available for order questions, custom beat enquiries and licence clarification.</p><a class="btn btn-primary btn-block" href="${links.whatsapp}" target="_blank" rel="noopener noreferrer">Message WemaBeatz ${icon('arrow',13)}</a><p class="small muted" style="margin:14px 0 0">Support email: ${esc(CONFIG.contacts.email)}</p></div></div></div></section>`;
}

function collabPage() {
  const params = new URLSearchParams(location.search);
  const selected = params.get('service') || '';
  const requestTypes = ['Collaboration','Remake','Custom Beat','Beat Leasing','Exclusive Rights','Traphall Production','Trap Production','Dancehall Production','Mixing Assistance','Other'];
  const selectedType = requestTypes.includes(selected) ? selected : 'Collaboration';
  const options = requestTypes.map(value =>
    '<option value="' + esc(value) + '" ' + (selectedType === value ? 'selected' : '') + '>' + esc(value) + '</option>'
  ).join('');
  return pageHeading('Start a project', 'Let’s create something.', 'Send a collaboration, remake, custom beat, production or mixing request. The team will respond using the contact details you provide.') +
    '<section class="section"><div class="container content-grid"><div><span class="eyebrow">Work with WemaBeatz</span><h2 style="font-size:38px;line-height:1.06;letter-spacing:-.05em">Your idea.<br><span class="gold">Our next record.</span></h2><p class="copy-block">Share the sound you are aiming for, the artists involved, reference tracks and your release timeline. Include at least 20 characters of detail so the enquiry can be reviewed properly.</p><div class="notice"><strong>Response note:</strong> We typically reply within 24–48 hours using the contact details you provide.</div></div>' +
    '<form id="collab-form" class="form-card" novalidate><div class="form-grid">' +
    '<div class="form-field"><label for="collab-name">Your name *</label><input id="collab-name" name="name" required minlength="2" maxlength="100" autocomplete="name" aria-describedby="collab-error-name"><p class="field-error" id="collab-error-name" data-collab-error="name" hidden></p></div>' +
    '<div class="form-field"><label for="collab-email">Email *</label><input id="collab-email" name="email" type="email" required maxlength="200" autocomplete="email" aria-describedby="collab-error-email"><p class="field-error" id="collab-error-email" data-collab-error="email" hidden></p></div>' +
    '<div class="form-field"><label for="collab-country">Country</label><input id="collab-country" name="country" maxlength="80" autocomplete="country-name" aria-describedby="collab-error-country"><p class="field-error" id="collab-error-country" data-collab-error="country" hidden></p></div>' +
    '<div class="form-field"><label for="collab-type">Request type *</label><select id="collab-type" name="request_type" required aria-describedby="collab-error-request_type">' + options + '</select><p class="field-error" id="collab-error-request_type" data-collab-error="request_type" hidden></p></div>' +
    '<div class="form-field full"><label for="collab-details">Project details *</label><textarea id="collab-details" name="details" required minlength="20" maxlength="4000" placeholder="Tell us about the sound, reference tracks, artists and timeline…" aria-describedby="collab-error-details"></textarea><p class="field-error" id="collab-error-details" data-collab-error="details" hidden></p></div>' +
    '<div class="form-field full consent-field"><label class="checkbox-row"><input id="collab-consent" name="consent" type="checkbox" value="yes" required aria-describedby="collab-error-consent"> <span>I agree that WEMABEATZ may use these details to respond to my enquiry.</span></label><p class="field-error" id="collab-error-consent" data-collab-error="consent" hidden></p></div>' +
    '<div class="form-field full"><button class="btn btn-primary btn-block" type="submit">Submit project enquiry ' + icon('arrow',14) + '</button><p class="form-help" id="collab-status" role="status" aria-live="polite">Required fields must be completed. Project details need at least 20 characters and consent is required.</p></div>' +
    '</div></form></div></section>';
}


function termsPage() {
  /* Internal legal review: obtain Zimbabwe-qualified review of governing law, consumer/refund wording, copyright assignments and royalty provisions before treating this template as a final legal instrument. */
  return `${pageHeading('Read before purchasing', 'Terms & conditions.', 'These terms explain how WEMABEATZ handles site access, beat previews, licences, purchases, refunds, customer data and intellectual property.')}
  <section class="section"><div class="container panel terms-copy" style="padding:clamp(20px,4vw,44px)">
    <h2>WEMABEATZ — Website and Beat Licensing Terms</h2><p><strong>Effective version:</strong> ${CONFIG.termsVersion} · <strong>Producer:</strong> Prod. WemaBeatz · Mhangura, Zimbabwe.</p>
    <h3>1. Website and services</h3><p>WEMABEATZ provides music production services, original instrumental previews, non-exclusive beat licences, custom production enquiries and other services described on this website. A listing is an invitation to review the available licence, not a grant of rights by itself.</p>
    <h3>2. Preview audio and YouTube imports</h3><p>Public YouTube videos may appear in the discovery feed for preview and discovery. A YouTube listing is not automatically a saleable product and does not contain a downloadable master. A downloadable product is available only after WEMABEATZ publishes the beat listing, defines a licence and supplies the authorised files.</p>
    <h3>3. Non-exclusive licences</h3><p>Basic and Premium licences are non-exclusive unless the signed order document explicitly states otherwise. A non-exclusive licence permits only the uses written in the purchased licence snapshot. It does not transfer ownership of the underlying instrumental composition or producer master. Other customers may license the same beat.</p>
    <h3>4. Basic licence</h3><p>The default Basic licence is an MP3 lease, commercial use within its written scope and producer credit where required. It does not permit resale, redistribution, transfer of the instrumental as a standalone file, sublicensing, unauthorised samples or claiming ownership of the producer's underlying composition.</p>
    <h3>5. Premium licence</h3><p>The default Premium licence includes WAV and MP3 delivery where both files are supplied, expanded permitted use as stated in the order, commercial use and producer credit where required. Stems are included only when expressly listed for that beat and order.</p>
    <h3>6. Exclusive rights</h3><p>Exclusive rights are subject to individual availability, written negotiation and a separate agreement. A beat is not exclusive merely because a customer requests exclusivity or submits payment evidence. Once an exclusive transaction is verified and the signed exclusive agreement is issued, the beat is removed from future exclusive offers. Any prior non-exclusive licences remain subject to their existing terms unless a separate written agreement says otherwise.</p>
    <h3>7. Copyright and royalties</h3><p>Unless the relevant signed agreement explicitly assigns or licenses a particular right, the producer retains ownership of the underlying beat composition and production materials. The customer's rights in a new sound recording, publishing interests, collecting-society registrations, producer royalty points and revenue splits must be defined in the specific signed agreement. No percentage or royalty split is implied by purchasing a Basic or Premium licence. Do not register another party's work as solely yours where the contract or applicable law requires credit or shared interests.</p>
    <h3>8. Payments and order confirmation</h3><p>An order remains pending until the payment provider or an authorised administrator confirms receipt. Browser redirects, screenshots and customer statements are not payment confirmation. A receipt ticket and licence record are issued only after the platform records a verified paid order. Manual payment proofs remain pending until reviewed.</p>
    <h3>9. Delivery and downloads</h3><p>Purchased master files are provided through authenticated, time-limited download access. Customers must keep the purchase ticket and licence agreement. A ticket proves the recorded transaction; the attached licence defines the permitted use.</p>
    <h3>10. No redistribution or resale</h3><p>Customers may not resell, share, publish or distribute the beat file, stems or other production assets as standalone products or make them available to third parties for extraction. A new song made using a licensed beat may be distributed only within the exact licence terms.</p>
    <h3>11. Refunds, chargebacks and disputes</h3><p>Digital audio files and licences may be non-returnable once delivered, subject to mandatory consumer rights and the laws that apply. Contact support promptly if a payment is duplicated, an order is incorrect or delivery fails. WEMABEATZ may suspend download access while a genuine payment dispute, chargeback or suspected fraud is investigated.</p>
    <h3>12. Customer accounts and security</h3><p>Customers are responsible for keeping login credentials secure and providing accurate contact information. Customers must not attempt to access another account, bypass download controls, interfere with the site or submit malicious files or content.</p>
    <h3 id="privacy">13. Privacy</h3><p>Account information, order details, payment references and support messages are used to operate the store, verify transactions, provide downloads, maintain licences and respond to support requests. Payment card and wallet PIN credentials are not collected by WEMABEATZ. Provider privacy policies also apply to external payment and identity services.</p>
    <h3>14. Limitation and changes</h3><p>Service availability may be affected by third-party providers, hosting, network conditions or maintenance. WEMABEATZ will not remove a customer's already-issued licence terms by changing the public template; each paid licence retains its accepted version. Updated website terms apply to future interactions after publication.</p>
    <h3>15. Contact and governing law</h3><p>For questions about a beat, licence or purchase, contact ${esc(CONFIG.contacts.email)} or WhatsApp support. Applicable law, jurisdiction and any special royalty or assignment terms are set out in the signed beat-specific agreement.</p>
  </div></section>`;
}

function royaltiesPage() {
  const templates=state.catalog?.license_templates || [];
  const basic=templates.find(item=>item.code==='basic');
  const premium=templates.find(item=>item.code==='premium');
  const templateCard=(item,fallbackName,fallbackPrice,fallbackDesc,iconName)=> {
    const name=item?.name || fallbackName;
    const price=item?.price_cents ?? fallbackPrice;
    const description=item?.description || fallbackDesc;
    const terms=item?.terms || 'The exact rights and restrictions are recorded in the signed licence agreement.';
    return `<article class="service-card"><div class="service-icon">${icon(iconName,20)}</div><h3>${esc(name)} · ${money(price)}</h3><p>${esc(description)}</p><details class="license-terms"><summary>Read the full licence terms</summary><p>${esc(terms)}</p><p class="small muted"><strong>Numeric stream, video and distribution caps:</strong> Not specified in the current licence template. Any additional limit must be written into the signed beat-specific agreement.</p></details><div class="service-foot"><span class="quote">Non-exclusive</span><a class="text-link" href="/store" data-link>Browse beats ${icon('arrow',13)}</a></div></article>`;
  };
  return `${pageHeading('Rights, royalties and ownership', 'Know your licence.', 'Every paid beat order receives a versioned licence record. Review the database-backed rights and restrictions before accepting an order.')}
    <section class="section"><div class="container service-grid royalties-grid">${templateCard(basic,'Basic Licence',2999,'MP3 non-exclusive lease','file')}${templateCard(premium,'Premium Licence',4999,'WAV + MP3 where supplied','shield')}<article class="service-card"><div class="service-icon">${icon('star',20)}</div><h3>Exclusive Rights</h3><p>Quote required. Not available through automatic checkout. Availability, ownership assignment, prior licences, publishing, master rights, producer credit and royalty splits must be confirmed in a separate signed agreement.</p><div class="service-foot"><span class="quote">Quote required</span><a class="text-link" href="/contact" data-link>Discuss rights ${icon('arrow',13)}</a></div></article></div></section>
    <section class="section-tight"><div class="container notice"><strong>Royalty transparency:</strong> a beat lease does not automatically create a particular publishing split or royalty percentage. Any producer royalty points, publishing split, registration responsibilities, or master ownership transfer must be expressly recorded in the beat-specific agreement. Numeric stream and video caps are not specified by the current templates.</div></section>`;
}
function beatShareMarkup(beat) {
  const shareSlug = beat.slug || beat.id || slugify(beat.title || 'beat');
  const url = CONFIG.siteUrl.replace(/\/$/,'') + '/beat/' + encodeURIComponent(shareSlug);
  const title = String(beat.title || 'WEMABEATZ beat');
  const caption = 'Listen to ' + title + ' by Prod.WemaBeatz. ' + url;
  const encodedUrl = encodeURIComponent(url);
  const encodedCaption = encodeURIComponent(caption);
  const encodedTitle = encodeURIComponent(title + ' — Prod.WemaBeatz');
  return '<div class="beat-share-panel"><span class="eyebrow">Share this production</span><div class="beat-share-links">' +
    '<a href="https://wa.me/?text=' + encodedCaption + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>' +
    '<a href="https://www.facebook.com/sharer/sharer.php?u=' + encodedUrl + '" target="_blank" rel="noopener noreferrer">Facebook</a>' +
    '<a href="https://twitter.com/intent/tweet?url=' + encodedUrl + '&text=' + encodedTitle + '" target="_blank" rel="noopener noreferrer">X</a>' +
    '<a href="https://t.me/share/url?url=' + encodedUrl + '&text=' + encodedTitle + '" target="_blank" rel="noopener noreferrer">Telegram</a>' +
    '<a href="https://www.youtube.com/upload" data-action="share-copy-open" data-copy-url="' + esc(url) + '" target="_blank" rel="noopener noreferrer">YouTube Studio · copy link</a>' +
    '<a href="' + esc(CONFIG.contacts.instagram) + '" data-action="share-copy-open" data-copy-url="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Instagram · copy link</a>' +
    '<a href="' + esc(CONFIG.contacts.tiktok) + '" data-action="share-copy-open" data-copy-url="' + esc(url) + '" target="_blank" rel="noopener noreferrer">TikTok · copy link</a>' +
    '</div><p class="small muted">Copy the beat link or open a platform to add it to your post.</p></div>';
}

function beatPage(slugOrId) {
  let lookup = String(slugOrId || '');
  try { lookup = decodeURIComponent(lookup); } catch {}
  const beat = currentCatalogue().find(item =>
    String(item.slug || '') === lookup ||
    String(item.id || '') === lookup ||
    String(item.youtube_video_id || '') === lookup
  );
  if (!beat && lookup === 'lifestyle-mjk-ft-wema') {
    const video=(state.catalog.youtube||[]).find(v=>/lifestyle/i.test(v.title)&&/mjk/i.test(v.title));
    return `${pageHeading('Featured WEMABEATZ release','Lifestyle — MJK ft Wema.','A featured collaboration from the WEMABEATZ catalogue.') }<section class="section"><div class="container content-grid"><div class="about-photo"><img src="${esc(video?.thumbnail_url||'/assets/brand-logo.webp')}" alt="Lifestyle — MJK ft Wema cover artwork"></div><div><span class="eyebrow">MJK ft Wema</span><h2>Lifestyle.</h2><p class="muted">The release page is prepared. A YouTube preview will appear once the public upload is imported; purchase licences and master downloads will appear only after WEMABEATZ publishes the verified product files.</p>${video?`<a class="btn btn-primary" href="${esc(video.video_url||`https://www.youtube.com/watch?v=${video.video_id}`)}" target="_blank" rel="noopener noreferrer">Watch official release ${icon('external',14)}</a>`:`<a class="btn btn-ghost" href="${links.youtube}" target="_blank" rel="noopener noreferrer">Open YouTube channel</a>`}<a class="btn btn-ghost" href="/contact" data-link>Ask about this production</a></div></div></section>`;
  }
  if (!beat) return `${pageHeading('Beat not found', 'This production is unavailable.', 'It may have been unpublished or the link may be incorrect.') }<section class="section"><div class="container"><a class="btn btn-primary" href="/store" data-link>Return to store</a></div></section>`;
  const licenseCards = (beat.licenses || []).map(l => `<article class="service-card"><h3>${esc(l.name)}</h3><p>${esc(l.description || '')}</p><details class="license-terms"><summary>Full rights and restrictions</summary><p>${esc(l.terms || 'The specific order licence terms will be recorded in the signed agreement.')}</p><p class="small muted"><strong>Numeric usage caps:</strong> Not specified in this current licence template. Additional limits must appear in a signed beat-specific agreement.</p></details><div class="service-foot"><strong class="gold">${money(l.price_cents)}</strong><button type="button" class="btn btn-sm btn-primary" data-action="buy-beat-license" data-beat="${esc(beat.id)}" data-license="${esc(l.id)}">Select licence</button></div></article>`).join('') + `<article class="service-card exclusive-request-card"><h3>Exclusive Rights</h3><p>Quote required. Availability, previous non-exclusive licences, ownership, publishing, producer credit and royalty splits must be confirmed in a separate signed written agreement. A quote request or pending payment does not transfer rights.</p><div class="service-foot"><span class="quote">Separate agreement</span><a class="btn btn-sm btn-ghost" href="/contact?subject=exclusive%20rights" data-link>Request a quote</a></div></article>`;
  return `${pageHeading(esc(beat.genre || 'Instrumental'), esc(beat.title), esc(beat.description || 'Original WEMABEATZ production. Listen to the preview and review the available licence options.'))}<section class="section"><div class="container content-grid"><div class="about-photo"><img src="${esc(beat.cover_url || '/assets/brand-logo.webp')}" alt="${esc(beat.title)} cover artwork"></div><div><span class="eyebrow">${esc(beat.producer || 'Prod. WemaBeatz')}</span><h2 style="font-size:34px">${esc(beat.title)}</h2><p class="muted">${esc(beat.featured_artist || '')}</p><div class="sound-pills"><span class="sound-pill">${esc(beat.genre || 'Traphall')}</span>${formatBpm(beat.bpm) ? `<span class="sound-pill">${esc(formatBpm(beat.bpm))}</span>` : ''}${beat.musical_key?`<span class="sound-pill">${esc(formatMusicalKey(beat.musical_key))}</span>`:''}</div><div class="hero-ctas"><button class="btn btn-primary" data-action="play-track" data-track="${esc(beat.id)}">${icon('play')} Play preview</button><button class="btn btn-ghost" type="button" data-action="share-beat" data-slug="${esc(beat.slug || beat.id)}">Copy beat link ${icon('external',13)}</button></div>${beatShareMarkup(beat)}<div class="notice" role="status">Your order can be placed now. WEMABEATZ attaches the licensed master during payment review; secure downloads unlock after approval.</div></div></div><div class="container" style="margin-top:44px"><div class="section-head"><div><span class="eyebrow">Choose your rights</span><h2>Available licences.</h2></div></div><div class="service-grid">${licenseCards || '<p class="muted">Licences are being configured. Contact WemaBeatz for availability.</p>'}</div></div></section>`;
}


function businessCardMarkup() {
  const profile = state.profile || {};
  const memberCode = profile.member_code || ('WBZ-' + String(state.user?.id || '').replaceAll('-','').slice(0,10).toUpperCase());
  const fullName = profile.full_name || state.user?.user_metadata?.full_name || state.user?.email || 'WEMABEATZ Artist';
  const role = state.isAdmin ? 'Music Producer · Sound Designer · Beatmaker' : 'Verified Artist / Client Member';
  const verified = state.isAdmin || profile.is_verified === true;
  const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&format=png&data=' + encodeURIComponent(CONFIG.siteUrl);
  const whatsapp = CONFIG.contacts.whatsappNumber || '';
  const phone = CONFIG.contacts.callNumber || '';
  return `
    <section class="business-card-panel" aria-label="WEMABEATZ digital business card">
      <div class="business-card-heading"><div><span class="eyebrow">My Business Card</span><h2>Official digital identity</h2><p class="small muted">Flip the card to view contact information and share your official WEMABEATZ profile.</p></div><span class="business-card-member-tag">${verified ? 'VERIFIED MEMBER' : 'WEMABEATZ MEMBER'}</span></div>
      <div class="business-card-stage" id="business-card-stage">
        <div class="business-card-inner ${state.businessCardFlipped ? 'flipped' : ''}" id="business-card-inner">
          <article class="business-card-face business-card-front" aria-label="Business card front">
            <div class="business-card-front-top"><div class="business-card-mark"><img src="/assets/brand-logo.webp" alt="WEMABEATZ emblem"></div><div class="business-card-brand-copy"><strong>WEMABEATZ263</strong><span>PRODUCTION · SOUND · MUSIC</span></div><span class="business-card-side-label">01 / FRONT</span></div>
            <div class="business-card-front-main"><span class="business-card-kicker">THE PRODUCER / MEMBER</span><h3>${esc(fullName)}</h3><p>${esc(role)}</p><div class="business-card-accent-line"></div><div class="business-card-verified">${verified ? '<span class="verified-check">✓</span> VERIFIED IDENTITY' : 'OFFICIAL WEMABEATZ MEMBER'}</div></div>
            <div class="business-card-front-bottom"><span>${esc(memberCode)}</span><strong>BEATS THAT HIT DIFFERENT</strong><span>WEMABEATZ263.PAGES.DEV</span></div>
          </article>
          <article class="business-card-face business-card-back" aria-label="Business card back">
            <div class="business-card-back-header"><div><span class="business-card-kicker">OFFICIAL CONTACT</span><h3>Connect with WEMABEATZ</h3></div><span class="business-card-side-label">02 / BACK</span></div>
            <div class="business-card-back-content">
              <div class="business-card-contact-grid">
                <div><span>BUSINESS EMAIL</span><a href="mailto:${esc(CONFIG.contacts.email)}">${esc(CONFIG.contacts.email)}</a></div>
                <div><span>WEBSITE</span><a href="${esc(CONFIG.siteUrl)}" target="_blank" rel="noopener noreferrer">wemabeatz263.pages.dev</a></div>
                <div><span>YOUTUBE</span><a href="${esc(CONFIG.youtubeUrl)}" target="_blank" rel="noopener noreferrer">@Prod.Wemabeatz263</a></div>
                <div><span>INSTAGRAM</span><a href="https://instagram.com/prod.wemabeatz" target="_blank" rel="noopener noreferrer">@prod.wemabeatz</a></div>
                <div><span>TIKTOK</span><a href="https://tiktok.com/@prod.wemabeatz" target="_blank" rel="noopener noreferrer">@prod.wemabeatz</a></div>
                <div><span>WHATSAPP / PHONE</span><a href="https://wa.me/${esc(whatsapp.replace(/[^0-9]/g,''))}" target="_blank" rel="noopener noreferrer">${esc(whatsapp || phone || 'Contact via website')}</a></div>
              </div>
              <div class="business-card-qr"><img src="${esc(qrUrl)}" alt="QR code linking to the official WEMABEATZ website" loading="lazy" referrerpolicy="no-referrer"><span>SCAN TO VISIT</span></div>
            </div>
            <div class="business-card-back-footer"><span>PROD.WEMABEATZ</span><strong>YOUR SOUND. YOUR IDENTITY.</strong></div>
          </article>
        </div>
      </div>
      <div class="business-card-actions">
        <button type="button" class="btn btn-ghost" data-action="flip-business-card" aria-pressed="${state.businessCardFlipped ? 'true' : 'false'}">${state.businessCardFlipped ? 'Show front' : 'Flip card'}</button>
        <button type="button" class="btn btn-ghost" data-action="copy-business-card">Copy share link</button>
        <button type="button" class="btn btn-ghost" data-action="save-business-card-vcard">Save Contact (.vcf)</button>
        <button type="button" class="btn btn-primary" data-action="download-member-card">Download card (PNG)</button>
        <button type="button" class="btn btn-ghost" data-action="print-business-card">Print / Save PDF</button>
      </div>
    </section>`;
}

function accountPage() {
  if (!state.user) {
    return pageHeading('Customer account', 'Your WEMABEATZ account.', 'Sign in or create an account to access purchases, licences and downloads.')
      + '<section class="section"><div class="container form-card" style="max-width:560px"><h2>Welcome to the family.</h2><p class="muted">Your account keeps your purchases, licence agreements and receipts together.</p><button class="btn btn-primary btn-block" data-action="auth">Sign in / Create account</button></div></section>';
  }
  const profile = state.profile || {};
  const fullName = profile.full_name || state.user.full_name || '';
  const displayName = profile.display_name || fullName;
  const memberCode = profile.member_code || ('WBZ-' + String(state.user.id).replaceAll('-', '').slice(0,10).toUpperCase());
  const greeting = 'Welcome, ' + esc(displayName || state.user.email?.split('@')[0] || 'Artist') + '.';
  const verified = Boolean(profile.email_verified ?? state.user.email_verified);
  const status = verified ? 'Verified' : 'Email verification required';
  const billing = profile.billing || {};
  return pageHeading('Customer dashboard', greeting, 'Manage your profile and view your verified purchases, licences and downloads.')
    + '<section class="section"><div class="container">'
    + '<div class="admin-kpis" id="account-kpis"><div class="kpi"><strong>—</strong><span>Licensed beats</span></div><div class="kpi"><strong>—</strong><span>Purchases</span></div><div class="kpi"><strong>—</strong><span>Receipts issued</span></div><div class="kpi"><strong>' + status + '</strong><span>Account status</span></div></div>'
    + businessCardMarkup()
    + '<div class="content-grid account-main-grid" style="margin-top:24px;align-items:start">'
    + '<div class="panel account-profile-panel" style="padding:22px"><span class="eyebrow">My account</span><h3>Personal &amp; billing details</h3><p class="small muted">These details prefill checkout. Your email address is your sign-in identity and cannot be changed here.</p>'
    + '<form id="profile-form" class="form-grid account-preferences" novalidate>'
    + '<div class="form-field full"><label for="profile-legal-name">Full legal name</label><input id="profile-legal-name" name="full_name" value="' + esc(fullName) + '" required minlength="2" maxlength="120" autocomplete="name"></div>'
    + '<div class="form-field full"><label for="profile-display-name">Display name</label><input id="profile-display-name" name="display_name" value="' + esc(displayName) + '" maxlength="100" autocomplete="nickname"><p class="small muted">Shown on your WEMABEATZ account. It can differ from your legal name.</p></div>'
    + '<div class="form-field full"><label>Email address</label><input value="' + esc(profile.email || state.user.email || '') + '" readonly aria-readonly="true"><p class="small muted">Sign-in email · ' + (verified ? 'verified' : 'not verified') + '</p></div>'
    + '<div class="form-field"><label for="profile-phone">Phone</label><input id="profile-phone" name="phone" type="tel" value="' + esc(profile.phone || '') + '" maxlength="32" autocomplete="tel"></div>'
    + '<div class="form-field"><label for="profile-country">Country</label><input id="profile-country" name="country" maxlength="80" value="' + esc(profile.country || 'Zimbabwe') + '" autocomplete="country-name"></div>'
    + '<div class="form-field full"><label for="profile-billing-name">Billing name</label><input id="profile-billing-name" name="billing_name" maxlength="120" value="' + esc(billing.billing_name || '') + '" autocomplete="billing name"></div>'
    + '<div class="form-field full"><label for="profile-company">Company (optional)</label><input id="profile-company" name="company" maxlength="120" value="' + esc(billing.company || '') + '" autocomplete="organization"></div>'
    + '<div class="form-field full"><label for="profile-address1">Billing address</label><input id="profile-address1" name="address_line1" maxlength="180" value="' + esc(billing.address_line1 || '') + '" autocomplete="address-line1"></div>'
    + '<div class="form-field full"><label for="profile-address2">Address line 2</label><input id="profile-address2" name="address_line2" maxlength="180" value="' + esc(billing.address_line2 || '') + '" autocomplete="address-line2"></div>'
    + '<div class="form-field"><label for="profile-city">City / town</label><input id="profile-city" name="city" maxlength="120" value="' + esc(billing.city || '') + '" autocomplete="address-level2"></div>'
    + '<div class="form-field"><label for="profile-province">Province</label><input id="profile-province" name="province" maxlength="120" value="' + esc(billing.province || '') + '" autocomplete="address-level1"></div>'
    + '<div class="form-field"><label for="profile-postal">Postal code</label><input id="profile-postal" name="postal_code" maxlength="120" value="' + esc(billing.postal_code || '') + '" autocomplete="postal-code"></div>'
    + '<div class="form-field"><label for="profile-tax">Tax ID (optional)</label><input id="profile-tax" name="tax_id" maxlength="80" value="' + esc(billing.tax_id || '') + '"></div>'
    + '<div class="form-field full"><button class="btn btn-primary" type="submit">Save profile &amp; billing details</button><p class="form-help" id="profile-status" role="status" aria-live="polite">Your billing details are used only where checkout requires them.</p></div></form>'
    + '<div class="small muted">Member ID: <strong>' + esc(memberCode) + '</strong></div>'
    + (state.isAdmin ? '<div class="hero-ctas"><a class="btn btn-admin-studio" href="/admin" data-link>Open Admin Studio</a></div>' : '')
    + '<div class="hero-ctas account-identity-actions"><button class="btn btn-ghost" data-action="password-reset">Reset password</button><button class="btn btn-ghost" data-action="logout">Sign out</button></div></div>'
    + '<div class="panel" style="padding:22px"><span class="eyebrow">Your activity</span><h3>My favourites &amp; liked beats</h3><div class="hero-ctas"><button class="btn btn-ghost" data-action="account-store-filter" data-filter="favorites">My favourites ('+state.favourites.size+')</button><button class="btn btn-ghost" data-action="account-store-filter" data-filter="liked">Liked ('+state.likes.size+')</button></div><h3 style="margin-top:20px">Account Inbox &amp; Notifications</h3><div id="account-inbox" class="small muted">Loading messages…</div></div>' 
    + '<div class="panel" style="padding:22px"><span class="eyebrow">Purchase history</span><h3>MY PURCHASES</h3><p class="small muted">Receipts, agreements and beat downloads appear only after payment has been verified and the order approved.</p><div id="account-orders" class="small muted">Loading purchases…</div></div>'
    + '</div></div></section>';
}

function adminPage() {
  if (!state.user) return `${pageHeading('Producer control room', 'Admin sign in required.', 'The management dashboard is protected by the database administrator role.')}<section class="section"><div class="container form-card" style="max-width:550px"><button class="btn btn-primary" data-action="auth">Sign in</button></div></section>`;
  if (!state.isAdmin) return `${pageHeading('Restricted area', 'No admin access.', 'Your account is signed in, but it does not have the WEMABEATZ administrator role.')}<section class="section"><div class="container notice">Administrator roles are controlled by Cloudflare D1 on the server.</div></section>`;
  const tabs = [['overview','Overview','/admin'],['users','Users','/admin/users'],['beats','Beats','/admin/beats'],['youtube','YouTube imports','/admin?tab=youtube'],['orders','Orders & approvals','/admin/orders'],['documents','Documents','/admin/documents'],['identity','Identity requests','/admin?tab=identity'],['collabs','Enquiries','/admin?tab=collabs'],['licenses','Licences','/admin?tab=licenses'],['settings','Settings','/admin?tab=settings']];
  return `${pageHeading('Producer control room', 'WEMABEATZ Admin.', 'Manage users, beats, licence pricing, order verification and issued documents.')}
    <section class="section"><div class="container admin-layout"><aside class="admin-side panel">${tabs.map(([id,label,href])=>id==='youtube'||id==='identity'||id==='collabs'||id==='licenses'||id==='settings'
      ? `<button class="${state.adminTab===id?'active':''}" data-action="admin-tab" data-tab="${id}">${label}</button>`
      : `<a class="admin-nav-link ${state.adminTab===id?'active':''}" href="${href}" data-link>${label}</a>`).join('')}</aside><div id="admin-panel" class="admin-content">${adminPanel()}</div></div></section>`;
}

function formatUploadSize(bytes) {
  const value=Math.max(0,Number(bytes)||0);
  if(value<1024*1024)return (value/1024).toFixed(0)+' KB';
  return (value/(1024*1024)).toFixed(1)+' MiB';
}

function selectedAdminFilePreview(name) {
  const entry=selectedAdminFiles.get(name);
  if(!entry?.file)return '<div class="admin-file-empty" data-file-preview="'+esc(name)+'">No file selected</div>';
  const file=entry.file;
  const preview=entry.previewUrl&&name==='cover'
    ? '<img class="admin-file-thumbnail" src="'+esc(entry.previewUrl)+'" alt="Selected cover artwork">'
    : entry.previewUrl&&name!=='stems'
      ? '<audio class="admin-file-audio-preview" controls preload="metadata" src="'+esc(entry.previewUrl)+'">Audio preview</audio>'
      : '<span class="admin-file-type-icon" aria-hidden="true">'+(name==='stems'?'ZIP':name==='cover'?'IMAGE':'AUDIO')+'</span>';
  return '<div class="admin-file-preview-card" data-file-preview="'+esc(name)+'">'+preview+'<div class="admin-file-preview-copy"><strong>'+esc(file.name)+'</strong><span>'+formatUploadSize(file.size)+' · '+esc(file.type||file.name.split('.').pop().toUpperCase())+'</span></div><button type="button" class="btn btn-sm btn-ghost admin-file-remove" data-action="remove-admin-file" data-file="'+esc(name)+'">Remove</button></div>';
}

function adminFileField(name,label,accept,required=false,help='') {
  return '<div class="form-field"><label for="admin-file-'+esc(name)+'">'+esc(label)+'</label><input id="admin-file-'+esc(name)+'" name="'+esc(name)+'" type="file" accept="'+esc(accept)+'"'+(required?' aria-required="true"':'')+'><p class="small muted">'+esc(help)+'</p>'+selectedAdminFilePreview(name)+'</div>';
}

function rememberAdminFile(input) {
  const file=input.files?.[0];
  if(!file)return;
  const previous=selectedAdminFiles.get(input.name);
  if(previous?.previewUrl)URL.revokeObjectURL(previous.previewUrl);
  const isVisual=input.name==='cover'||file.type.startsWith('image/');
  const isAudio=input.name!=='stems'&&(file.type.startsWith('audio/')||/\\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(file.name));
  const previewUrl=isVisual||isAudio?URL.createObjectURL(file):null;
  selectedAdminFiles.set(input.name,{file,previewUrl});
  const host=document.querySelector('[data-file-preview="'+input.name+'"]');
  if(host)host.outerHTML=selectedAdminFilePreview(input.name);
}

function removeAdminFile(name) {
  const previous=selectedAdminFiles.get(name);
  if(previous?.previewUrl)URL.revokeObjectURL(previous.previewUrl);
  selectedAdminFiles.delete(name);
  const input=document.querySelector('#admin-file-'+name);
  if(input)input.value='';
  const host=document.querySelector('[data-file-preview="'+name+'"]');
  if(host)host.outerHTML=selectedAdminFilePreview(name);
}

function clearAdminFiles(form) {
  for(const [name,entry] of Array.from(selectedAdminFiles.entries())){
    const input=form?.elements?.namedItem(name);
    if(!input)continue;
    if(entry.previewUrl)URL.revokeObjectURL(entry.previewUrl);
    input.value='';
    selectedAdminFiles.delete(name);
  }
}

function adminFileFor(name,formData){return selectedAdminFiles.get(name)?.file||formData.get(name);}

function inferUploadMime(file,fallback='application/octet-stream'){
  if(file?.type&&file.type!=='application/octet-stream')return file.type;
  const extension=String(file?.name||'').split('.').pop().toLowerCase();
  const types={mp3:'audio/mpeg',wav:'audio/wav',flac:'audio/flac',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',zip:'application/zip',rar:'application/vnd.rar','7z':'application/x-7z-compressed'};
  return types[extension]||fallback;
}

function updateAdminUploadProgress(file,uploadedBytes,totalBytes,speed=0){
  const panel=document.querySelector('#admin-upload-progress');
  const bar=document.querySelector('#admin-upload-progress-bar');
  const label=document.querySelector('#admin-upload-progress-label');
  if(!panel||!bar||!label)return;
  panel.hidden=false;
  const percent=totalBytes>0?Math.min(100,Math.round(uploadedBytes/totalBytes*100)):0;
  bar.value=percent;
  const remaining=speed>0?Math.max(0,Math.ceil((totalBytes-uploadedBytes)/speed)):null;
  const eta=remaining==null?'Calculating time remaining':remaining<60?remaining+' sec remaining':Math.ceil(remaining/60)+' min remaining';
  const speedText=speed>0?(speed/(1024*1024)).toFixed(2)+' MiB/s':'Starting';
  label.textContent=file.name+' · '+percent+'% · '+formatUploadSize(uploadedBytes)+' / '+formatUploadSize(totalBytes)+' · '+speedText+' · '+eta;
  const status=document.querySelector('#admin-upload-status');
  if(status)status.textContent='Resumable upload in progress. Dropped chunks retry automatically.';
}

function resetAdminUploadProgress(message=''){
  const panel=document.querySelector('#admin-upload-progress');
  const bar=document.querySelector('#admin-upload-progress-bar');
  const label=document.querySelector('#admin-upload-progress-label');
  const cancel=document.querySelector('[data-action="cancel-admin-upload"]');
  if(panel)panel.hidden=true;
  if(bar)bar.value=0;
  if(label)label.textContent='';
  if(cancel)cancel.hidden=true;
  const status=document.querySelector('#admin-upload-status');
  if(status&&message)status.textContent=message;
}

async function cancelAdminUpload(){
  adminUploadCancelRequested=true;
  const uploads=Array.from(activeTusUploads.values());
  await Promise.allSettled(uploads.map(entry=>entry.cancel()));
  const status=document.querySelector('#admin-upload-status');
  if(status)status.textContent='Upload cancelled. Your selected files and the rest of the form have been kept. Press Upload and publish beat to retry.';
  toast('Upload cancelled. Selected files were kept in the form.','info',6000);
}
function adminPanel() {
  if (state.adminTab === 'users') return `<div class="panel" style="padding:22px"><span class="eyebrow">Account administration</span><h2>Users</h2>
    <form id="admin-users-search" class="form-grid">
      <div class="form-field full"><label for="admin-user-query">Search name, email, phone or member code</label><input id="admin-user-query" name="q" maxlength="120" placeholder="Search users"></div>
      <div class="form-field"><label for="admin-user-role-filter">Role</label><select id="admin-user-role-filter" name="role"><option value="">All roles</option><option value="user">User</option><option value="admin">Admin</option><option value="super_admin">Super admin</option></select></div>
      <div class="form-field"><label for="admin-user-status-filter">Status</label><select id="admin-user-status-filter" name="status"><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select></div>
      <div class="form-field full"><button type="submit" class="btn btn-primary">Search users</button></div>
    </form>
    <div id="admin-users-table" class="muted small">Loading registered users…</div></div>`;
  if (state.adminTab === 'documents') return `<div class="panel" style="padding:22px"><span class="eyebrow">Issued records</span><h2>Documents</h2><p class="small muted">View receipts, licence agreements, accepted versions, signature records and document reissues. Reissues are appended as new immutable records; originals are never overwritten.</p><div id="admin-documents" class="muted small">Loading document records…</div></div>`;
  if (state.adminTab === 'overview') return `<div class="admin-kpis"><div class="kpi"><strong>${state.catalog.beats.length}</strong><span>Published/manual beats</span></div><div class="kpi"><strong>${state.catalog.youtube.length}</strong><span>YouTube imports</span></div><div class="kpi"><strong>Administrator</strong><span>Access status</span></div></div><div class="panel" style="padding:22px;margin-top:18px"><h3>Quick actions</h3><div class="hero-ctas"><button class="btn btn-primary" data-action="admin-tab" data-tab="beats">Upload a beat</button><button class="btn btn-ghost" data-action="sync-youtube">Sync YouTube now</button><button class="btn btn-ghost" data-action="admin-tab" data-tab="orders">Review orders</button></div><p class="small muted">YouTube imports can display as previews automatically. A video must be linked to a saleable beat and supplied with licensed master files before the buy option is enabled.</p></div>`;
  if (state.adminTab === 'beats') return `<div class="form-card"><h2>Publish a manual beat</h2><form id="admin-beat-form"><div class="form-grid"><div class="form-field"><label>Beat title *</label><input name="title" required maxlength="120"></div><div class="form-field"><label>Featured artist</label><input name="featured_artist" maxlength="120"></div><div class="form-field"><label>Link YouTube video ID (optional)</label><input name="youtube_video_id" maxlength="40" placeholder="e.g. dQw4w9WgXcQ"></div><div class="form-field"><label for="admin-beat-genre">Beat genre (select or type a new one) *</label><input id="admin-beat-genre" name="genre" list="beat-genre-options" maxlength="40" value="Traphall" required><datalist id="beat-genre-options">${availableGenres().map(genre=>`<option value="${esc(genre)}"></option>`).join('')}</datalist></div><div class="form-field"><label>BPM</label><input name="bpm" type="number" min="40" max="240"></div><div class="form-field"><label>Key</label><input name="musical_key" maxlength="20"></div><div class="form-field"><label>Feature on homepage</label><select name="featured"><option value="false">No</option><option value="true">Yes</option></select></div><div class="form-field full"><label>Description</label><textarea name="description" maxlength="1500"></textarea></div>${adminFileField('cover','Cover artwork *','image/*,.jpg,.jpeg,.png,.webp',true,'JPEG, PNG or WebP · max 8 MiB')}${adminFileField('preview','Audio preview *','audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg',true,'MP3, WAV, FLAC, M4A, AAC or OGG · max 35 MiB')}${adminFileField('master_mp3','Master MP3 (required for sale) *','audio/mpeg,.mp3',true,'Private saleable master · max 100 MiB')}${adminFileField('master_wav','Master WAV (optional · enables Premium licence)','audio/wav,audio/x-wav,.wav',false,'Private WAV master · max 100 MiB')}${adminFileField('stems','Trackout stems ZIP (optional · Premium only)','.zip,.rar,.7z,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-rar-compressed,application/x-7z-compressed',false,'Private trackout archive · max 100 MiB · requires a Premium WAV master')}<div class="form-field"><label>Basic licence price (USD)</label><input name="basic_price" type="number" min="0.99" step="0.01" value="29.99"></div><div class="form-field"><label>Premium licence price (USD)</label><input name="premium_price" type="number" min="0.99" step="0.01" value="49.99"></div><div class="form-field full"><button class="btn btn-primary btn-block" type="submit">Upload and publish beat</button><p class="form-help" id="admin-upload-status">Selected files remain attached to this form. Files larger than 6 MiB use resumable TUS transfers with automatic retries. WAV enables Premium, and stems are delivered only with Premium.</p><div id="admin-upload-progress" class="admin-upload-progress" hidden><progress id="admin-upload-progress-bar" max="100" value="0"></progress><p id="admin-upload-progress-label" aria-live="polite"></p><button type="button" class="btn btn-sm btn-ghost" data-action="cancel-admin-upload" hidden>Cancel upload</button></div></div></div></form></div><section class="panel" style="padding:22px;margin-top:18px"><h2>Existing catalogue</h2><p class="small muted">Edit beat information and licence prices, feature a release, or unpublish a beat. Unpublishing preserves the files and all historic customer licences.</p><div id="admin-beat-inventory" class="muted small">Loading beat inventory…</div></section>`;
  if (state.adminTab === 'youtube') return youtubeAdminPanel();
  if (state.adminTab === 'orders') return `<div class="panel" style="padding:22px"><h2>Orders &amp; approval queue</h2><form id="admin-orders-search" class="form-grid"><div class="form-field full"><label for="admin-orders-query">Search order, receipt, customer or beat</label><input id="admin-orders-query" name="q" maxlength="120" placeholder="Order number, receipt number, email or beat"></div><div class="form-field full"><button class="btn btn-primary" type="submit">Search orders</button></div></form><div id="admin-orders" class="muted small">Loading order records…</div></div>`;
  if (state.adminTab === 'identity') return `<div class="panel" style="padding:22px"><h2>Identity change requests</h2><p class="small muted">Prior values are captured by PostgreSQL. Approve or reject a reviewed correction to apply it and record the audit event. Email changes need a separate verified Auth flow.</p><div id="admin-identity-requests" class="muted small">Loading identity requests…</div></div>`;
  if (state.adminTab === 'collabs') return `<div class="panel" style="padding:22px"><h2>Collaboration enquiries</h2><div id="admin-collabs" class="muted small">Loading customer enquiries…</div></div>`;
  if (state.adminTab === 'licenses') return `<div class="panel" style="padding:22px"><h2>Licence templates</h2><p class="muted small">Set the exact terms and commercial permissions before publishing a licence. A paid order stores an immutable snapshot.</p><div id="admin-licenses">Loading licence templates…</div></div>`;
  return `<div class="panel" style="padding:22px"><h2>Platform configuration</h2><p class="muted">Public contacts can be edited in <code>src/config.js</code>. Private secrets are stored only in Cloudflare Pages Production settings; never expose them in browser code.</p><div class="notice">YouTube channel: ${esc(CONFIG.youtubeUrl)}<br>Checkout: manual payment proof with administrator approval<br>Support: ${esc(CONFIG.contacts.email)}</div></div>`;
}


function youtubeAdminPanel() {
  const draft = state.youtubeDraft;
  const lookupStatus = state.youtubeDraftError
    ? '<p class="form-help error-text" role="alert">' + esc(state.youtubeDraftError) + '</p>'
    : '';
  const preview = draft ? `
    <div class="youtube-draft-preview panel">
      <div class="youtube-draft-media"><img src="${esc(draft.thumbnail_url || '/assets/brand-logo.webp')}" alt="${esc(draft.title || 'YouTube thumbnail')}" loading="lazy"><div><span class="eyebrow">Metadata preview</span><h3>${esc(draft.title)}</h3><p class="small muted">${esc(draft.video_id)} · ${esc(draft.metadata_source || 'YouTube')}</p><a class="text-link" href="${esc(draft.video_url)}" target="_blank" rel="noopener noreferrer">Open original YouTube video</a></div></div>
      <form id="youtube-save-draft-form" class="form-grid">
        <div class="form-field full"><label for="youtube-clean-title">Store display title</label><input id="youtube-clean-title" name="clean_title" maxlength="120" required value="${esc(draft.clean_title || draft.title)}"></div>
        <div class="form-field"><label for="youtube-genre">Genre</label><input id="youtube-genre" name="genre" maxlength="40" value="${esc(draft.genre || 'Traphall')}" required></div>
        <div class="form-field"><label for="youtube-bpm">BPM</label><input id="youtube-bpm" name="bpm" type="number" min="40" max="240" value="${draft.bpm ?? ''}"></div>
        <div class="form-field"><label for="youtube-key">Musical key</label><input id="youtube-key" name="musical_key" maxlength="20" value="${esc(draft.musical_key || '')}"></div>
        <div class="form-field"><label for="youtube-artists">Artist tags (comma separated)</label><input id="youtube-artists" name="artist_tags" maxlength="250" value="${esc((draft.artist_tags || []).join(', '))}"></div>
        <div class="form-field full"><label for="youtube-moods">Mood tags (comma separated)</label><input id="youtube-moods" name="mood_tags" maxlength="250" placeholder="Dark, energetic, melodic"></div>
        <div class="form-field full"><p class="small muted">Duration: ${esc(draft.duration_iso || 'Not supplied')} · Source: ${esc(draft.metadata_source || 'YouTube')}. BPM and key are suggestions; verify them before using them in a release.</p><button class="btn btn-primary btn-block" type="submit">Save as private draft</button><button class="btn btn-ghost btn-block" type="button" data-action="clear-youtube-draft">Clear preview</button></div>
      </form>
    </div>` : '';
  return `<div class="panel youtube-admin-panel" style="padding:22px">
    <div class="section-head"><div><span class="eyebrow">Official channel feed</span><h2 style="font-size:27px">YouTube uploads.</h2></div><button class="btn btn-primary" data-action="sync-youtube">Sync channel now</button></div>
    <p class="small muted">Import metadata from @${esc(CONFIG.youtubeHandle)}. Public videos are private administrator drafts until the producer adds authorised master audio, artwork and active licence records.</p>
    <form id="youtube-lookup-form" class="youtube-lookup-form">
      <div class="form-field"><label for="youtube-url">Paste a YouTube video URL or video ID</label><input id="youtube-url" name="url" type="text" maxlength="500" autocomplete="off" placeholder="https://youtu.be/…" required></div>
      <button class="btn btn-primary" type="submit">Fetch video details</button>
      ${lookupStatus}
    </form>
    ${preview}
    <div class="youtube-draft-queue"><div class="section-head"><div><span class="eyebrow">Administrator queue</span><h3>Saved YouTube drafts</h3></div></div><div id="youtube-draft-queue" class="muted small">Loading drafts…</div></div>
    <div class="section-head" style="margin-top:30px"><div><span class="eyebrow">Channel previews</span><h3>Latest imported videos</h3></div></div>
    <p class="small muted">These remain promotional previews. The website does not sell a video-only entry or provide an unlicensed master file.</p>
    ${state.catalog.youtube.length ? `<div class="music-grid">${state.catalog.youtube.slice(0,12).map(trackCard).join('')}</div>` : '<div class="track-empty"><strong>No channel uploads are imported.</strong><p>The website currently has no synced YouTube video records.</p></div>'}
  </div>`;
}

function playerMarkup() {
  return `<div id="player-bar" class="player-bar" hidden aria-hidden="true"><div class="container player-inner"><div class="player-track"><img id="player-cover" src="/assets/brand-logo.webp" alt="Current beat artwork"><div style="min-width:0"><strong id="player-title">Select a beat</strong><span id="player-subtitle">WEMABEATZ · Preview player</span></div></div><div class="player-controls"><button type="button" class="icon-btn optional" data-action="previous-track" aria-label="Previous track" disabled>${icon('prev')}</button><button type="button" class="icon-btn play-main" id="player-play" data-action="toggle-player" aria-label="Play or pause" disabled>${icon('play')}</button><button type="button" class="icon-btn optional" data-action="next-track" aria-label="Next track" disabled>${icon('next')}</button></div><div class="player-progress"><span id="player-current-time">0:00</span><input id="player-seek" type="range" min="0" max="100" value="0" aria-label="Seek preview" disabled><span id="player-total-time">0:00</span></div><button type="button" class="icon-btn player-expand" data-action="expand-player" aria-label="Expand player">${icon('external')}</button></div><div id="player-inline-status" class="player-inline-status" role="status" aria-live="polite" hidden></div></div>
  <div id="expanded-player" class="player-expanded" role="dialog" aria-modal="true" aria-label="Now playing" aria-hidden="true" hidden><div class="expanded-inner"><div class="expanded-top"><span class="eyebrow">Now playing</span><div class="expanded-player-actions"><button type="button" class="icon-btn expanded-player-minimize" data-action="close-player" aria-label="Minimize player" title="Minimize to the mini-player"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m5 9 7 7 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="icon-btn wema-player-exit" data-wema-player-action="stop" aria-label="Stop playback and close player" title="Stop playback">×</button></div></div><div id="youtube-preview-slot" class="youtube-preview-slot" hidden></div><div class="expanded-art"><img id="expanded-cover" src="/assets/brand-logo.webp" alt="Current beat artwork"></div><h2 id="expanded-title">No track selected</h2><p id="expanded-subtitle">WEMABEATZ · Beats That Hit Different</p><div id="expanded-player-status" class="expanded-player-status" role="status" aria-live="polite" hidden></div><div class="expanded-slider"><span id="expanded-current">0:00</span><input id="expanded-seek" type="range" min="0" max="100" value="0" aria-label="Seek current track" disabled><span id="expanded-total">0:00</span></div><div class="expanded-controls"><button type="button" class="icon-btn" data-action="previous-track" aria-label="Previous track" disabled>${icon('prev')}</button><button type="button" class="icon-btn play-main" id="expanded-play" data-action="toggle-player" aria-label="Play or pause" disabled>${icon('play',23)}</button><button type="button" class="icon-btn" data-action="next-track" aria-label="Next track" disabled>${icon('next')}</button></div><div style="margin-top:26px" class="muted small">A YouTube preview plays from the official channel embed. Master files are delivered only through a verified paid licence.</div></div></div>`;
}
function mobileMenuMarkup() {
  return `<div id="mobile-nav" class="mobile-nav" aria-hidden="true"><div class="mobile-nav-panel"><div class="mobile-nav-head"><strong>WEMABEATZ</strong><button type="button" class="icon-btn" data-action="mobile-menu" aria-label="Close menu">${icon('close')}</button></div><div class="mobile-nav-links">${[...navItems, ...(state.user && state.isAdmin ? [['Admin Studio','/admin']] : [])].map(([label,href])=>`<a href="${href}" data-link>${label}</a>`).join('')}${state.user ? '<a href="/account" data-link>My Account</a>' : '<button type="button" class="mobile-nav-signin" data-action="auth">Sign In</button>'}<a href="/terms" data-link>Terms & Conditions</a></div><div class="mobile-theme-options"><span class="eyebrow">Choose theme</span><div>${THEME_OPTIONS.map(theme=>`<button type="button" class="chip ${state.theme===theme.id?'active':''}" data-action="set-theme" data-theme="${theme.id}" aria-pressed="${state.theme===theme.id}">${theme.label}</button>`).join('')}</div></div></div></div>`;
}
function drawerMarkup() {
  const empty = state.cart.length === 0;
  return `<div id="cart-drawer" class="drawer-layer" aria-hidden="true"><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" tabindex="-1">
    <div class="modal-head"><h2 id="cart-title">Your cart</h2><button type="button" class="modal-close" data-action="close-cart" aria-label="Close cart">×</button></div>
    <div id="cart-items">${renderCartItems()}</div>
    <div class="cart-terms-consent"><label class="checkbox-row"><input id="cart-terms-accept" type="checkbox" value="yes" required> <span>I agree to the <a class="auth-terms-link" href="/terms" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a> and <a class="auth-terms-link" href="/terms#privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> before continuing.</span></label><p id="cart-terms-error" class="field-error" role="alert" hidden>Please accept the Terms &amp; Conditions and Privacy Policy before checkout.</p></div>
    <div class="cart-total-row"><span id="cart-subtotal-label">Subtotal</span><strong id="cart-subtotal">${money(cartSubtotalCents())}</strong></div>
    <div class="hero-ctas" style="flex-direction:column">
      <button type="button" class="btn btn-primary btn-block" data-action="checkout" ${empty ? 'disabled aria-disabled="true"' : ''}>Continue to checkout</button>
      <button type="button" class="btn btn-ghost btn-block" data-action="clear-cart" ${empty ? 'disabled aria-disabled="true"' : ''}>Clear cart</button>
    </div><p class="small muted">An order is not paid until the payment provider confirms it. Exclusive rights are subject to availability.</p>
  </aside></div>`;
}
function renderCartItems() {
  if (!state.cart.length) return '<div class="track-empty"><strong>Your cart is empty.</strong>Choose a beat and a licence to begin.</div>';
  const packCode = storageGet('wb-cart-pack');
  const pack = packCode ? BULK_PACKS.find(item => item.id === packCode) : null;
  return state.cart.map((item, index) => {
    const beat = (state.catalog.beats || []).find(candidate => String(candidate.id) === String(item.beat_id));
    const licenses = !pack ? (beat?.licenses || []) : [];
    const licenseSelect = licenses.length
      ? '<label class="cart-license-control"><span>Licence</span><select data-cart-license data-index="' + index + '" aria-label="Licence for ' + esc(item.title) + '">' +
        licenses.map(license => '<option value="' + esc(license.id) + '" ' + (String(license.id) === String(item.license_id) ? 'selected' : '') + '>' +
          esc(license.name) + ' · ' + money(license.price_cents) + '</option>').join('') + '</select></label>'
      : '';
    return `<div class="cart-row">
      <img src="${esc(item.cover_url || '/assets/brand-logo.webp')}" alt="">
      <div class="cart-row-copy"><strong>${esc(item.title)}</strong><span>${esc(item.license_name || 'Licence to be selected')}</span><span class="cart-line-price">${pack ? 'Included in ' + esc(pack.name) : money(item.price_cents)}</span>${licenseSelect}</div>
      <button type="button" class="icon-btn" data-action="remove-cart" data-index="${index}" aria-label="Remove ${esc(item.title)}">${icon('close',14)}</button>
    </div>`;
  }).join('');
}


function renderPage() {
  preparePageRender();
  let path = state.route;
  if (path === '/lifestyle-mjk-ft-wema') { path = '/beat/lifestyle-mjk-ft-wema'; state.route = path; history.replaceState({}, '', path); }
  const adminRoutes = {
    '/admin':'overview',
    '/admin/users':'users',
    '/admin/beats':'beats',
    '/admin/orders':'orders',
    '/admin/documents':'documents'
  };
  let content;
  if (path === '/' || path === '') content = homePage();
  else if (path === '/discover') content = discoverPage();
  else if (path === '/store') content = storePage();
  else if (path === '/bulk') content = bulkPage();
  else if (path === '/about') content = aboutPage();
  else if (path === '/placements') content = placementsPage();
  else if (path === '/services') content = servicesPage();
  else if (path === '/contact') content = contactPage();
  else if (path === '/collab') content = collabPage();
  else if (path === '/terms') content = termsPage();
  else if (path === '/royalties') content = royaltiesPage();
  else if (path === '/account' || path === '/tickets') content = accountPage();
  else if (path === '/reset-password') content = passwordResetPage();
  else if (path === '/payment-return') content = paymentReturnPage();
  else if (path === '/auth/callback') content = authCallbackPage();
  else if (path === '/admin' || adminRoutes[path]) {
    if (adminRoutes[path]) state.adminTab = adminRoutes[path];
    const urlTab = new URLSearchParams(location.search).get('tab');
    if (urlTab && ['youtube','identity','collabs','licenses','settings'].includes(urlTab)) state.adminTab = urlTab;
    content = adminPage();
  }
  else if (path.startsWith('/beat/')) content = beatPage(path.split('/')[2]);
  else content = `${pageHeading('Page not found', 'This page is not here.', 'Use the navigation to return to the store.')}<section class="section"><div class="container"><a class="btn btn-primary" href="/" data-link>Back home</a></div></section>`;
  shell(content);
  if (path === '/collab') {
    const form = $('#collab-form');
    if (form) wireCollabValidation(form);
  }
  document.title = `${path === '/' ? 'Beats That Hit Different' : path.replaceAll('/',' ').trim()} · WEMABEATZ`;
  document.querySelector('meta[name="description"]')?.setAttribute('content', path.startsWith('/beat/') ? 'Listen to and license an original WEMABEATZ production.' : 'Original Traphall, Trap and Dancehall production from Prod. WemaBeatz, Mhangura, Zimbabwe.');
  if (path === '/account' || path === '/tickets') loadAccountData();
  if (path === '/payment-return') refreshPaymentReturn();
  if (path.startsWith('/admin') && state.isAdmin) loadAdminTab();
}

function observeReveals() {
  const elements = qsa('.reveal');
  if (!elements.length) return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || !('IntersectionObserver' in window)) {
    elements.forEach(element => element.classList.add('visible'));
    return;
  }
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.04, rootMargin: '0px 0px 80px 0px' });
  elements.forEach(element => {
    const rect = element.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.94 && rect.bottom > 0) element.classList.add('visible');
    else observer.observe(element);
  });
}
function updatePlayerUI(track) {
  const bar = $('#player-bar');
  if (!bar) return;
  const playable = Boolean(track && (track.source === 'audio' || track.source === 'youtube'));
  const canSkip = Boolean(track && queueLength() > 1);
  ['#player-play','#expanded-play','#expanded-unified-play'].forEach(selector => { const control=$(selector); if(control) control.disabled=!playable; });
  qsa('[data-action="previous-track"],[data-action="next-track"]').forEach(control => { control.disabled=!canSkip; });
  ['#player-seek','#expanded-seek'].forEach(selector => { const control=$(selector); if(control) control.disabled=!playable; });
  if (!track) {
    bar.classList.remove('visible');
    bar.hidden = true;
    bar.setAttribute('aria-hidden','true');
    document.body.classList.remove('has-player');
    $('#player-play').disabled = true;
    $('#expanded-play')?.setAttribute('disabled', '');
    $('#expanded-unified-play')?.setAttribute('disabled', '');
    qsa('[data-action="previous-track"],[data-action="next-track"]').forEach(control => { control.disabled = true; });
    $('#player-seek')?.setAttribute('disabled', '');
    $('#expanded-seek')?.setAttribute('disabled', '');
    ['#player-inline-status','#expanded-player-status'].forEach(selector => {
      const status=$(selector);
      if (status) { status.replaceChildren(); status.hidden=true; status.classList.remove('is-loading'); status.setAttribute('aria-busy','false'); }
    });
    qsa('[data-action="play-track"][data-track]').forEach(button => {
      button.classList.remove('is-playing');
      button.setAttribute('aria-pressed','false');
      button.setAttribute('aria-label','Play beat');
      if (button.classList.contains('track-play')) button.innerHTML=icon('play');
      else button.innerHTML=icon('play') + ' Play preview';
    });
    state.currentPlayer = null;
    return;
  }
  bar.hidden = false;
  bar.setAttribute('aria-hidden','false');
  bar.classList.add('visible');
  document.body.classList.add('has-player');
  const cover = track.cover_url || track.thumbnail_url || '/assets/brand-logo.webp';
  $('#player-cover').src = cover;
  $('#expanded-cover').src = cover;
  $('#player-title').textContent = track.title || 'WEMABEATZ';
  $('#expanded-title').textContent = track.title || 'WEMABEATZ';
  $('#player-subtitle').textContent = track.producer || 'Prod. WemaBeatz';
  $('#expanded-subtitle').textContent = track.producer || 'Prod. WemaBeatz';
  const playSvg = track.playing ? icon('pause') : icon('play');
  $('#player-play').innerHTML = playSvg;
  $('#player-play').setAttribute('aria-label', track.playing ? 'Pause playback' : 'Play playback');
  $('#expanded-play').innerHTML = playSvg;
  const unifiedPlay=$('#expanded-unified-play');
  if(unifiedPlay){ unifiedPlay.innerHTML=playSvg; unifiedPlay.disabled=!playable; unifiedPlay.setAttribute('aria-label',track.playing?'Pause playback':'Play playback'); }
  const subtitle = [track.producer || 'Prod. WemaBeatz', track.featured_artist ? 'w/ ' + track.featured_artist : ''].filter(Boolean).join(' · ');
  $('#player-subtitle').textContent = subtitle;
  $('#expanded-subtitle').textContent = subtitle;
  const renderStatus = id => {
    const node = $(id);
    if (!node) return;
    node.replaceChildren();
    node.classList.toggle('is-loading', Boolean(track.loading));
    node.setAttribute('aria-busy', String(Boolean(track.loading)));
    const visible = Boolean(track.loading || track.error);
    node.hidden = !visible;
    if (!visible) return;
    const message = document.createElement('span');
    message.className = 'player-status-message';
    message.textContent = track.loading ? (track.error || 'Loading preview…') : track.error;
    node.append(message);
    if (track.error) {
      const channel = document.createElement('a');
      channel.href = links.youtube;
      channel.target = '_blank';
      channel.rel = 'noopener noreferrer';
      channel.textContent = 'Open YouTube channel';
      channel.className = 'player-status-link';
      node.append(channel);
      const skip = document.createElement('button');
      skip.type = 'button';
      skip.dataset.action = 'next-track';
      skip.textContent = 'Next playable beat';
      skip.className = 'player-status-next';
      skip.disabled = !canSkip;
      node.append(skip);
    }
  };
  renderStatus('#player-inline-status');
  renderStatus('#expanded-player-status');
  qsa('[data-action="play-track"][data-track]').forEach(button => {
    const same = String(button.dataset.track) === String(track.id);
    const activePlaying = same && Boolean(track.playing);
    button.classList.toggle('is-playing', activePlaying);
    button.setAttribute('aria-pressed', String(activePlaying));
    button.setAttribute('aria-label', (activePlaying ? 'Pause ' : 'Play ') + (track.title || 'beat'));
    if (button.classList.contains('track-play')) button.innerHTML = icon(activePlaying ? 'pause' : 'play');
    else button.innerHTML = icon(activePlaying ? 'pause' : 'play') + (activePlaying ? ' Pause preview' : ' Play preview');
  });
  state.currentPlayer = track;
}

function showModal(title, body, sizeClass = '') {
  const root = $('#modal-root');
  if (!root) throw new Error('The account dialog could not be opened. Refresh the page and try again.');
  if (!$('#active-modal')) {
    modalReturnFocus = document.activeElement;
    modalReturnScrollY = Math.max(0, window.scrollY || window.pageYOffset || 0);
  }
  root.innerHTML = `<div class="modal-layer open" id="active-modal" role="presentation"><section class="modal ${sizeClass}" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">${title}</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>${body}</section></div>`;
  ModalLockManager.lock('modal');
  $('#active-modal').addEventListener('click', e => { if (e.target.id === 'active-modal') closeModal(); });
  setTimeout(() => {
    const first = $('#active-modal .modal input:not([type="hidden"]):not([disabled]), #active-modal .modal button:not([disabled])');
    if (first) first.focus({ preventScroll: true }); else $('#active-modal .modal')?.focus({ preventScroll: true });
  }, 0);
}
function closeModal() {
  const wasOpen = Boolean($('#active-modal'));
  if (!wasOpen) return;
  const restoreScrollY = modalReturnScrollY;
  $('#modal-root').innerHTML = '';
  ModalLockManager.unlock('modal');
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus({ preventScroll: true });
  modalReturnFocus = null;
  modalReturnScrollY = 0;

  // The overlay manager restores its own lock state; also restore the exact
  // pre-modal viewport after focus and any unlock animation have completed.
  // This covers desktop pointer, keyboard and touch flows consistently.
  const restoreModalScroll = () => {
    if (ModalLockManager.top()) return;
    const root = document.documentElement;
    const previousBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo({ left: 0, top: restoreScrollY, behavior: 'auto' });
    if (previousBehavior) root.style.scrollBehavior = previousBehavior;
    else root.style.removeProperty('scroll-behavior');
  };
  restoreModalScroll();
  requestAnimationFrame(() => {
    restoreModalScroll();
    requestAnimationFrame(restoreModalScroll);
  });
}
function googleIcon() {
  return '<svg class="google-icon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.7c3.9-3.6 6-8.8 6-15Z"/><path fill="#34A853" d="M24 44c5.4 0 9.9-1.8 13.2-4.9l-6.7-5.1c-1.8 1.2-4 1.9-6.5 1.9-5 0-9.3-3.4-10.8-8H6.3v5.3C9.6 39.7 16.3 44 24 44Z"/><path fill="#FBBC05" d="M13.2 27.9a12.2 12.2 0 0 1 0-7.8v-5.3H6.3a20 20 0 0 0 0 18.4l6.9-5.3Z"/><path fill="#EA4335" d="M24 12.1c2.9 0 5.5 1 7.6 3l5.8-5.8C33.9 6 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.8l6.9 5.3c1.5-4.6 5.8-8 10.8-8Z"/></svg>';
}
function authPasswordRequirements(value) {
  const password = String(value || '');
  return {
    length: password.length >= 10 && password.length <= 256,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password)
  };
}

function authPasswordError(value) {
  const checks = authPasswordRequirements(value);
  if (!checks.length) return 'Use at least 10 characters (maximum 256).';
  if (!checks.lowercase || !checks.uppercase || !checks.number) {
    return 'Include at least one uppercase letter, one lowercase letter and one number.';
  }
  return '';
}

function startAuthCooldown(button, seconds, label) {
  if (!button?.isConnected) return;
  const until = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
  button.dataset.cooldownUntil = String(until);
  let timer = null;
  const update = () => {
    if (!button.isConnected) {
      if (timer) clearInterval(timer);
      return;
    }
    const remaining = Math.max(0, Math.ceil((Number(button.dataset.cooldownUntil) - Date.now()) / 1000));
    if (!remaining) {
      if (timer) clearInterval(timer);
      button.disabled = false;
      button.textContent = label;
      button.removeAttribute('aria-busy');
      delete button.dataset.cooldownUntil;
      return;
    }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = label + ' (' + remaining + 's)';
  };
  update();
  timer = setInterval(update, 1000);
}

function showVerificationNotice(email, sent, deliveryError) {
  const detail = sent
    ? 'We sent a verification link to ' + esc(email) + '. Check your inbox and Spam folder. The link expires in 24 hours.'
    : 'Your account was created, but the verification email could not be delivered. ' +
      (deliveryError === 'not_configured'
        ? 'Email sending is not configured in Cloudflare yet. Add the Resend settings and retry.'
        : 'Check your connection and retry the verification email.');
  const body = '<div class="auth-verification-screen"><div class="notice" role="status">' +
    '<strong>Check your inbox (and Spam folder)</strong><p>' + detail + '</p></div>' +
    '<p class="muted small">You must verify this email address before Notifications, Receipts, Inbox and Checkout are unlocked.</p>' +
    '<button type="button" class="btn btn-primary btn-block" data-action="resend-verification" data-email="' + esc(email) + '">Resend verification email</button>' +
    '<p class="form-help" id="verification-status" role="status" aria-live="polite"></p>' +
    '<button type="button" class="btn btn-ghost btn-block" data-action="auth-tab" data-tab="login">Back to sign in</button></div>';
  showModal('Verify your email address', body);
  const resend = $('#active-modal [data-action="resend-verification"]');
  if (sent) startAuthCooldown(resend, 60, 'Resend verification email');
}

async function resendVerificationEmail(email, button) {
  const address = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new Error('Enter a valid email address before requesting verification.');
  }
  if (button?.dataset.cooldownUntil && Number(button.dataset.cooldownUntil) > Date.now()) return;
  const status = button?.closest('.modal')?.querySelector('#verification-status') || $('#auth-status');
  const label = 'Resend verification email';
  if (button) {
    button.disabled = true;
    button.classList.add('is-loading');
    button.textContent = 'Sending…';
    button.setAttribute('aria-busy', 'true');
  }
  try {
    const result = await api('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email: address })
    });
    if (status) status.textContent = result.email_sent
      ? 'Verification email sent. Check your inbox and Spam folder. You can request another in 60 seconds.'
      : (result.message || 'If this address belongs to an unverified account, a verification email will be sent.');
    if (result.email_sent) toast('Verification email sent. Check your inbox and Spam folder.', 'success', 6000);
    if (button) startAuthCooldown(button, 60, label);
    return result;
  } catch (error) {
    if (status) status.textContent = error.message || 'The verification email could not be sent. Please try again.';
    if (button) {
      button.disabled = false;
      button.textContent = label;
      button.removeAttribute('aria-busy');
    }
    throw error;
  } finally {
    button?.classList.remove('is-loading');
  }
}

function openAuth(tab = 'login', notice = '') {
  tab = tab === 'signup' ? 'signup' : 'login';
  const noticeMarkup = notice
    ? '<div class="notice auth-context-notice" role="status">' + esc(notice) + '</div>'
    : '';
  const googleMarkup = '<button type="button" class="btn btn-ghost btn-block google-login" data-action="google-login"><span class="google-mark">' + googleIcon() + '</span><span>Continue with Google</span></button>';
  const signupTerms = tab === 'signup'
    ? '<div class="form-field full"><label class="checkbox-row auth-terms-consent"><input id="auth-terms" name="terms" type="checkbox" required aria-required="true"><span>I agree to the <a class="auth-terms-link" href="/terms" target="_blank" rel="noopener noreferrer">WEMABEATZ Terms &amp; Conditions</a> and <a class="auth-terms-link" href="/terms#privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label><p class="field-error" data-auth-error="terms" hidden></p></div>'
    : '';
  const fullNameField = tab === 'signup'
    ? '<div class="form-field full"><label for="auth-full-name">Full legal name</label><input id="auth-full-name" name="full_name" required minlength="2" maxlength="120" autocomplete="name" aria-describedby="auth-full-name-error"><p class="field-error" id="auth-full-name-error" data-auth-error="full_name" hidden></p></div><div class="form-field full"><label for="auth-display-name">Display name (optional)</label><input id="auth-display-name" name="display_name" maxlength="100" autocomplete="nickname" placeholder="Name shown on your WEMABEATZ account"></div>'
    : '';
  const passwordRules = tab === 'signup'
    ? '<div class="auth-password-rules" id="auth-password-rules" aria-live="polite"><span data-password-rule="length">10+ characters</span><span data-password-rule="lowercase">Lowercase letter</span><span data-password-rule="uppercase">Uppercase letter</span><span data-password-rule="number">Number</span></div>'
    : '';
  const confirmField = tab === 'signup'
    ? passwordRules + '<div class="form-field full"><label for="auth-confirm-password">Confirm password</label><input id="auth-confirm-password" name="confirm_password" type="password" required minlength="10" maxlength="256" autocomplete="new-password" aria-describedby="auth-confirm-password-error"><p class="field-error" id="auth-confirm-password-error" data-auth-error="confirm_password" hidden></p></div><div class="form-field"><label for="auth-country">Country</label><input id="auth-country" name="country" value="Zimbabwe" maxlength="80" autocomplete="country-name"></div><div class="form-field"><label for="auth-phone">Phone (optional)</label><input id="auth-phone" name="phone" type="tel" maxlength="32" autocomplete="tel"></div>' + signupTerms
    : '';
  const body = [
    '<div class="feed-tabs auth-tabs" role="tablist" aria-label="Account access">',
    '<button type="button" role="tab" id="auth-tab-login" aria-controls="auth-panel" aria-selected="' + String(tab === 'login') + '" class="chip ' + (tab === 'login' ? 'active' : '') + '" data-action="auth-tab" data-tab="login">Sign in</button>',
    '<button type="button" role="tab" id="auth-tab-signup" aria-controls="auth-panel" aria-selected="' + String(tab === 'signup') + '" class="chip ' + (tab === 'signup' ? 'active' : '') + '" data-action="auth-tab" data-tab="signup">Create account</button>',
    '</div>',
    noticeMarkup,
    '<div class="auth-provider-first">' + googleMarkup + '<div class="divider auth-divider"><span>OR CONTINUE WITH EMAIL</span></div></div>',
    '<div id="auth-panel" role="tabpanel" aria-labelledby="auth-tab-' + tab + '">',
    '<form id="auth-form" novalidate><div class="form-grid">',
    fullNameField,
    '<div class="form-field full"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" required maxlength="200" autocomplete="email" aria-describedby="auth-email-error"><p class="field-error" id="auth-email-error" data-auth-error="email" hidden></p></div>',
    '<div class="form-field full"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" required minlength="' + (tab === 'signup' ? '10' : '8') + '" maxlength="256" autocomplete="' + (tab === 'login' ? 'current-password' : 'new-password') + '" aria-describedby="auth-password-error auth-password-rules"><p class="field-error" id="auth-password-error" data-auth-error="password" hidden></p></div>',
    confirmField,
    '<div class="form-field full"><div class="notice auth-error-box" id="auth-error" role="alert" hidden></div><button class="btn btn-primary btn-block auth-submit-btn" type="submit">' + (tab === 'login' ? 'Sign in' : 'Create account') + '</button></div>',
    '</div></form>',
    '<div id="auth-verification-banner" class="auth-verification-banner" hidden></div></div>',
    tab === 'login' ? '<div class="forgot-wrap"><button type="button" class="text-link" data-action="forgot-password">Forgot password?</button></div>' : '',
    '<p class="form-help" id="auth-status" role="status" aria-live="polite">' + (tab === 'signup' ? 'Use at least 10 characters, including uppercase, lowercase and a number. We will send an email verification link after registration.' : 'Email addresses are not case-sensitive. Unverified accounts must confirm their email before signing in.') + '</p>'
  ].join('');
  showModal('WEMABEATZ account', body);
  const form = $('#auth-form');
  if (!form) throw new Error('The WEMABEATZ account form could not be rendered.');
  wireAuthRealtimeValidation(form);
  let authSubmitInFlight = false;
  const submitAuth = async () => {
    if (authSubmitInFlight) return;
    authSubmitInFlight = true;
    try {
      await handleAuthSubmit(form);
    } catch (error) {
      showAuthError(form, error.message || 'Sign-in could not be completed.');
    } finally {
      authSubmitInFlight = false;
    }
  };
  const submitButton = form.querySelector('button[type="submit"]');
  if (!submitButton) throw new Error('The WEMABEATZ account submit button could not be rendered.');
  submitButton.addEventListener('click', event => {
    event.preventDefault();
    void submitAuth();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void submitAuth();
  });
}
function showAuthError(form, message) {
  const box = form?.querySelector('#auth-error');
  if (box) {
    box.textContent = String(message || 'Your account request could not be completed.');
    box.hidden = false;
  }
  const status = $('#auth-status');
  if (status) status.textContent = String(message || 'Your account request could not be completed.');
}
function setAuthFieldError(form, field, message) {
  const input = form.querySelector('[name="' + field + '"]');
  const error = form.querySelector('[data-auth-error="' + field + '"]');
  if (error) {
    error.textContent = message || '';
    error.hidden = !message;
  }
  if (input) {
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

function wireAuthRealtimeValidation(form) {
  const isSignup = Boolean(form.querySelector('[name="confirm_password"]'));
  if (!isSignup) return;
  const update = () => {
    const fullName = String(form.querySelector('[name="full_name"]')?.value || '').trim();
    const email = String(form.querySelector('[name="email"]')?.value || '').trim();
    const password = String(form.querySelector('[name="password"]')?.value || '');
    const confirm = String(form.querySelector('[name="confirm_password"]')?.value || '');
    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (fullName) setAuthFieldError(form, 'full_name', fullName.length < 2 || fullName.length > 120 ? 'Enter your full legal name (2–120 characters).' : '');
    const displayName = String(form.querySelector('[name="display_name"]')?.value || '').trim();
    if (displayName) setAuthFieldError(form, 'display_name', displayName.length > 100 ? 'Display name must be 100 characters or fewer.' : '');
    if (email) setAuthFieldError(form, 'email', !emailValid || email.length > 200 ? 'Enter a valid email address.' : '');
    if (password) setAuthFieldError(form, 'password', authPasswordError(password));
    const requirements = authPasswordRequirements(password);
    for (const [key, valid] of Object.entries(requirements)) {
      const item = form.querySelector('[data-password-rule="' + key + '"]');
      if (item) {
        item.classList.toggle('is-valid', valid);
        item.setAttribute('aria-label', (valid ? 'Met: ' : 'Not met: ') + item.textContent);
      }
    }
    if (confirm) setAuthFieldError(form, 'confirm_password', confirm !== password ? 'Your passwords do not match.' : '');
    const terms = form.querySelector('[name="terms"]');
    if (terms?.dataset.touched === 'true') {
      setAuthFieldError(form, 'terms', terms.checked ? '' : 'You must agree to the Terms & Conditions and Privacy Policy.');
    }
  };
  form.addEventListener('input', update);
  form.addEventListener('change', event => {
    if (event.target?.name === 'terms') event.target.dataset.touched = 'true';
    update();
  });
}

async function handleAuthSubmit(form) {
  const fd = new FormData(form);
  const email = String(fd.get('email') || '').trim().toLowerCase();
  const password = String(fd.get('password') || '');
  const isSignup = Boolean(form.querySelector('[name="confirm_password"]'));
  const fullName = String(fd.get('full_name') || '').trim();
  const displayName = String(fd.get('display_name') || '').trim();
  const confirm = String(fd.get('confirm_password') || '');
  const terms = form.querySelector('[name="terms"]');
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const errors = [];
  const validate = (field, message) => {
    setAuthFieldError(form, field, message);
    if (message) errors.push(field);
  };
  validate('full_name', isSignup && (fullName.length < 2 || fullName.length > 120) ? 'Enter your full name (2–120 characters).' : '');
  validate('email', !emailValid || email.length > 200 ? 'Enter a valid email address.' : '');
  validate('password', isSignup ? authPasswordError(password) : (password.length < 8 || password.length > 256 ? 'Enter a password between 8 and 256 characters.' : ''));
  if (isSignup) {
    validate('confirm_password', password !== confirm ? 'Your passwords do not match.' : '');
    validate('terms', !fd.has('terms') ? 'You must check the box to agree to the WEMABEATZ Terms & Conditions and Privacy Policy.' : '');
  }
  const errorBox = form.querySelector('#auth-error');
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }
  if (errors.length) {
    form.querySelector('[name="' + errors[0] + '"]')?.focus();
    throw new Error('Please correct the highlighted fields and try again.');
  }
  const submit = form.querySelector('[type="submit"]');
  const originalLabel = isSignup ? 'Create account' : 'Sign in';
  if (submit) {
    submit.disabled = true;
    submit.classList.add('is-loading');
    submit.textContent = isSignup ? 'Creating account…' : 'Signing in…';
    submit.setAttribute('aria-busy', 'true');
  }
  try {
    const payload = isSignup
      ? {
          full_name: fullName,
          display_name: String(fd.get('display_name') || '').trim() || fullName,
          email,
          password,
          country: String(fd.get('country') || 'Zimbabwe').trim() || 'Zimbabwe',
          phone: String(fd.get('phone') || '').trim(),
          terms_accepted: terms?.checked === true,
          terms_version: CONFIG.termsVersion
        }
      : { email, password };
    let result;
    try {
      result = await api('/api/auth/' + (isSignup ? 'register' : 'login'), {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!isSignup && error.code === 'EMAIL_NOT_VERIFIED') {
        const banner = form.querySelector('#auth-verification-banner');
        if (banner) {
          banner.innerHTML = '<div class="notice" role="alert"><strong>Verify your email to sign in.</strong><p>Check your inbox and Spam folder. You can request a new verification message below.</p>' +
            '<button type="button" class="btn btn-primary btn-block" data-action="resend-verification" data-email="' + esc(email) + '">Resend verification email</button>' +
            '<p class="form-help" id="verification-status" role="status" aria-live="polite"></p></div>';
          banner.hidden = false;
        }
        const status = $('#auth-status');
        if (status) status.textContent = 'This account has not verified its email address yet.';
        return;
      }
      if (error instanceof TypeError || !error.status) {
        throw new Error('Network connection failed. Check your internet connection and try again.');
      }
      throw error;
    }
    if (result?.ok !== true || !result?.user) {
      throw new Error('The authentication service did not confirm the account request. Please try again.');
    }
    if (isSignup) {
      closeModal();
      showVerificationNotice(email, result.verification_email_sent === true, result.verification_email_error);
      return;
    }
    await refreshUser();
    closeModal();
    const destination = result.redirect === '/admin' && state.isAdmin ? '/admin' : '/account';
    toast('Signed in to WEMABEATZ successfully.', 'success', 6500);
    window.location.assign(destination);
  } finally {
    if (submit?.isConnected) {
      submit.disabled = false;
      submit.classList.remove('is-loading');
      submit.removeAttribute('aria-busy');
      submit.textContent = originalLabel;
    }
  }
}
function forgotPassword() {
  showModal('Reset your password', '<form id="reset-form" novalidate><p class="muted small">Enter your account email. We will send a secure reset link if a matching account exists.</p><div class="form-field"><label for="reset-email">Email address</label><input id="reset-email" type="email" name="email" required maxlength="200" autocomplete="email" aria-describedby="reset-email-error"><p class="field-error" id="reset-email-error" data-reset-error hidden></p></div><button class="btn btn-primary btn-block auth-submit-btn" type="submit">Send reset email</button><p class="form-help" id="reset-status" role="status" aria-live="polite"></p></form>');
}
async function handlePasswordUpdate(form) {
  const fd = new FormData(form);
  const password = String(fd.get('password') || '');
  const confirm = String(fd.get('confirm_password') || '');
  const token = String(fd.get('token') || '');
  const passwordError = authPasswordError(password);
  if (passwordError) throw new Error(passwordError);
  if (password !== confirm) throw new Error('Your password confirmation does not match.');
  if (token.length < 20) throw new Error('This password reset link is missing or expired. Request another reset email.');
  const button = form.querySelector('[type="submit"]');
  const label = 'Update password';
  if (button) {
    button.disabled = true;
    button.classList.add('is-loading');
    button.textContent = 'Updating password…';
    button.setAttribute('aria-busy', 'true');
  }
  try {
    await api('/api/auth/reset', {
      method: 'POST',
      body: JSON.stringify({ token, password, confirm_password: confirm })
    });
    closeModal();
    toast('Your password has been updated. Sign in with your new password.', 'success', 6500);
    window.location.assign('/account');
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      button.textContent = label;
    }
  }
}
async function handleReset(form) {
  const email = String(new FormData(form).get('email') || '').trim().toLowerCase();
  const error = form.querySelector('[data-reset-error]');
  const status = form.querySelector('#reset-status');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    if (error) {
      error.textContent = 'Enter a valid email address.';
      error.hidden = false;
    }
    form.querySelector('[name="email"]')?.focus();
    return;
  }
  if (error) error.hidden = true;
  const button = form.querySelector('[type="submit"]');
  const label = 'Send reset email';
  if (button) {
    button.disabled = true;
    button.classList.add('is-loading');
    button.textContent = 'Sending…';
    button.setAttribute('aria-busy', 'true');
  }
  try {
    await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email }) });
    if (status) status.textContent = 'If an account matches that address, a secure reset link has been requested. Check your inbox and Spam folder. You can request another link in 60 seconds.';
    if (button) startAuthCooldown(button, 60, label);
    toast('Password reset request submitted.', 'success');
  } catch (requestError) {
    const message = requestError instanceof TypeError || !requestError.status
      ? 'Network connection failed. Check your connection and try again.'
      : (requestError.message || 'The reset email could not be sent. Please try again.');
    if (status) status.textContent = message;
    if (button) {
      button.disabled = false;
      button.textContent = label;
      button.removeAttribute('aria-busy');
    }
    throw new Error(message);
  } finally {
    button?.classList.remove('is-loading');
  }
}
async function refreshUser() {
  state.user = null;
  state.profile = null;
  state.isAdmin = false;
  state.accountSuspended = false;
  const identity = await api('/api/auth/session');
  if (!identity?.authenticated || !identity.user) {
    state.favourites = new Set();
    state.likes = new Set();
    state.notifications = [];
    return;
  }
  const user = identity.user;
  state.user = { ...user, user_metadata: { full_name: user.full_name || '' } };
  state.profile = { ...user, is_verified: Boolean(user.email_verified), is_suspended: false };
  state.isAdmin = ['admin', 'super_admin'].includes(user.role);
  await loadEngagement();
}

async function loadEngagement() {
  if (!state.user) {
    state.favourites = new Set();
    state.likes = new Set();
    state.notifications = [];
    return;
  }
  try {
    const [engagement, orders] = await Promise.all([
      api('/api/engagement'),
      api('/api/commerce/orders')
    ]);
    state.favourites = new Set(engagement.favorites || []);
    state.likes = new Set(engagement.likes || []);
    state.notifications = orders.notifications || [];
  } catch (error) {
    state.favourites = new Set();
    state.likes = new Set();
    state.notifications = [];
    if (![401, 403].includes(Number(error.status))) {
      console.warn('[WEMABEATZ] D1 account engagement could not be loaded:', error.message || error);
    }
  }
}

async function loadAccountData() {
  if (!state.user) return;
  const host=$('#account-orders');
  try {
    const data=await api('/api/commerce/orders');
    const orders=data.orders||[];
    const items=data.order_items||[];
    const inboxHost=$('#account-inbox');
    const inbox=[...(data.inbox||[]).map(item=>({...item,source:'inbox'})),...(data.notifications||[]).map(item=>({...item,source:'notification'}))]
      .sort((left,right)=>new Date(right.created_at||0)-new Date(left.created_at||0));
    state.notifications=data.notifications||[];
    if(inboxHost)inboxHost.innerHTML=inbox.length?inbox.slice(0,20).map(item=>
      '<article class="order-card"><strong>'+esc(item.title||'WEMABEATZ update')+'</strong><p class="small muted">'+esc(item.body||'')+'</p><p class="small muted">'+date(item.created_at)+(item.read_at?' · Read':' · Unread')+'</p></article>'
    ).join(''):'<p class="muted">Your WEMABEATZ messages and notifications will appear here.</p>';
    const licensed=orders.filter(order=>order.paid_and_approved).reduce((sum,order)=>sum+items.filter(item=>item.order_id===order.id).length,0);
    const kpis=$('#account-kpis');
    if(kpis)kpis.innerHTML=
      '<div class="kpi"><strong>'+licensed+'</strong><span>Licensed beats</span></div>'+
      '<div class="kpi"><strong>'+orders.length+'</strong><span>Orders</span></div>'+
      '<div class="kpi"><strong>'+orders.filter(order=>order.paid_and_approved&&order.receipt_number).length+'</strong><span>Receipts issued</span></div>'+
      '<div class="kpi"><strong>'+(state.profile?.email_verified?'Verified':'Unverified')+'</strong><span>Account status</span></div>';
    if(host)host.innerHTML=orders.length?orders.map(order=>{
      const orderItems=items.filter(item=>item.order_id===order.id);
      const approved=order.paid_and_approved===true;
      const paymentStatus=order.payment_verification_status||'NOT_SUBMITTED';
      const workflow=order.workflow_status||'PENDING';
      const paidLabel=approved?'Verified · '+money(order.total_cents):'Not confirmed';
      const itemMarkup=orderItems.map(item=>{
        const terms=approved?'<details class="purchase-terms"><summary>View saved licence terms</summary><p class="small">'+esc(item.terms_snapshot||'Terms snapshot unavailable.')+'</p></details>':'';
        const licenceDownload=approved
          ? '<button class="btn btn-sm btn-ghost" data-action="account-download-license" data-order="'+esc(order.id)+'" data-item="'+esc(item.id)+'">Download licence PDF</button>'
          : '';
        const files=approved
          ? (item.has_mp3?'<button class="btn btn-sm btn-ghost" data-action="download-file" data-item="'+esc(item.id)+'" data-type="mp3">Download MP3</button>':'')+
            (item.has_wav?'<button class="btn btn-sm btn-ghost" data-action="download-file" data-item="'+esc(item.id)+'" data-type="wav">Download WAV</button>':'')+
            (item.has_stems?'<button class="btn btn-sm btn-ghost" data-action="download-file" data-item="'+esc(item.id)+'" data-type="stems">Download stems</button>':'')
          : '';
        return '<div class="purchased-item"><strong>'+esc(item.beat_title)+' · '+esc(item.license_name)+'</strong><p class="small muted">'+money(item.unit_price_cents)+' · '+(approved?'Licence active':'Access pending payment approval')+'</p>'+terms+'<div class="hero-ctas">'+licenceDownload+files+'</div></div>';
      }).join('');
      const receipt=approved&&order.receipt_number
        ? '<button class="btn btn-sm btn-primary" data-action="account-download-receipt" data-order="'+esc(order.id)+'">Download receipt PDF</button>'
        : '';
      const rejection=order.rejection_reason?'<p class="small error-text">Review note: '+esc(order.rejection_reason)+'</p>':'';
      return '<article class="order-card" id="purchase-'+esc(order.id)+'"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><strong>'+esc(order.order_code)+'</strong><span class="status-pill">'+esc(workflow)+'</span></div>'+
        '<p class="small muted">'+date(order.created_at)+' · '+(approved?money(order.total_cents)+' paid':'Order total '+money(order.total_cents))+' · Payment: '+esc(paymentStatus)+'</p>'+
        '<p class="small muted">Payment method: '+esc(order.payment_method||'Not submitted')+' · Approval: '+esc(workflow)+' · Documents: '+esc(order.document_status||'NOT_ISSUED')+'</p>'+
        (order.receipt_number&&approved?'<p class="small gold">Receipt '+esc(order.receipt_number)+'</p>':'')+rejection+
        '<div class="small muted" style="margin-top:12px">'+itemMarkup+'</div>'+
        (approved?'<div class="hero-ctas">'+receipt+'</div>':'<p class="notice small">Your purchase is pending verification and approval. Receipts, signed agreements and download links remain locked until WEMABEATZ confirms the payment.</p>')+
        '</article>';
    }).join(''):'<p class="muted">You have no purchases yet. Orders will appear here once created.</p>';
  } catch(error) {
    if(host)host.textContent=error.message||'Purchase history is temporarily unavailable.';
  }
}

async function loadAccountOrderForDocuments(orderId) {
  const data=await api('/api/commerce/orders');
  const order=(data.orders||[]).find(item=>item.id===orderId);
  if(!order||order.paid_and_approved!==true||!order.receipt_number)throw new Error('This order has not been verified and approved. Documents remain locked.');
  const items=(data.order_items||[]).filter(item=>item.order_id===order.id);
  return {order,items};
}

async function downloadAccountReceipt(orderId) {
  const {order,items}=await loadAccountOrderForDocuments(orderId);
  await downloadPurchaseTicket({
    ...order,
    status:'approved',
    customer_name:order.customer_snapshot?.legal_name||order.customer_snapshot?.full_name||state.profile?.full_name||'Verified customer',
    payment_reference:order.customer_reference||'Recorded in account',
    items:items.map(item=>({title:item.beat_title,license_name:item.license_name}))
  });
}

async function downloadAccountLicence(orderId,itemId) {
  const {order,items}=await loadAccountOrderForDocuments(orderId);
  const item=items.find(entry=>entry.id===itemId);
  if(!item)throw new Error('The purchased licence item was not found.');
  await downloadLicenceAgreement({
    order:{...order,status:'approved',ticket_code:order.receipt_number},
    ticketCode:order.receipt_number,
    beat_title:item.beat_title,
    license_name:item.license_name,
    terms_version:item.terms_version,
    terms_snapshot:item.terms_snapshot,
    buyer_name:order.customer_snapshot?.legal_name||state.profile?.full_name||'Verified customer',
    buyer_signature_name:order.buyer_signature_name||order.customer_snapshot?.legal_name||'',
    signed_at:order.terms_accepted_at||order.created_at,
    price_cents:item.unit_price_cents
  });
}

async function uploadOrderDeliveryFile(file, purpose, beatId, mediaType) {
  await uploadD1R2File(file, purpose, mediaType, null, beatId);
  return true;
}

function openOrderDeliveryModal(orderId,beatId,licenseCode,title,hasMp3,hasWav){
  if(!state.isAdmin)return toast('Administrator access is required.','error');
  const premium=licenseCode==='premium';
  const body='<form id="order-beat-media-form"><input type="hidden" name="order_id" value="'+esc(orderId)+'"><input type="hidden" name="beat_id" value="'+esc(beatId)+'"><input type="hidden" name="license_code" value="'+esc(licenseCode)+'"><input type="hidden" name="has_mp3" value="'+String(hasMp3)+'"><input type="hidden" name="has_wav" value="'+String(hasWav)+'"><p class="small muted">Attach the original licensed delivery files for <strong>'+esc(title)+'</strong>. These files are private. MP3 enables Basic; Premium requires MP3 and WAV. Downloads unlock after payment approval.</p><div class="form-grid">'+
    adminFileField('fulfil_master_mp3','Original master MP3'+(hasMp3?' (optional replacement)':' · required'),'audio/mpeg,.mp3',false,'Private delivery file · max 100 MiB')+
    (premium?adminFileField('fulfil_master_wav','Original master WAV'+(hasWav?' (optional replacement)':' · required'),'audio/wav,audio/x-wav,.wav',false,'Private Premium delivery file · max 100 MiB'):'')+
    adminFileField('fulfil_stems','Trackout stems ZIP/RAR/7Z (optional Premium add-on)','.zip,.rar,.7z,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-7z-compressed',false,'Private stems archive · max 100 MiB')+
    '</div><p class="form-help" id="admin-upload-status">Choose the original files. Files above 6 MiB use resumable transfer with progress and retry.</p><div id="admin-upload-progress" class="admin-upload-progress" hidden><progress id="admin-upload-progress-bar" max="100" value="0"></progress><p id="admin-upload-progress-label" aria-live="polite"></p><button type="button" class="btn btn-sm btn-ghost" data-action="cancel-admin-upload" hidden>Cancel upload</button></div><button type="submit" class="btn btn-primary btn-block">Upload and attach to order</button></form>';
  showModal('Attach delivery files · '+title,body);
}

async function saveOrderDeliveryMedia(form) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  const fd = new FormData(form);
  const beatId = String(fd.get('beat_id') || '');
  const licenseCode = String(fd.get('license_code') || '');
  const hasMp3 = fd.get('has_mp3') === 'true';
  const hasWav = fd.get('has_wav') === 'true';
  const premium = licenseCode === 'premium';
  const mp3 = adminFileFor('fulfil_master_mp3', fd);
  const wav = adminFileFor('fulfil_master_wav', fd);
  const stems = adminFileFor('fulfil_stems', fd);
  if (!mp3?.size && !wav?.size && !stems?.size) throw new Error('Choose at least one delivery file to attach.');
  if (mp3 && (!/\.mp3$/i.test(mp3.name) || mp3.size > 100 * 1024 * 1024 || !['audio/mpeg', 'audio/mp3'].includes(inferUploadMime(mp3)))) throw new Error('Master MP3 must be a valid MP3 file no larger than 100 MiB.');
  if (wav && (!/\.wav$/i.test(wav.name) || wav.size > 100 * 1024 * 1024 || !['audio/wav', 'audio/x-wav'].includes(inferUploadMime(wav)))) throw new Error('Master WAV must be a valid WAV file no larger than 100 MiB.');
  if (stems && (!/\.(zip|rar|7z)$/i.test(stems.name) || stems.size > 100 * 1024 * 1024)) throw new Error('Stems must be a ZIP, RAR or 7Z archive no larger than 100 MiB.');
  if (!hasMp3 && !mp3) throw new Error('Upload the original MP3 master before confirming this order.');
  if (premium && !hasWav && !wav) throw new Error('This Premium order also requires the original WAV master.');
  if (stems && !(hasWav || wav)) throw new Error('Stems can only be attached when a Premium WAV master exists.');
  const button = form.querySelector('[type="submit"]');
  if (button) { button.disabled = true; button.textContent = 'Uploading delivery media…'; }
  try {
    if (mp3) await uploadOrderDeliveryFile(mp3, 'beat-masters', beatId, 'mp3');
    if (wav) await uploadOrderDeliveryFile(wav, 'beat-masters', beatId, 'wav');
    if (stems) await uploadOrderDeliveryFile(stems, 'beat-stems', beatId, 'stems');
    clearAdminFiles(form);
    resetAdminUploadProgress('Delivery files are attached in D1/R2.');
    closeModal();
    await refreshCatalog();
    await loadAdminTab();
    toast('Original delivery files attached. The order can now be reviewed after payment verification.', 'success', 6500);
  } finally {
    if (button?.isConnected) { button.disabled = false; button.textContent = 'Upload and attach to order'; }
    adminUploadCancelRequested = false;
  }
}

async function loadAdminUsers(search='') {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const params=new URLSearchParams();
  if(search)params.set('q',search);
  const role=$('#admin-user-role-filter')?.value||'';
  const status=$('#admin-user-status-filter')?.value||'';
  if(role)params.set('role',role);
  if(status)params.set('status',status);
  const data=await api('/api/admin/users'+(params.size?'?'+params.toString():''));
  const host=$('#admin-users-table');
  if(!host)return;
  host.innerHTML=(data.users||[]).length?(data.users||[]).map(user=>{
    const statusLabel=user.account_status|| (user.is_suspended?'suspended':'active');
    return '<article class="order-card admin-user-row"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><strong>'+esc(user.legal_name||user.full_name)+'</strong><p class="small muted">'+esc(user.display_name||user.full_name)+' · '+esc(user.member_code||'')+'</p></div><span class="status-pill">'+esc(user.role)+' · '+esc(statusLabel)+'</span></div>'+
      '<p class="small muted">'+esc(user.email)+' · '+esc(user.phone||'No phone')+' · '+esc(user.country||'Zimbabwe')+'</p>'+
      '<p class="small muted">'+(user.email_verified?'Email verified':'Email not verified')+' · '+Number(user.total_orders||0)+' orders · Joined '+date(user.created_at)+' · Last active '+date(user.last_active_at||user.last_login_at)+'</p>'+
      '<div class="hero-ctas"><button class="btn btn-sm btn-ghost" data-action="admin-edit-user" data-user="'+esc(user.id)+'">Edit profile &amp; role</button>'+
      '<button class="btn btn-sm btn-ghost" data-action="admin-toggle-user-status" data-user="'+esc(user.id)+'" data-status="'+(statusLabel==='suspended'?'active':'suspended')+'">'+(statusLabel==='suspended'?'Reactivate':'Suspend')+'</button>'+
      '<button class="btn btn-sm btn-ghost" data-action="admin-user-password-reset" data-user="'+esc(user.id)+'">Send password reset</button></div></article>';
  }).join(''):'<p class="muted">No users match the selected filters.</p>';
  host.dataset.count=String(data.count||0);
}

async function openAdminUserEditor(userId) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const data=await api('/api/admin/users');
  const user=(data.users||[]).find(item=>item.id===userId);
  if(!user)throw new Error('User record not found.');
  const billing=user.billing||{};
  const roleOptions=['user','admin'].map(role=>'<option value="'+role+'" '+(user.role===role?'selected':'')+'>'+role+'</option>').join('');
  const html='<form id="admin-user-form" class="form-grid"><input type="hidden" name="user_id" value="'+esc(user.id)+'">'+
    '<div class="form-field full"><label>Full legal name</label><input name="full_name" required minlength="2" maxlength="120" value="'+esc(user.legal_name||user.full_name)+'"></div>'+
    '<div class="form-field full"><label>Display name</label><input name="display_name" maxlength="100" value="'+esc(user.display_name||'')+'"></div>'+
    '<div class="form-field full"><label>Email (sign-in identity)</label><input value="'+esc(user.email)+'" readonly></div>'+
    '<div class="form-field"><label>Phone</label><input name="phone" maxlength="32" value="'+esc(user.phone||'')+'"></div>'+
    '<div class="form-field"><label>Country</label><input name="country" maxlength="80" value="'+esc(user.country||'Zimbabwe')+'"></div>'+
    '<div class="form-field"><label>Role</label><select name="role" '+(user.role==='super_admin'?'disabled':'')+'>'+roleOptions+'</select></div>'+
    '<div class="form-field"><label>Account status</label><select name="account_status"><option value="active" '+(user.account_status!=='suspended'?'selected':'')+'>Active</option><option value="suspended" '+(user.account_status==='suspended'?'selected':'')+'>Suspended</option></select></div>'+
    '<div class="form-field full"><label>Billing name</label><input name="billing_name" maxlength="120" value="'+esc(billing.billing_name||'')+'"></div>'+
    '<div class="form-field full"><label>Company</label><input name="company" maxlength="120" value="'+esc(billing.company||'')+'"></div>'+
    '<div class="form-field full"><label>Address line 1</label><input name="address_line1" maxlength="180" value="'+esc(billing.address_line1||'')+'"></div>'+
    '<div class="form-field full"><label>Address line 2</label><input name="address_line2" maxlength="180" value="'+esc(billing.address_line2||'')+'"></div>'+
    '<div class="form-field"><label>City</label><input name="city" maxlength="120" value="'+esc(billing.city||'')+'"></div>'+
    '<div class="form-field"><label>Province</label><input name="province" maxlength="120" value="'+esc(billing.province||'')+'"></div>'+
    '<div class="form-field"><label>Postal code</label><input name="postal_code" maxlength="120" value="'+esc(billing.postal_code||'')+'"></div>'+
    '<div class="form-field"><label>Tax ID</label><input name="tax_id" maxlength="80" value="'+esc(billing.tax_id||'')+'"></div>'+
    '<div class="form-field full"><button class="btn btn-primary btn-block" type="submit">Save user changes</button><p class="form-help" id="admin-user-save-status" aria-live="polite"></p></div></form>';
  showModal('Edit user · '+user.email,html);
}

async function saveAdminUser(form) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const fd=new FormData(form);
  const userId=String(fd.get('user_id')||'');
  const billing={
    billing_name:String(fd.get('billing_name')||'').trim(),company:String(fd.get('company')||'').trim(),
    address_line1:String(fd.get('address_line1')||'').trim(),address_line2:String(fd.get('address_line2')||'').trim(),
    city:String(fd.get('city')||'').trim(),province:String(fd.get('province')||'').trim(),
    postal_code:String(fd.get('postal_code')||'').trim(),country:String(fd.get('country')||'Zimbabwe').trim()||'Zimbabwe',
    tax_id:String(fd.get('tax_id')||'').trim()
  };
  const result=await api('/api/admin/users/'+encodeURIComponent(userId),{
    method:'PUT',
    body:JSON.stringify({
      full_name:String(fd.get('full_name')||'').trim(),display_name:String(fd.get('display_name')||'').trim(),
      phone:String(fd.get('phone')||'').trim(),country:billing.country,billing,
      role:String(fd.get('role')||'user'),account_status:String(fd.get('account_status')||'active')
    })
  });
  closeModal();
  await loadAdminTab();
  toast('User record updated and audit logged.','success');
  return result;
}

async function toggleAdminUserStatus(userId,status) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const list=await api('/api/admin/users');
  const user=(list.users||[]).find(row=>row.id===userId);
  if(!user)throw new Error('User record not found.');
  if(!window.confirm((status==='suspended'?'Suspend':'Reactivate')+' '+user.email+'?'))return;
  await api('/api/admin/users/'+encodeURIComponent(userId),{
    method:'PUT',
    body:JSON.stringify({
      full_name:user.legal_name||user.full_name,
      display_name:user.display_name||user.full_name,
      phone:user.phone||'',
      country:user.country||'Zimbabwe',
      billing:user.billing||{},
      account_status:status
    })
  });
  await loadAdminTab();
  toast(status==='suspended'?'User suspended and active sessions revoked.':'User reactivated.','success');
}

async function sendAdminPasswordReset(userId) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  if(!window.confirm('Send a secure password-reset email to this user?'))return;
  await api('/api/admin/users/'+encodeURIComponent(userId)+'/password-reset',{method:'POST',body:JSON.stringify({})});
  toast('Password reset email sent.','success');
}

async function loadAdminDocuments() {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const data=await api('/api/admin/documents');
  const host=$('#admin-documents');
  if(!host)return;
  const receipts=(data.receipts||[]).map(doc=>
    '<article class="order-card"><strong>Receipt '+esc(doc.receipt_number)+'</strong><p class="small muted">'+esc(doc.order_code)+' · '+esc(doc.buyer_name)+' · '+esc(doc.buyer_email)+' · '+esc(doc.status)+'</p><p class="small muted">Registry: '+esc(doc.registry_status||'legacy')+' · Issued '+date(doc.issued_at||doc.created_at)+'</p><button class="btn btn-sm btn-ghost" data-action="admin-download-document" data-type="receipt" data-document="'+esc(doc.id)+'">Download receipt PDF</button><button class="btn btn-sm btn-ghost" data-action="admin-reissue-document" data-type="receipt" data-document="'+esc(doc.id)+'">Reissue receipt</button></article>'
  ).join('');
  const licences=(data.licences||[]).map(doc=>
    '<article class="order-card"><strong>Licence '+esc(doc.document_number)+'</strong><p class="small muted">'+esc(doc.order_code)+' · '+esc(doc.beat_title||doc.licence_name||'Beat licence')+' · '+esc(doc.buyer_name)+' · '+esc(doc.buyer_email)+'</p><p class="small muted">'+esc(doc.agreement_version||doc.terms_version||'legacy')+' · '+esc(doc.status)+'</p><button class="btn btn-sm btn-ghost" data-action="admin-download-document" data-type="licence" data-document="'+esc(doc.id)+'">Download licence PDF</button><button class="btn btn-sm btn-ghost" data-action="admin-reissue-document" data-type="licence" data-document="'+esc(doc.id)+'">Reissue licence</button></article>'
  ).join('');
  const acceptances=(data.acceptances||[]).map(item=>
    '<div class="order-card"><strong>'+esc(item.agreement_id)+' · '+esc(item.agreement_version)+'</strong><p class="small muted">'+esc(item.email)+' · '+esc(item.acceptance_type)+' · '+date(item.accepted_at)+'</p></div>'
  ).join('');
  const signatures=(data.signatures||[]).map(item=>
    '<div class="order-card"><strong>'+esc(item.signer_legal_name)+'</strong><p class="small muted">'+esc(item.email)+' · '+esc(item.signature_type)+' · '+esc(item.agreement_version)+' · '+date(item.signed_at)+'</p></div>'
  ).join('');
  const reissues=(data.reissues||[]).map(item=>
    '<div class="order-card"><strong>'+esc(item.reissue_number)+'</strong><p class="small muted">'+esc(item.document_type)+' · '+esc(item.status)+' · '+date(item.created_at)+'</p><p class="small muted">'+esc(item.error_log||'Append-only reissue record.')+'</p></div>'
  ).join('');
  host.innerHTML='<h3>Receipts</h3>'+(receipts||'<p class="muted">No receipts have been issued.</p>')+
    '<h3 style="margin-top:24px">Licence agreements</h3>'+(licences||'<p class="muted">No licence agreements have been issued.</p>')+
    '<h3 style="margin-top:24px">Agreement acceptances</h3>'+(acceptances||'<p class="muted">No acceptance records found.</p>')+
    '<h3 style="margin-top:24px">Electronic signatures</h3>'+(signatures||'<p class="muted">No signature records found.</p>')+
    '<h3 style="margin-top:24px">Document reissue history</h3>'+(reissues||'<p class="muted">No document reissues recorded.</p>');
}

async function downloadAdminDocument(type,documentId) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const doc=await api('/api/admin/documents/'+encodeURIComponent(type)+'/'+encodeURIComponent(documentId));
  if(type==='receipt'){
    await downloadPurchaseTicket({
      ...doc.order,
      receipt_number:doc.receipt_number,
      customer_name:doc.order.customer_name||doc.order.buyer_name,
      payment_reference:doc.order.payment_reference,
      status:doc.order.status,
      workflow_status:doc.order.workflow_status,
      payment_verification_status:doc.order.payment_verification_status,
      items:doc.order.items||[]
    });
    return;
  }
  await downloadLicenceAgreement({
    order:{...doc.order,status:doc.order.status,workflow_status:doc.order.workflow_status,
      payment_verification_status:doc.order.payment_verification_status},
    ticketCode:doc.order.receipt_number,
    ...doc.licence
  });
}

async function reissueAdminDocument(type,documentId) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const note=String(window.prompt('Why is this original document being reissued?','Customer requested another copy.')||'').trim();
  if(note.length<5)throw new Error('Enter a reason of at least 5 characters.');
  await api('/api/admin/documents/'+encodeURIComponent(type)+'/'+encodeURIComponent(documentId)+'/reissue',{
    method:'POST',body:JSON.stringify({reason:note})
  });
  await loadAdminDocuments();
  toast('A new document reissue record has been created. The original document was not changed.','success');
}

async function loadAdminTab() {
  if (!state.isAdmin) return;
  if (state.adminTab === 'users') {
    const host=$('#admin-users-table');
    if(host)host.textContent='Loading registered users…';
    try {
      await loadAdminUsers('');
      const form=$('#admin-users-search');
      if(form&&!form.dataset.wired){
        form.dataset.wired='true';
        form.addEventListener('submit',event=>{
          event.preventDefault();
          const query=String(new FormData(form).get('q')||'').trim();
          loadAdminUsers(query).catch(error=>{const target=$('#admin-users-table');if(target)target.textContent=error.message||'User list unavailable.';});
        });
      }
    } catch(error) {
      if(host)host.textContent=error.message||'User records could not be loaded.';
    }
    return;
  }
  if (state.adminTab === 'documents') {
    const host=$('#admin-documents');
    if(host)host.textContent='Loading document records…';
    try { await loadAdminDocuments(); }
    catch(error) { if(host)host.textContent=error.message||'Document registry could not be loaded.'; }
    return;
  }
  if (state.adminTab === 'youtube') {
    let drafts = [];
    let loadError = null;
    try {
      const response = await api('/api/admin/youtube-drafts');
      drafts = response.drafts || [];
    } catch (error) { loadError = error; }
    const host = $('#youtube-draft-queue');
    if (host) host.innerHTML = loadError
      ? '<p class="notice" role="alert">The D1 YouTube draft queue could not be loaded: ' + esc(loadError.message) + '</p>'
      : drafts.map(item => {
          const tags = Array.isArray(item.artist_tags) ? item.artist_tags.join(', ') : '';
          return '<article class="youtube-queue-row"><img src="' + esc(item.thumbnail_url || '/assets/brand-logo.webp') + '" alt="" loading="lazy"><div class="youtube-queue-copy"><strong>' + esc(item.clean_title || item.title) + '</strong><p class="small muted">' + esc(item.video_id) + ' · ' + esc(item.genre || 'Traphall') + (item.bpm ? ' · ' + esc(item.bpm) + ' BPM' : '') + (item.musical_key ? ' · ' + esc(item.musical_key) : '') + '</p><p class="small muted">' + esc(tags) + ' · ' + esc(item.metadata_source || 'YouTube') + '</p><a class="text-link" href="' + esc(item.video_url) + '" target="_blank" rel="noopener noreferrer">Open source video</a></div><span class="status-pill">' + esc(item.status) + '</span></article>';
        }).join('') || '<p class="muted">No YouTube drafts saved yet. Fetch a public video above to create the first D1 draft.</p>';
  }
  if (state.adminTab === 'beats') {
    let data = [];
    let error = null;
    try {
      const response = await api('/api/admin/beats');
      data = response.beats || [];
    } catch (caught) { error = caught; }
    state.adminBeats = data || [];
    const host = $('#admin-beat-inventory');
    if (host) host.innerHTML = error ? 'Unable to load D1 beat inventory: ' + esc(error.message) : (data || []).map(beat =>
      '<article class="order-card"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><strong>' + esc(beat.title) + '</strong><p class="small muted">' + esc(beat.slug) + ' · ' + esc(beat.genre || '') + ' · ' + esc(beat.status) + '</p><p class="small muted">' +
      (beat.beat_licenses || []).filter(license => license.is_active).map(license => esc(license.license_code) + ' ' + money(license.price_cents)).join(' · ') +
      '</p><p class="small muted">Media: ' + (beat.has_mp3 ? 'MP3 ready' : 'MP3 missing') + ' · ' + (beat.has_wav ? 'WAV ready' : 'WAV missing') + ' · ' + (beat.has_stems ? 'Stems ready' : 'No stems') + '</p></div><div class="hero-ctas"><button class="btn btn-sm btn-ghost" data-action="edit-beat" data-beat="' + esc(beat.id) + '">Edit details</button><button class="btn btn-sm btn-ghost" data-action="attach-beat-media" data-beat="' + esc(beat.id) + '" data-title="' + esc(beat.title) + '" data-has-mp3="' + String(Boolean(beat.has_mp3)) + '" data-has-wav="' + String(Boolean(beat.has_wav)) + '" data-premium="' + String((beat.beat_licenses || []).some(license => license.is_active && license.license_code === 'premium')) + '">Attach / replace media</button>' +
      (beat.status === 'published' ? '<button class="btn btn-sm btn-ghost" data-action="feature-beat" data-beat="' + esc(beat.id) + '" data-featured="' + String(Boolean(beat.is_featured)) + '">' + (beat.is_featured ? 'Remove feature' : 'Feature') + '</button><button class="btn btn-sm btn-ghost" data-action="beat-visibility" data-beat="' + esc(beat.id) + '" data-published="false">Unpublish</button>' :
      '<button class="btn btn-sm btn-primary" data-action="beat-visibility" data-beat="' + esc(beat.id) + '" data-published="true">Publish</button>') +
      '<button class="btn btn-sm btn-ghost" data-action="beat-exclusive" data-beat="' + esc(beat.id) + '" data-sold="' + String(Boolean(beat.exclusive_sold)) + '">' + (beat.exclusive_sold ? 'Exclusive sold · locked' : 'Mark exclusive sold') + '</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="beat-archive" data-beat="' + esc(beat.id) + '">Archive</button>' +
      '</div></div></article>'
    ).join('') || '<p class="muted">No beats are currently recorded in D1.</p>';
  }
  if (state.adminTab === 'orders') {
    let orders=[];
    let loadError=null;
    try {
      const query=String($('#admin-orders-query')?.value||'').trim();
      const result=await api('/api/commerce/admin/orders'+(query?'?q='+encodeURIComponent(query):''));
      orders=result.orders||[];
    } catch(error) { loadError=error; }
    const host=$('#admin-orders');
    if(host){
      host.innerHTML=loadError?'Unable to load D1 orders: '+esc(loadError.message):
        orders.map(order=>{
          const items=(order.items||[]).map(item=>'<div class="purchased-item"><strong>'+esc(item.beat_title)+' · '+esc(item.license_name)+'</strong><p class="small muted">'+money(item.unit_price_cents)+' · '+esc(item.license_code||'')+' · '+esc(item.terms_version||'')+'</p></div>').join('');
          const pending=order.workflow_status==='PAYMENT_SUBMITTED'&&order.payment_verification_status==='PENDING';
          const verified=order.payment_verification_status==='VERIFIED'&&order.workflow_status==='ADMIN_REVIEW';
          const awaitingReview=order.workflow_status==='PAYMENT_VERIFIED'&&order.payment_verification_status==='VERIFIED';
          const proof=order.proof_object_key
            ? '<button class="btn btn-sm btn-ghost" data-action="admin-payment-proof" data-payment="'+esc(order.id)+'">View payment proof</button>'
            : '<span class="small muted">Payment proof not uploaded</span>';
          const review=pending
            ? '<div class="hero-ctas"><button class="btn btn-sm btn-primary" data-action="admin-verify-payment" data-order="'+esc(order.id)+'">Verify payment</button><button class="btn btn-sm btn-ghost" data-action="admin-review-payment" data-order="'+esc(order.id)+'" data-approve="false">Reject submission</button></div>'
            : awaitingReview
              ? '<div class="hero-ctas"><button class="btn btn-sm btn-primary" data-action="admin-move-order-review" data-order="'+esc(order.id)+'">Move to admin review</button><button class="btn btn-sm btn-ghost" data-action="admin-review-payment" data-order="'+esc(order.id)+'" data-approve="false">Reject verified payment</button></div>'
              : verified
                ? '<div class="hero-ctas"><button class="btn btn-sm btn-primary" data-action="admin-review-payment" data-order="'+esc(order.id)+'" data-approve="true">Approve order &amp; issue documents</button><button class="btn btn-sm btn-ghost" data-action="admin-review-payment" data-order="'+esc(order.id)+'" data-approve="false">Reject order</button></div>'
                : '';
          const investigation=order.workflow_status!=='REFUNDED'&&order.workflow_status!=='CANCELLED'
            ? '<button class="btn btn-sm btn-ghost" data-action="admin-investigate-order" data-order="'+esc(order.id)+'">Flag / investigate</button>'
            : '';
          const refund=['APPROVED','COMPLETED'].includes(order.workflow_status)
            ? '<button class="btn btn-sm btn-ghost" data-action="admin-refund-order" data-order="'+esc(order.id)+'">Mark refunded</button>'
            : '';
          return '<article class="order-card"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><strong>'+esc(order.order_code)+'</strong><span class="status-pill">'+esc(order.workflow_status||order.status)+'</span></div>'+
            '<p class="small muted">'+date(order.created_at)+' · '+money(order.total_cents)+' '+esc(order.currency||'USD')+' · '+esc(order.buyer_email||'Customer')+'</p>'+
            '<p class="small">Payment method: '+esc(order.payment_method||'Not submitted')+' · Reference: '+esc(order.customer_reference||'Not supplied')+' · Payment verification: '+esc(order.payment_verification_status||'NOT_SUBMITTED')+'</p>'+
            '<p class="small muted">Approval: '+esc(order.workflow_status||order.status)+' · Documents: '+esc(order.document_status||'NOT_ISSUED')+
            (order.receipt_number?' · Receipt '+esc(order.receipt_number):'')+(order.investigation_flag?' · FLAGGED: '+esc(order.investigation_note||'Review required'):'')+'</p>'+
            proof+'<div class="small muted" style="margin-top:12px">'+items+'</div><div class="hero-ctas">'+review+investigation+refund+'</div></article>';
        }).join('')||'<p class="muted">No D1 orders match the search.</p>';
      const searchForm=$('#admin-orders-search');
      if(searchForm&&!searchForm.dataset.wired){
        searchForm.dataset.wired='true';
        searchForm.addEventListener('submit',event=>{
          event.preventDefault();
          loadAdminTab().catch(error=>toast(error.message||'Order search failed.','error'));
        });
      }
    }
  }
  if (state.adminTab === 'identity') {
    let data = [];
    let error = null;
    try {
      const response = await api('/api/auth/profile-change-requests');
      data = response.requests || [];
    } catch (caught) { error = caught; }
    const host = $('#admin-identity-requests');
    if (host) host.innerHTML = error ? 'Unable to load identity requests: ' + esc(error.message) : (data || []).map(item => {
      const requestId = esc(item.id);
      const accountRef = esc(item.user_id.slice(0, 8));
      const values = '<div class="identity-request-values"><div><span>Previous details</span><pre>' + esc(JSON.stringify(item.old_values || {}, null, 2)) + '</pre></div><div><span>Proposed details</span><pre>' + esc(JSON.stringify(item.proposed_values || {}, null, 2)) + '</pre></div></div>';
      const controls = item.status === 'pending'
        ? '<div class="hero-ctas"><button class="btn btn-sm btn-primary" data-action="admin-review-profile-change" data-request="' + requestId + '" data-approve="true">Approve &amp; apply</button><button class="btn btn-sm btn-ghost" data-action="admin-review-profile-change" data-request="' + requestId + '" data-approve="false">Reject</button></div>'
        : '';
      return '<article class="order-card"><div class="identity-request-heading"><strong>Request ' + esc(item.id.slice(0, 8).toUpperCase()) + '</strong><span class="status-pill">' + esc(item.status) + '</span></div><p class="small muted">Account reference: ' + accountRef + ' · ' + date(item.created_at) + '</p><p class="small"><strong>Fields:</strong> ' + esc((item.requested_fields || []).join(', ')) + '</p>' + values + '<p class="small muted">' + esc(item.reason) + '</p>' + controls + (item.review_note ? '<p class="small muted">' + esc(item.review_note) + '</p>' : '') + '</article>';
    }).join('') || '<p class="muted">No identity change requests have been submitted.</p>';
  }
  if (state.adminTab === 'collabs') {
    let data = [];
    let error = null;
    try {
      const response = await api('/api/admin/collabs');
      data = response.requests || [];
    } catch (caught) { error = caught; }
    const host = $('#admin-collabs');
    if (host) host.innerHTML = error ? 'Unable to load D1 collaboration enquiries: ' + esc(error.message) : (data || []).map(item =>
      '<article class="order-card"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><strong>' + esc(item.name) + '</strong><span class="status-pill">' + esc(item.status) + '</span></div><p class="small muted">' + esc(item.email) + ' · ' + esc(item.country || 'Country not supplied') + ' · ' + esc(item.request_type) + ' · ' + date(item.created_at) + '</p><p class="small muted">' + (item.consent_accepted_at ? 'Consent accepted ' + date(item.consent_accepted_at) + ' · ' + esc(item.consent_version || 'version not recorded') : 'Legacy enquiry · consent timestamp not recorded') + '</p><p class="small">' + esc(item.details) + '</p><label class="small muted" for="collab-' + esc(item.id) + '">Update enquiry status</label><select id="collab-' + esc(item.id) + '" data-collab-status data-id="' + esc(item.id) + '"><option value="new" ' + (item.status === 'new' ? 'selected' : '') + '>New</option><option value="reviewing" ' + (item.status === 'reviewing' ? 'selected' : '') + '>Reviewing</option><option value="responded" ' + (item.status === 'responded' ? 'selected' : '') + '>Responded</option><option value="closed" ' + (item.status === 'closed' ? 'selected' : '') + '>Closed</option></select></article>'
    ).join('') || '<p class="muted">No collaboration enquiries yet.</p>';
  }
  if (state.adminTab === 'licenses') {
    let data = [];
    let error = null;
    try {
      const response = await api('/api/admin/licenses');
      data = response.licenses || [];
    } catch (caught) { error = caught; }
    const host = $('#admin-licenses');
    if (host) host.innerHTML = error ? 'Unable to load D1 licence data: ' + esc(error.message) : (data || []).map(license =>
      '<div class="order-card"><strong>' + esc(license.name) + '</strong><p class="small muted">' + esc(license.code) + ' · ' + esc(license.version) + ' · ' + (license.is_active ? 'Active' : 'Inactive') + ' · ' + money(license.price_cents) + '</p><p class="small">' + esc(license.terms).slice(0, 260) + '…</p></div>'
    ).join('') || '<p class="muted">No D1 licence records are available.</p>';
  }
}

async function refreshCatalog(showToast = false) {
  state.catalog = { ...state.catalog, status: 'loading' };
  const data = await getCatalog();
  state.catalog = { beats: data.beats || [], youtube: data.youtube || [], status: data.status || (data.error ? 'unavailable' : 'ready'), message: data.message };
  if (showToast) toast('Catalogue refreshed.', 'success');
}

function trackByKey(key) {
  return currentCatalogue().find(t => String(t.id) === String(key) || String(t.id) === `yt-${key}` || String(t.youtube_video_id) === String(key));
}
function addToCart(track, licenseId = null) {
  if (storageGet('wb-cart-pack')) return toast('Finish or clear the current bulk package before adding individual beats.', 'info', 5000);
  if (!track || (track.source === 'youtube' && !track.beat_id)) return toast('This YouTube upload is a preview only. The producer must publish a licence and master files before it can be purchased.', 'info', 6000);
  const license = (track.licenses || []).find(item => String(item.id) === String(licenseId)) ||
    (track.licenses || []).find(item => item.code === 'basic') || track.licenses?.[0];
  if (!license) return toast('This beat does not have an active licence yet. Contact the producer.', 'error');
  if (license.price_cents == null || !Number.isFinite(Number(license.price_cents))) {
    navigate('/contact?subject=' + encodeURIComponent('Exclusive rights: ' + track.title));
    return;
  }
  const existing = state.cart.find(item => String(item.beat_id) === String(track.id));
  if (existing) {
    existing.license_id = license.id;
    existing.license_name = license.name;
    existing.license_terms = license.terms || '';
    existing.terms_version = license.terms_version || '';
    existing.price_cents = Number(license.price_cents);
  } else {
    state.cart.push({
      beat_id: track.id, title: track.title, cover_url: track.cover_url,
      license_id: license.id, license_name: license.name,
      license_terms: license.terms || '', terms_version: license.terms_version || '',
      price_cents: Number(license.price_cents)
    });
  }
  saveCart();
  openDrawer();
  toast(existing ? track.title + ' licence updated in your cart.' : track.title + ' added to your cart.', 'success');
}

async function openCheckout() {
  if (!state.cart.length) return toast('Your cart is empty.', 'info');
  const cartTerms = $('#cart-terms-accept');
  const cartTermsError = $('#cart-terms-error');
  if (!cartTerms?.checked) {
    if (cartTermsError) cartTermsError.hidden = false;
    cartTerms?.setAttribute('aria-invalid', 'true');
    cartTerms?.focus();
    toast('Accept the Terms & Conditions and Privacy Policy before checkout.', 'warning');
    return;
  }
  if (cartTermsError) cartTermsError.hidden = true;
  cartTerms?.removeAttribute('aria-invalid');
  if (!state.user) {
    closeDrawer();
    openAuth('login');
    return toast('Sign in to securely create your order.', 'info');
  }
  const settingsResult = await api('/api/commerce/payment-instructions');
  const settings = settingsResult.payment_instructions || {};
  state.manualPaymentSettings = settings;
  const definitions = [
    { code:'ecocash', label:'EcoCash' },
    { code:'paypal', label:'PayPal' },
    { code:'western_union', label:'Western Union' }
  ];
  const available = definitions.filter(method => {
    const config = settings[method.code];
    return Boolean(config && config.enabled === true && (config.recipient || config.account_reference));
  });
  if (!available.length) throw new Error('No manual payment method is currently configured. Please contact WEMABEATZ support.');

  const items = state.cart.map(item =>
    '<div class="cart-row"><img src="' + esc(item.cover_url || '/assets/brand-logo.webp') + '" alt=""><div><strong>' +
    esc(item.title) + '</strong><span>' + esc(item.license_name) + '</span></div><strong>' +
    money(item.price_cents) + '</strong></div>'
  ).join('');
  const termsMarkup = state.cart.map(item => {
    const beat = (state.catalog.beats || []).find(candidate => String(candidate.id) === String(item.beat_id));
    const liveLicense = (beat?.licenses || []).find(candidate => String(candidate.id) === String(item.license_id));
    const terms = item.license_terms || liveLicense?.terms || '';
    if (!terms) console.error('[WEMABEATZ] No licence terms were found for cart item:',{beatId:item.beat_id,licenseId:item.license_id});
    return '<details class="checkout-license-terms" open><summary>' + esc(item.title) + ' — ' + esc(item.license_name) + ' rights and restrictions</summary><p>' +
      esc(terms || 'The current licence terms are temporarily unavailable. Checkout is blocked until the licence can be loaded.') +
      '</p><p class="small muted"><strong>Numeric stream, video and distribution caps:</strong> Not specified in the current database template. Check the signed beat-specific agreement for any additional limits.</p></details>';
  }).join('');
  const missingLicenseTerms = state.cart.some(item => {
    const beat = (state.catalog.beats || []).find(candidate => String(candidate.id) === String(item.beat_id));
    const liveLicense = (beat?.licenses || []).find(candidate => String(candidate.id) === String(item.license_id));
    return !(item.license_terms || liveLicense?.terms);
  });
  if (missingLicenseTerms) throw new Error('The full licence terms could not be loaded for one or more cart items. Refresh the catalogue and try again.');
  const packCode = storageGet('wb-cart-pack');
  const total = packCode
    ? (BULK_PACKS.find(pack => pack.id === packCode)?.price || state.cart.reduce((sum,item)=>sum+Number(item.price_cents||0),0))
    : state.cart.reduce((sum,item)=>sum+Number(item.price_cents||0),0);
  const options = available.map(method =>
    '<option value="' + method.code + '">' + method.label + '</option>'
  ).join('');
  const body = '<div>' + items + '<div class="cart-total-row"><strong>Order total</strong><strong class="gold">' +
    money(total) + '</strong></div><h3>Review your licence terms</h3>' + termsMarkup + '</div>' +
    '<form id="checkout-form" novalidate><div class="form-grid">' +
    '<div class="form-field full"><label for="checkout-buyer-name">Full legal name *</label><input id="checkout-buyer-name" name="buyer_name" required minlength="2" maxlength="120" autocomplete="name" value="' +
    esc(state.profile?.full_name || state.user.user_metadata?.full_name || '') + '"></div>' +
    '<div class="form-field full"><label for="checkout-signature">Type your name as your electronic signature *</label><input id="checkout-signature" name="signature" required minlength="2" maxlength="120" autocomplete="name" placeholder="Full name" value="' +
    esc(state.profile?.full_name || '') + '"></div>' +
    '<div class="form-field full"><label class="checkbox-row checkout-terms-consent"><input name="accept" type="checkbox" required> <span>I agree to the selected beat licence, the <a class="auth-terms-link" href="/terms" target="_blank" rel="noopener noreferrer">WEMABEATZ Terms &amp; Conditions</a> and <a class="auth-terms-link" href="/terms#privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>. I understand that the licence is issued after verified payment.</span></label><p class="field-error" data-checkout-terms-error hidden>You must check this box before placing your order.</p></div>' +
    '<div class="form-field full"><label for="checkout-payment-method">Payment method</label><select id="checkout-payment-method" name="payment_method" required>' + options + '</select></div>' +
    '<div class="form-field full"><button class="btn btn-primary btn-block" type="submit">Create order and continue ' + icon('arrow',13) + '</button></div></div></form>' +
    '<p class="form-help" id="checkout-status">Your order remains pending until the payment is checked and approved by WEMABEATZ. No browser redirect or screenshot automatically marks an order as paid.</p>';
  closeDrawer();
  showModal('Secure checkout',body);
  const checkoutForm = $('#checkout-form');
  checkoutForm?.addEventListener('change', event => {
    if (event.target?.name === 'accept' && event.target.checked) {
      const error = checkoutForm.querySelector('[data-checkout-terms-error]');
      if (error) error.hidden = true;
      event.target.removeAttribute('aria-invalid');
    }
  });
}

async function handleCheckout(form) {
  const fd = new FormData(form);
  const accepted = fd.get('accept') === 'on';
  const acceptanceError = form.querySelector('[data-checkout-terms-error]');
  if (!accepted) {
    if (acceptanceError) acceptanceError.hidden = false;
    form.querySelector('[name="accept"]')?.focus();
    throw new Error('You must check the Terms & Conditions, Privacy Policy and licence agreement box before placing your order.');
  }
  if (acceptanceError) acceptanceError.hidden = true;
  const method = String(fd.get('payment_method') || '');
  const enabled = state.manualPaymentSettings?.[method]?.enabled === true;
  if (!['ecocash','paypal','western_union'].includes(method) || !enabled) {
    throw new Error('Choose one of the currently enabled manual payment methods.');
  }
  const order = await api('/api/commerce/orders', {
    method: 'POST',
    body: JSON.stringify({
      items: state.cart.map(item => ({ beat_id: item.beat_id, license_id: item.license_id })),
      buyer_name: String(fd.get('buyer_name') || ''),
      buyer_signature_name: String(fd.get('signature') || ''),
      terms_version: CONFIG.termsVersion,
      accepted,
      terms_accepted: accepted,
      bulk_pack_code: storageGet('wb-cart-pack') || null
    })
  });
  state.pendingManualOrder = { ...order, order_id: order.id, method };
  closeModal();
  openManualPayment(order, method);
}
function openManualPayment(order, method) {
  const config = state.manualPaymentSettings?.[method];
  if (!config || config.enabled !== true) throw new Error('This payment method is not currently available.');
  const detailLines = [
    config.instructions,
    config.display_name ? 'Recipient: ' + config.display_name : '',
    config.recipient ? 'Account / number: ' + config.recipient : '',
    config.account_reference ? 'Reference / location: ' + config.account_reference : ''
  ].filter(Boolean);
  const paymentAction = method === 'paypal'
    ? '<p><a class="text-link" href="' + esc(CONFIG.contacts.paypal) + '" target="_blank" rel="noopener noreferrer">Open PayPal.Me payment page</a></p>'
    : method === 'ecocash'
      ? '<p><a class="text-link" href="tel:*151%23">Open EcoCash USSD menu</a></p>'
      : '<p>Confirm the Western Union recipient name and payout location with support before sending.</p><p><a class="text-link" href="' + esc(links.whatsapp) + '" target="_blank" rel="noopener noreferrer">Contact WEMABEATZ on WhatsApp</a></p>';
  const instructions = '<div class="notice"><strong>Payment instructions</strong><p>' + esc(detailLines.join('\n\n')) + '</p>' + paymentAction + '<p>Use the exact amount below and keep your payment confirmation.</p></div>';
  const body = '<div class="notice"><strong>Order ' + esc(order.order_code) +
    '</strong><br>Amount due: <strong class="gold">' + money(order.total_cents) +
    '</strong><br>Status: Pending Payment</div>' +
    instructions +
    '<form id="manual-proof-form" style="margin-top:18px">' +
    '<input type="hidden" name="order_id" value="' + esc(order.id) + '">' +
    '<input type="hidden" name="payment_method" value="' + esc(method) + '">' +
    '<div class="form-field"><label for="payment-reference">Payment reference / transaction ID *</label>' +
    '<input id="payment-reference" name="customer_reference" required minlength="3" maxlength="160" autocomplete="off" placeholder="Transaction reference or MTCN"></div>' +
    '<div class="form-field"><label for="payment-proof">Proof of payment (required)</label>' +
    '<input id="payment-proof" name="proof" type="file" required accept="image/jpeg,image/png,image/webp,application/pdf">' +
    '<small class="muted">Required for administrator review. Maximum 20 MB. The file is stored privately.</small></div>' +
    '<button class="btn btn-primary btn-block" type="submit">Submit payment details</button></form>' +
    '<p class="form-help">Your order remains Pending Approval until an administrator verifies the payment. Downloads and licence documents stay locked until approval.</p>';
  showModal('Complete manual payment', body);
}

async function uploadD1R2File(file, purpose, mediaType, orderId = null, beatId = null) {
  if (!(file instanceof File) || file.size <= 0) throw new Error('Choose a valid file before uploading.');
  const session = await currentSession();
  if (!session) throw new Error('Sign in to upload private media.');
  const start = await api('/api/storage/multipart/start', {
    method: 'POST',
    body: JSON.stringify({
      purpose,
      media_type: mediaType,
      order_id: orderId || undefined,
      beat_id: beatId || undefined,
      file_name: file.name,
      content_type: inferUploadMime(file),
      size_bytes: file.size
    })
  });
  const chunkSize = Number(start.part_size_bytes);
  const totalParts = Number(start.total_parts);
  if (!start.upload_id || !Number.isSafeInteger(chunkSize) || chunkSize < 1 || !Number.isInteger(totalParts) || totalParts < 1) {
    throw new Error('The secure storage service returned an invalid upload session.');
  }
  for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
    const chunk = file.slice((partNumber - 1) * chunkSize, Math.min(partNumber * chunkSize, file.size));
    const signed = await api('/api/storage/multipart/sign-part', {
      method: 'POST',
      body: JSON.stringify({ upload_id: start.upload_id, part_number: partNumber })
    });
    const uploaded = await fetch(signed.url, { method: 'PUT', body: chunk });
    if (!uploaded.ok) throw new Error('Cloudflare R2 rejected upload part ' + partNumber + ' (HTTP ' + uploaded.status + ').');
    const etag = uploaded.headers.get('etag');
    if (!etag) throw new Error('Cloudflare R2 did not return the required ETag for upload part ' + partNumber + '. Check the bucket CORS configuration.');
    await api('/api/storage/multipart/record-part', {
      method: 'POST',
      body: JSON.stringify({ upload_id: start.upload_id, part_number: partNumber, etag, size_bytes: chunk.size })
    });
    const status = $('#checkout-status') || $('#manual-proof-form .form-help');
    if (status) status.textContent = 'Securely uploading ' + file.name + ': ' + Math.round(partNumber / totalParts * 100) + '%';
  }
  await api('/api/storage/multipart/complete', {
    method: 'POST',
    body: JSON.stringify({ upload_id: start.upload_id })
  });
  return true;
}

async function submitManualProof(form) {
  if (!state.user) throw new Error('Sign in to submit payment details.');
  const fd = new FormData(form);
  const file = fd.get('proof');
  const orderId = String(fd.get('order_id') || '');
  const method = String(fd.get('payment_method') || '');
  const reference = String(fd.get('customer_reference') || '').trim();
  if (!orderId) throw new Error('The order reference is missing. Reopen checkout and try again.');
  if (reference.length < 3 || reference.length > 160) throw new Error('Enter a valid transaction reference (3–160 characters).');
  if (!['ecocash', 'paypal', 'western_union'].includes(method)) throw new Error('Choose a supported payment method.');
  if (!(file instanceof File) || file.size <= 0) throw new Error('Upload proof of payment to submit this order.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Payment proof must be 20 MB or smaller.');
  if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) {
    throw new Error('Payment proof must be JPG, PNG, WebP or PDF.');
  }
  const button = form.querySelector('[type="submit"]');
  if (button) { button.disabled = true; button.textContent = 'Uploading proof…'; button.setAttribute('aria-busy','true'); }
  try {
    await uploadD1R2File(file, 'payment-proofs', 'proof', orderId);
    const result = await api('/api/commerce/orders/' + encodeURIComponent(orderId) + '/payment', {
      method: 'POST',
      body: JSON.stringify({ payment_method: method, customer_reference: reference })
    });
    state.cart = [];
    state.pendingManualOrder = null;
    storageRemove('wb-cart-pack');
    saveCart();
    closeModal();
    const emailNote = result.email_sent === true
      ? ' An order confirmation email was sent. Check your inbox and Spam folder.'
      : ' The order was saved, but its confirmation email could not be delivered yet. Your order remains in the review queue.';
    showModal('Payment submitted for review', '<span class="success-mark">✓</span><h3>Payment details received.</h3><p class="muted">Order ' +
      esc(result.order_code || orderId) + ' is now <strong>Pending Approval</strong>. Your receipt and licence will appear in your account after the administrator verifies the payment.' + esc(emailNote) + '</p>' +
      '<a class="btn btn-primary" href="/account" data-link>View my account</a>');
    toast(result.email_sent === true ? 'Payment submitted. Confirmation email sent.' : 'Payment submitted. Email confirmation unavailable.', result.email_sent === true ? 'success' : 'warning');
  } finally {
    if (button?.isConnected) { button.disabled = false; button.textContent = 'Submit payment details'; button.removeAttribute('aria-busy'); }
  }
}
async function reviewManualPayment(orderId, approve) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  if (!orderId) throw new Error('The order reference is missing.');
  let result;
  if (approve) {
    result = await api('/api/commerce/admin/orders/' + encodeURIComponent(orderId) + '/approve', { method: 'POST', body: JSON.stringify({}) });
  } else {
    const note = window.prompt('Reason for rejecting this proof (at least 5 characters):', 'Payment could not be verified. Please contact support.');
    if (!note || note.trim().length < 5) throw new Error('A clear rejection reason of at least five characters is required.');
    result = await api('/api/commerce/admin/orders/' + encodeURIComponent(orderId) + '/reject', {
      method: 'POST',
      body: JSON.stringify({ reason: note.trim() })
    });
  }
  await loadAdminTab();
  const completed = approve
    ? 'Payment confirmed. The official receipt and licence have been issued.'
    : 'Payment proof rejected.';
  toast(result.email_sent === true
    ? completed + ' Customer email sent.'
    : completed + ' Customer email could not be delivered; the update is saved in the Account Inbox.',
    result.email_sent === true ? 'success' : 'warning', 7000);
}
function closeDrawer() {
  const layer = $('#cart-drawer');
  const wasOpen = Boolean(layer?.classList.contains('open'));
  layer?.classList.remove('open');
  layer?.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
  if (wasOpen) ModalLockManager.unlock('drawer');
  if (wasOpen && drawerReturnFocus?.isConnected) drawerReturnFocus.focus({ preventScroll: true });
  drawerReturnFocus = null;
}
function openDrawer() {
  const layer = $('#cart-drawer');
  if (!layer) return;
  const wasOpen = layer.classList.contains('open');
  if (!wasOpen) drawerReturnFocus = document.activeElement;
  const host = $('#cart-items');
  if (host) host.innerHTML = renderCartItems();
  updateCartDrawerState();
  layer.classList.add('open');
  layer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  ModalLockManager.lock('drawer');
  layer.querySelector('.modal-close')?.focus({ preventScroll: true });
}

function chooseBulk(packId) {
  if (state.cart.length) return toast('Clear your current cart before building a bulk package.', 'info', 5000);
  const pack = BULK_PACKS.find(p=>p.id===packId);
  if (!pack) return;
  const available = (state.catalog.beats || []).filter(b=>b.status==='published' && b.bulk_eligible === true && (b.licenses||[]).some(l=>l.code===pack.license.toLowerCase()));
  if (available.length < pack.beats) return toast(`This pack requires ${pack.beats} published beats with an active ${pack.license} licence. ${available.length} are currently eligible.`, 'info', 6000);
  state.selectedBulkPack=pack;
  showModal(`Build your ${pack.name}`, `<p class="muted small">Select exactly ${pack.beats} productions. All published WEMABEATZ productions with an active matching licence are eligible.</p><div id="bulk-select-list" style="max-height:48vh;overflow:auto">${available.map(b=>`<label class="checkbox-row" style="padding:9px;border-bottom:1px solid var(--line)"><input type="checkbox" name="bulk-beat" value="${esc(b.id)}"><span><strong>${esc(b.title)}</strong><br><small class="muted">${esc(b.genre||'Beat')} · ${esc((b.licenses||[]).some(l=>l.code===pack.license.toLowerCase())?pack.license:(b.licenses||[])[0]?.name||'Licence unavailable')}</small></span></label>`).join('')}</div><div style="display:flex;justify-content:space-between;padding:14px 0"><strong id="bulk-selected-count">0 / ${pack.beats} selected</strong><strong class="lime">${money(pack.price)}</strong></div><button class="btn btn-lime btn-block" data-action="confirm-bulk" disabled id="bulk-confirm">Add package to cart</button>`);
}

async function handleBulkConfirm() {
  const pack=state.selectedBulkPack; if(!pack) return;
  const selected=qsa('input[name="bulk-beat"]:checked').map(i=>i.value);
  if(selected.length!==pack.beats) return toast(`Select exactly ${pack.beats} beats.`, 'error');
  const chosen=selected.map(id=>state.catalog.beats.find(b=>String(b.id)===id)).filter(Boolean);
  const licenseCode=pack.license.toLowerCase();
  const items=chosen.map(beat=>{
    const l=(beat.licenses||[]).find(x=>x.code===licenseCode);
    return {beat_id:beat.id, title:beat.title, cover_url:beat.cover_url, license_id:l?.id, license_name:l?.name || pack.license, price_cents:Math.floor(pack.price/pack.beats)};
  });
  if(items.some(i=>!i.license_id)) return toast(`Every beat in this package must have an active ${pack.license} licence.`, 'error');
  state.cart.push(...items);
  state.cartBulkPack={id:pack.id,price_cents:pack.price};
  // Store a bundle marker separately so the server can price it from the database, not this client value.
  storageSet('wb-cart-pack', pack.id);
  saveCart(); closeModal(); openDrawer(); toast(`${pack.name} selection added to your cart.`, 'success');
}

async function recordBeatPlay(beatId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(beatId))) return;
  try {
    let visitor = storageGet('wb-visitor-id');
    if (!visitor || !/^[0-9a-f-]{36}$/i.test(visitor)) {
      visitor = crypto.randomUUID();
      storageSet('wb-visitor-id', visitor);
    }
    const result = await api('/api/engagement/plays', {
      method: 'POST',
      body: JSON.stringify({ beat_id: beatId, visitor_id: visitor })
    });
    const beat = state.catalog.beats.find(item => item.id === beatId);
    if (beat && Number.isFinite(Number(result.play_count))) beat.play_count = Number(result.play_count);
  } catch (error) {
    // Playback must never fail because an analytics counter is unavailable.
    console.warn('[WEMABEATZ] D1 play count was not recorded:', error?.message || error);
  }
}

async function toggleEngagement(kind, beatId) {
  if (!state.user) return openAuth('login');
  const type = kind === 'favorite' ? 'favorite' : 'like';
  const set = type === 'favorite' ? state.favourites : state.likes;
  const present = set.has(beatId);
  const result = await api('/api/engagement', {
    method: 'POST',
    body: JSON.stringify({ kind: type, beat_id: beatId, active: !present })
  });
  if (result.active) set.add(beatId);
  else set.delete(beatId);
  renderPage();
  toast(present ? 'Removed from saved beats.' : type === 'favorite' ? 'Beat saved to your account.' : 'Thanks for supporting the release.', 'success');
}

function validateCollabForm(form) {
  const data = new FormData(form);
  const fields = {
    name: String(data.get('name') || '').trim(),
    email: String(data.get('email') || '').trim(),
    country: String(data.get('country') || '').trim(),
    request_type: String(data.get('request_type') || '').trim(),
    details: String(data.get('details') || '').trim(),
    consent: data.get('consent') === 'yes'
  };
  const errors = {
    name: fields.name.length < 2 || fields.name.length > 100 ? 'Enter your name (2–100 characters).' : '',
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email) || fields.email.length > 200 ? 'Enter a valid email address.' : '',
    country: fields.country.length > 80 ? 'Country must be 80 characters or fewer.' : '',
    request_type: fields.request_type.length < 2 || fields.request_type.length > 80 ? 'Choose a valid project type.' : '',
    details: fields.details.length < 20 || fields.details.length > 4000 ? 'Project details must contain 20–4,000 characters.' : '',
    consent: fields.consent ? '' : 'Consent is required before WEMABEATZ can use these details to respond.'
  };
  let firstInvalid = null;
  for (const [name, message] of Object.entries(errors)) {
    const input = form.querySelector('[name="' + name + '"]');
    const error = form.querySelector('[data-collab-error="' + name + '"]');
    if (error) { error.textContent = message; error.hidden = !message; }
    if (input) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      if (message && !firstInvalid) firstInvalid = input;
    }
  }
  if (firstInvalid) { firstInvalid.focus(); return false; }
  return true;
}

function wireCollabValidation(form) {
  const update = event => {
    const input = event.target;
    if (!input?.name || !form.querySelector('[data-collab-error="' + input.name + '"]')) return;
    const data = new FormData(form);
    const value = String(data.get(input.name) || '').trim();
    let message = '';
    if (input.name === 'name' && value && (value.length < 2 || value.length > 100)) message = 'Enter your name (2–100 characters).';
    else if (input.name === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) message = 'Enter a valid email address.';
    else if (input.name === 'country' && value.length > 80) message = 'Country must be 80 characters or fewer.';
    else if (input.name === 'details' && value && value.length < 20) message = 'Project details must contain at least 20 characters.';
    else if (input.name === 'consent' && !input.checked) message = 'Consent is required before submitting this enquiry.';
    const error = form.querySelector('[data-collab-error="' + input.name + '"]');
    if (error) { error.textContent = message; error.hidden = !message; }
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
}

async function submitCollab(form) {
  if (!validateCollabForm(form)) throw new Error('Please correct the highlighted fields and try again.');
  const fd = new FormData(form);
  const payload = {
    name: String(fd.get('name') || '').trim(),
    email: String(fd.get('email') || '').trim(),
    country: String(fd.get('country') || '').trim(),
    request_type: String(fd.get('request_type') || '').trim(),
    details: String(fd.get('details') || '').trim(),
    consent: fd.get('consent') === 'yes'
  };
  const result = await api('/api/collabs', { method: 'POST', body: JSON.stringify(payload) });
  const status = $('#collab-status');
  const reference = String(result.request_id || '').slice(0, 8).toUpperCase();
  if (status) status.textContent = result.email_notifications_sent
    ? 'Your request was saved. Confirmation email sent. Reference: ' + reference + '.'
    : 'Your request was saved. Email confirmation is temporarily unavailable. Reference: ' + reference + '.';
  form.reset();
  form.querySelectorAll('[data-collab-error]').forEach(node => { node.hidden = true; node.textContent = ''; });
  form.querySelectorAll('[aria-invalid="true"]').forEach(node => node.removeAttribute('aria-invalid'));
  toast(result.email_notifications_sent ? 'Collaboration enquiry received and email confirmed.' : 'Collaboration enquiry saved; email confirmation unavailable.', result.email_notifications_sent ? 'success' : 'warning', 6500);
}


function editBeat(beatId) {
  const beat=state.adminBeats.find(item=>item.id===beatId)||state.catalog.beats.find(item=>item.id===beatId);
  if(!beat)return toast('This beat is not in the current admin inventory. Refresh and try again.','warning');
  const offers=(beat.beat_licenses||[]).filter(item=>item.is_active);
  const offerMarkup=offers.map(offer=>{
    const quote=Boolean(offer.is_quote_only);
    const formats=offer.formats||[];
    return '<section class="panel licence-offer-editor" data-licence-offer="'+esc(offer.id)+'" style="padding:14px;margin:10px 0">'+
      '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><strong>'+esc(offer.name||offer.license_name)+'</strong><span class="status-pill">'+esc(offer.license_code)+'</span></div>'+
      '<div class="form-grid"><div class="form-field"><label>Licence name</label><input name="offer_name_'+esc(offer.id)+'" maxlength="80" value="'+esc(offer.name||offer.license_name)+'"></div>'+
      '<div class="form-field"><label>Price (USD)</label><input name="offer_price_'+esc(offer.id)+'" type="number" min="0" step="0.01" value="'+(quote?'':((Number(offer.price_cents||0)/100).toFixed(2)))+'" '+(quote?'disabled':'')+'></div>'+
      '<div class="form-field full"><label class="checkbox-row"><input name="offer_quote_'+esc(offer.id)+'" type="checkbox" '+(quote?'checked':'')+'> Quote required / not directly purchasable</label></div>'+
      '<div class="form-field full"><label>Licence terms</label><textarea name="offer_terms_'+esc(offer.id)+'" minlength="20" maxlength="12000" rows="5" required>'+esc(offer.terms_text||'')+'</textarea></div>'+
      '<div class="form-field full"><span class="small muted">Delivered formats</span><div class="hero-ctas">'+['mp3','wav','stems','trackouts'].map(format=>'<label class="checkbox-row"><input type="checkbox" name="offer_format_'+esc(offer.id)+'" value="'+format+'" '+(formats.includes(format)?'checked':'')+'> '+format.toUpperCase()+'</label>').join('')+'</div></div></div></section>';
  }).join('');
  const existingTags=Array.isArray(beat.tags)?beat.tags:JSON.parse(beat.tags_json||'[]');
  showModal('Edit '+esc(beat.title),
    '<form id="edit-beat-form"><input type="hidden" name="id" value="'+esc(beat.id)+'">'+
    '<div class="form-grid"><div class="form-field full"><label>Beat title *</label><input name="title" required minlength="2" maxlength="120" value="'+esc(beat.title)+'"></div>'+
    '<div class="form-field"><label>Producer</label><input value="'+esc(beat.producer||'Prod.Wemabeatz')+'" readonly></div>'+
    '<div class="form-field"><label>Featured artist</label><input name="featured_artist" maxlength="120" value="'+esc(beat.featured_artist||'')+'"></div>'+
    '<div class="form-field"><label>Collaborator</label><input name="collaborator" maxlength="160" value="'+esc(beat.collaborator||'')+'"></div>'+
    '<div class="form-field"><label>Genre</label><input name="genre" list="edit-beat-genre-options" maxlength="40" required value="'+esc(beat.genre||'Traphall')+'"><datalist id="edit-beat-genre-options">'+availableGenres().map(genre=>'<option value="'+esc(genre)+'"></option>').join('')+'</datalist></div>'+
    '<div class="form-field"><label>BPM</label><input name="bpm" type="number" min="40" max="240" value="'+esc(beat.bpm??'')+'"></div>'+
    '<div class="form-field"><label>Musical key</label><input name="musical_key" maxlength="20" value="'+esc(beat.musical_key||'')+'"></div>'+
    '<div class="form-field full"><label>YouTube video ID</label><input name="youtube_video_id" minlength="11" maxlength="11" pattern="[A-Za-z0-9_-]{11}" value="'+esc(beat.youtube_video_id||'')+'"></div>'+
    '<div class="form-field full"><label>Tags (comma-separated)</label><input name="tags" maxlength="500" value="'+esc(existingTags.join(', '))+'"></div>'+
    '<div class="form-field full"><label>Description</label><textarea name="description" maxlength="1500" rows="3">'+esc(beat.description||'')+'</textarea></div>'+
    '<div class="form-field"><label class="checkbox-row"><input name="is_featured" type="checkbox" '+(beat.is_featured?'checked':'')+'> Feature on homepage</label></div>'+
    '<div class="form-field"><label class="checkbox-row"><input name="is_trending" type="checkbox" '+(beat.is_trending?'checked':'')+'> Mark trending</label></div></div>'+
    '<h3 style="margin-top:22px">Per-beat licences &amp; terms</h3><p class="small muted">Each change creates an immutable version. Exclusive rights remain quote-only. Existing order snapshots are not edited.</p>'+
    (offerMarkup||'<p class="muted">No active licence offers exist for this beat.</p>')+
    '<h4>Add another licence offer</h4><div class="form-grid"><div class="form-field"><label>Tier</label><select name="new_offer_tier"><option value="">Do not add</option><option value="unlimited">Unlimited</option><option value="exclusive">Exclusive (quote only)</option><option value="free_non_profit">Free Non-Profit</option></select></div>'+
    '<div class="form-field"><label>Name</label><input name="new_offer_name" maxlength="80"></div>'+
    '<div class="form-field"><label>Price (USD; blank for quote)</label><input name="new_offer_price" type="number" min="0" step="0.01"></div>'+
    '<div class="form-field"><label class="checkbox-row"><input name="new_offer_quote" type="checkbox"> Quote required</label></div>'+
    '<div class="form-field full"><label>Terms for the new tier</label><textarea name="new_offer_terms" minlength="20" maxlength="12000" rows="4"></textarea></div>'+
    '<div class="form-field full"><button class="btn btn-primary btn-block" type="submit">Save beat &amp; licence versions</button></div></div></form>');
}

async function saveBeatEdits(form) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const fd=new FormData(form);
  const beatId=String(fd.get('id')||'');
  const title=String(fd.get('title')||'').trim();
  const genre=String(fd.get('genre')||'').trim();
  const bpmRaw=String(fd.get('bpm')||'').trim();
  const bpm=bpmRaw?Number(bpmRaw):null;
  if(title.length<2||title.length>120)throw new Error('Beat title must contain 2–120 characters.');
  if(genre.length<2||genre.length>40)throw new Error('Genre must contain 2–40 characters.');
  if(bpm!==null&&(!Number.isInteger(bpm)||bpm<40||bpm>240))throw new Error('BPM must be a whole number between 40 and 240.');
  const prices=[];
  for(const card of qsa('[data-licence-offer]',form)){
    const id=card.dataset.licenceOffer;
    const quote=card.querySelector('[name="offer_quote_'+CSS.escape(id)+'"]')?.checked===true;
    const raw=String(card.querySelector('[name="offer_price_'+CSS.escape(id)+'"]')?.value||'').trim();
    const price=quote?null:Math.round(Number(raw)*100);
    if(!quote&&(!Number.isSafeInteger(price)||price<0))throw new Error('Enter a valid price or mark this tier as quote-only.');
    const terms=String(card.querySelector('[name="offer_terms_'+CSS.escape(id)+'"]')?.value||'').trim();
    if(terms.length<20)throw new Error('Every active licence needs at least 20 characters of terms.');
    const formats=qsa('[name="offer_format_'+CSS.escape(id)+'"]:checked',card).map(input=>input.value);
    if(!formats.length)throw new Error('Select at least one delivery format for every active licence.');
    prices.push({license_id:id,price_cents:price,is_quote_only:quote,name:String(card.querySelector('[name="offer_name_'+CSS.escape(id)+'"]')?.value||'').trim(),terms_text:terms,formats});
  }
  const newTier=String(fd.get('new_offer_tier')||'');
  const offers=[];
  if(newTier){
    const terms=String(fd.get('new_offer_terms')||'').trim();
    if(terms.length<20)throw new Error('Provide full terms of at least 20 characters for the new licence tier.');
    const quote=fd.get('new_offer_quote')==='on'||newTier==='exclusive';
    const raw=String(fd.get('new_offer_price')||'').trim();
    const price=quote?null:Math.round(Number(raw)*100);
    if(!quote&&(!Number.isSafeInteger(price)||price<0))throw new Error('Enter a valid price or mark the new tier as quote-only.');
    offers.push({tier_code:newTier,name:String(fd.get('new_offer_name')||newTier.replaceAll('_',' ')).trim(),price_cents:price,is_quote_only:quote,terms_text:terms,formats:['mp3',...(newTier==='unlimited'?['wav']:[])]});
  }
  const body={
    title,genre,bpm,
    featured_artist:String(fd.get('featured_artist')||'').trim(),
    collaborator:String(fd.get('collaborator')||'').trim(),
    musical_key:String(fd.get('musical_key')||'').trim(),
    description:String(fd.get('description')||'').trim(),
    youtube_video_id:String(fd.get('youtube_video_id')||'').trim(),
    tags:String(fd.get('tags')||'').split(',').map(item=>item.trim()).filter(Boolean),
    is_featured:fd.get('is_featured')==='on',
    is_trending:fd.get('is_trending')==='on',
    prices,offers
  };
  await api('/api/admin/beats/'+encodeURIComponent(beatId),{method:'PUT',body:JSON.stringify(body)});
  closeModal();
  await refreshCatalog();
  await loadAdminTab();
  renderPage();
  toast('Beat metadata and versioned licence offers saved.','success');
}

async function setBeatExclusive(beatId,sold) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const reason=String(window.prompt(sold?'Reason for marking exclusive rights sold:':'Reason for changing the exclusive sold state:')||'').trim();
  if(sold&&reason.length<5)throw new Error('Enter a reason of at least 5 characters.');
  await api('/api/admin/beats/'+encodeURIComponent(beatId)+'/exclusive',{method:'POST',body:JSON.stringify({sold,reason})});
  await loadAdminTab();
  toast(sold?'Exclusive rights locked as sold.':'Exclusive sold lock cleared.','success');
}

async function archiveBeat(beatId) {
  if(!state.isAdmin)throw new Error('Administrator access is required.');
  const reason=String(window.prompt('Reason for archiving this beat (minimum 5 characters):')||'').trim();
  if(reason.length<5)throw new Error('Enter an archive reason of at least 5 characters.');
  await api('/api/admin/beats/'+encodeURIComponent(beatId)+'/archive',{method:'POST',body:JSON.stringify({reason})});
  await refreshCatalog();
  await loadAdminTab();
  renderPage();
  toast('Beat archived. Historical orders and licence records were preserved.','success');
}

async function setBeatVisibility(beatId, published) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  await api('/api/admin/beats/' + encodeURIComponent(beatId) + '/visibility', {
    method: 'POST',
    body: JSON.stringify({ published })
  });
  await refreshCatalog();
  await loadAdminTab();
  renderPage();
  toast(published ? 'Beat published.' : 'Beat unpublished. Historic orders and licences remain intact.', 'success');
}

async function adminUpload(form) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  const fd = new FormData(form);
  const title = String(fd.get('title') || '').trim();
  const genre = String(fd.get('genre') || '').trim();
  const bpmRaw = String(fd.get('bpm') || '').trim();
  const bpm = bpmRaw ? Number(bpmRaw) : null;
  const basicPrice = Number(fd.get('basic_price'));
  const premiumPrice = Number(fd.get('premium_price'));
  const youtubeId = String(fd.get('youtube_video_id') || '').trim();
  const cover = adminFileFor('cover', fd);
  const preview = adminFileFor('preview', fd);
  const mp3 = adminFileFor('master_mp3', fd);
  const wav = adminFileFor('master_wav', fd);
  const stems = adminFileFor('stems', fd);
  if (title.length < 2 || title.length > 120) throw new Error('Beat title must contain 2–120 characters.');
  if (genre.length < 2 || genre.length > 40) throw new Error('Genre must contain 2–40 characters.');
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) throw new Error('BPM must be a whole number between 40 and 240.');
  if (!Number.isFinite(basicPrice) || basicPrice < 0.99 || Math.round(basicPrice * 100) % 100 !== 99) throw new Error('Basic licence price must be positive and end in .99.');
  if (!Number.isFinite(premiumPrice) || premiumPrice < 0.99 || Math.round(premiumPrice * 100) % 100 !== 99) throw new Error('Premium licence price must be positive and end in .99.');
  if (youtubeId && !/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) throw new Error('YouTube video ID must contain exactly 11 valid characters.');
  if (!(cover instanceof File) || !cover.size) throw new Error('Select cover artwork before publishing.');
  if (!(preview instanceof File) || !preview.size) throw new Error('Select an audio preview before publishing.');
  if (!(mp3 instanceof File) || !mp3.size) throw new Error('Select the private master MP3 before publishing.');
  if (cover.size > 8 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/i.test(inferUploadMime(cover))) throw new Error('Cover artwork must be JPEG, PNG or WebP and no larger than 8 MiB.');
  if (preview.size > 35 * 1024 * 1024 || !/^audio\//i.test(inferUploadMime(preview))) throw new Error('Audio preview must be a supported audio file no larger than 35 MiB.');
  if (mp3.size > 100 * 1024 * 1024 || !['audio/mpeg','audio/mp3'].includes(inferUploadMime(mp3))) throw new Error('Master MP3 must be a valid MP3 file no larger than 100 MiB.');
  if (wav && (wav.size > 100 * 1024 * 1024 || !['audio/wav','audio/x-wav'].includes(inferUploadMime(wav)))) throw new Error('Master WAV must be a valid WAV file no larger than 100 MiB.');
  if (stems && (stems.size > 100 * 1024 * 1024 || !/\.(zip|rar|7z)$/i.test(stems.name))) throw new Error('Stems must be a ZIP, RAR or 7Z archive no larger than 100 MiB.');
  if (stems && !wav) throw new Error('Trackout stems can only be published together with a Premium WAV master.');

  const button = form.querySelector('[type="submit"]');
  if (button) { button.disabled = true; button.textContent = 'Checking secure storage…'; }
  adminUploadCancelRequested = false;
  let beatId = '';
  try {
    const storage = await api('/api/storage/status');
    if (storage.enabled !== true) throw new Error('Cloudflare R2 private media storage is not active. No beat draft was created. Activate the R2 bucket and MEDIA_BUCKET binding, then retry.');
    if (button) button.textContent = 'Creating secure D1 draft…';
    const draft = await api('/api/admin/beats', {
      method: 'POST',
      body: JSON.stringify({
        title,
        featured_artist: String(fd.get('featured_artist') || '').trim(),
        youtube_video_id: youtubeId,
        genre,
        bpm,
        musical_key: String(fd.get('musical_key') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        featured: fd.get('featured') === 'true',
        basic_price_cents: Math.round(basicPrice * 100),
        premium_price_cents: Math.round(premiumPrice * 100),
        include_premium: Boolean(wav)
      })
    });
    beatId = draft.beat_id;
    if (!beatId) throw new Error('D1 did not return the new draft identifier.');
    const uploads = [
      { file: cover, purpose: 'beat-artwork', mediaType: 'cover', label: 'cover artwork' },
      { file: preview, purpose: 'beat-previews', mediaType: 'preview', label: 'audio preview' },
      { file: mp3, purpose: 'beat-masters', mediaType: 'mp3', label: 'private MP3 master' }
    ];
    if (wav) uploads.push({ file: wav, purpose: 'beat-masters', mediaType: 'wav', label: 'private WAV master' });
    if (stems) uploads.push({ file: stems, purpose: 'beat-stems', mediaType: 'stems', label: 'private stems archive' });
    for (let index = 0; index < uploads.length; index += 1) {
      const item = uploads[index];
      if (button) button.textContent = 'Uploading ' + item.label + ' (' + (index + 1) + '/' + uploads.length + ')…';
      await uploadD1R2File(item.file, item.purpose, item.mediaType, null, beatId);
    }
    if (button) button.textContent = 'Verifying media and publishing…';
    await api('/api/admin/beats/' + encodeURIComponent(beatId) + '/visibility', {
      method: 'POST',
      body: JSON.stringify({ published: true })
    });
    clearAdminFiles(form);
    form.reset();
    resetAdminUploadProgress('Beat and licensed media published to the D1/R2 store.');
    await refreshCatalog();
    await loadAdminTab();
    renderPage();
    toast('Beat published. Masters and media are stored in Cloudflare R2.', 'success', 6500);
  } catch (error) {
    if (beatId) {
      const status = $('#admin-upload-status');
      if (status) status.textContent = 'A D1 draft was created (' + beatId + '). Upload did not finish: ' + (error.message || 'Storage error') + '. The draft and any completed media remain in D1 so nothing is silently discarded.';
    }
    throw error;
  } finally {
    if (button?.isConnected) { button.disabled = false; button.textContent = 'Upload and publish beat'; }
    adminUploadCancelRequested = false;
  }
}

async function submitProfileChangeRequest(form) {
  if (!state.user) throw new Error('Sign in to request an identity change.');
  const fields = [...form.querySelectorAll('input[name="fields"]:checked')].map(input => input.value);
  if (!fields.length) throw new Error('Select at least one detail to change.');
  const fd = new FormData(form);
  const proposedValues = {};
  for (const field of fields) {
    const value = String(fd.get(field) || '').trim();
    if (!value) throw new Error('Enter the proposed ' + field.replace('_', ' ') + '.');
    proposedValues[field] = value;
  }
  const reason = String(fd.get('reason') || '').trim();
  if (reason.length < 10) throw new Error('Explain why the change is needed (at least 10 characters).');
  const submit = form.querySelector('[type="submit"]');
  if (submit) { submit.disabled = true; submit.textContent = 'Submitting request…'; }
  try {
    await api('/api/auth/profile-change-requests', {
      method: 'POST',
      body: JSON.stringify({ requested_fields: fields, proposed_values: proposedValues, reason })
    });
    closeModal();
    toast('Your detail change request has been sent for administrator review.', 'success', 6500);
  } finally {
    if (submit?.isConnected) { submit.disabled = false; submit.textContent = 'Submit request for admin review'; }
  }
}

async function reviewProfileChange(requestId, approve) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  const note = approve
    ? 'Approved after administrator review.'
    : (window.prompt('Reason for rejecting this identity change request:', 'The requested change could not be verified.') || '').trim();
  if (!approve && note.length < 5) throw new Error('Enter a clear rejection reason of at least 5 characters.');
  await api('/api/auth/profile-change-requests/' + encodeURIComponent(requestId) + '/review', {
    method: 'POST',
    body: JSON.stringify({ approve, note })
  });
  await loadAdminTab();
  toast(approve ? 'Profile details updated and audit logged.' : 'Identity change request rejected and logged.', 'success');
}

async function updateProfile(form) {
  if (!state.user) throw new Error('Sign in to update your profile.');
  const fd = new FormData(form);
  const legalName = String(fd.get('full_name') || '').trim();
  const displayName = String(fd.get('display_name') || '').trim() || legalName;
  const phone = String(fd.get('phone') || '').trim();
  const country = String(fd.get('country') || 'Zimbabwe').trim() || 'Zimbabwe';
  const billing = {
    billing_name: String(fd.get('billing_name') || '').trim(),
    company: String(fd.get('company') || '').trim(),
    address_line1: String(fd.get('address_line1') || '').trim(),
    address_line2: String(fd.get('address_line2') || '').trim(),
    city: String(fd.get('city') || '').trim(),
    province: String(fd.get('province') || '').trim(),
    postal_code: String(fd.get('postal_code') || '').trim(),
    country,
    tax_id: String(fd.get('tax_id') || '').trim()
  };
  if (legalName.length < 2 || legalName.length > 120) throw new Error('Full legal name must contain 2–120 characters.');
  if (displayName.length < 2 || displayName.length > 100) throw new Error('Display name must contain 2–100 characters.');
  if (phone && (phone.length < 7 || phone.length > 32)) throw new Error('Enter a valid phone number.');
  if (country.length > 80) throw new Error('Country must be 80 characters or fewer.');
  const result = await api('/api/auth/profile', {
    method: 'PUT',
    body: JSON.stringify({ full_name: legalName, display_name: displayName, phone, country, billing })
  });
  state.profile = { ...(state.profile || {}), ...(result.user || {}), is_verified: Boolean(result.user?.email_verified) };
  state.user = { ...state.user, full_name: result.user?.full_name || legalName, display_name: result.user?.display_name || displayName };
  const status = $('#profile-status');
  if (status) status.textContent = 'Profile and billing information saved.';
  toast('Your profile has been updated.', 'success');
  renderPage();
}

function flipBusinessCard() {
  state.businessCardFlipped = !state.businessCardFlipped;
  const inner = $('#business-card-inner');
  const button = $('[data-action="flip-business-card"]');
  inner?.classList.toggle('flipped', state.businessCardFlipped);
  button?.setAttribute('aria-pressed', String(state.businessCardFlipped));
  if (button) button.textContent = state.businessCardFlipped ? 'Show front' : 'Flip card';
}

async function copyBusinessCardLink() {
  await copyText(CONFIG.siteUrl);
  toast('Official WEMABEATZ website link copied.', 'success');
}

function saveBusinessCardVCard() {
  if (!state.user) throw new Error('Sign in to save your WEMABEATZ contact card.');
  const profile = state.profile || {};
  const clean = value => String(value || '').replace(/\\\\/g,'\\\\\\\\').replace(/;/g,'\\\\;').replace(/,/g,'\\\\,').replace(/\r?\n/g,'\\\\n');
  const name = profile.full_name || state.user.user_metadata?.full_name || 'WEMABEATZ Artist';
  const memberCode = profile.member_code || ('WBZ-' + String(state.user.id).replaceAll('-','').slice(0,10).toUpperCase());
  const vcard = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:' + clean(name) + ';;;;',
    'FN:' + clean(name),
    'ORG:WEMABEATZ263',
    'TITLE:' + clean(state.isAdmin ? 'Music Producer; Sound Designer; Beatmaker' : 'Verified Artist / Client'),
    'EMAIL;TYPE=WORK:' + clean(CONFIG.contacts.email),
    'URL:' + clean(CONFIG.siteUrl),
    'URL;TYPE=YOUTUBE:' + clean(CONFIG.youtubeUrl),
    'URL;TYPE=INSTAGRAM:https://instagram.com/prod.wemabeatz',
    'URL;TYPE=TIKTOK:https://tiktok.com/@prod.wemabeatz',
    'TEL;TYPE=WORK,VOICE:' + clean(CONFIG.contacts.callNumber || CONFIG.contacts.whatsappNumber),
    'TEL;TYPE=CELL,WHATSAPP:' + clean(CONFIG.contacts.whatsappNumber),
    'NOTE:' + clean('WEMABEATZ263 member reference ' + memberCode + '. Beats that hit different.'),
    'END:VCARD'
  ].join('\r\n') + '\r\n';
  const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'WEMABEATZ263-' + memberCode + '.vcf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('WEMABEATZ contact card saved.', 'success');
}

function printBusinessCard() {
  if (!state.user) throw new Error('Sign in to print your WEMABEATZ business card.');
  document.body.classList.add('print-business-card');
  const cleanup = () => document.body.classList.remove('print-business-card');
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  setTimeout(cleanup, 3000);
}

async function downloadMemberCard() {
  if (!state.user) throw new Error('Sign in to download your WEMABEATZ business card.');
  const canvas = document.createElement('canvas');
  canvas.width = 2400;
  canvas.height = 760;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not create the business card image.');
  const profile = state.profile || {};
  const name = profile.full_name || state.user.user_metadata?.full_name || 'WEMABEATZ Artist';
  const role = state.isAdmin ? 'Music Producer · Sound Designer · Beatmaker' : 'Verified Artist / Client Member';
  const memberCode = profile.member_code || ('WBZ-' + String(state.user.id).replaceAll('-','').slice(0,10).toUpperCase());
  const verified = state.isAdmin || profile.is_verified === true;
  const email = CONFIG.contacts.email;
  const phone = CONFIG.contacts.callNumber || CONFIG.contacts.whatsappNumber || '';
  const whatsapp = CONFIG.contacts.whatsappNumber || '';
  const drawText = (text, x, y, font, color, maxWidth) => {
    ctx.font = font;
    ctx.fillStyle = color;
    let output = String(text || '');
    while (maxWidth && ctx.measureText(output).width > maxWidth && output.length > 3) output = output.slice(0,-2) + '…';
    if (maxWidth) ctx.fillText(output, x, y, maxWidth);
    else ctx.fillText(output, x, y);
  };
  const drawPanel = x => {
    const gradient = ctx.createLinearGradient(x, 0, x + 1120, 700);
    gradient.addColorStop(0, '#090909');
    gradient.addColorStop(0.55, '#15140f');
    gradient.addColorStop(1, '#211c12');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, 0, 1120, 700);
    ctx.strokeStyle = '#cda452';
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 18, 18, 1084, 664);
    ctx.strokeStyle = 'rgba(205,164,82,.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 54, 112);
    ctx.lineTo(x + 1066, 112);
    ctx.stroke();
  };
  ctx.fillStyle = '#050505';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  drawPanel(0);
  drawPanel(1280);
  const logo = new Image();
  logo.src = '/assets/brand-logo.webp';
  await new Promise((resolve,reject) => {
    logo.onload = resolve;
    logo.onerror = () => reject(new Error('WEMABEATZ brand artwork could not be loaded.'));
  });
  ctx.drawImage(logo, 74, 150, 210, 210);
  drawText('WEMABEATZ263', 330, 205, '900 66px Arial', '#f4f0e6', 700);
  drawText('PRODUCTION  ·  SOUND  ·  MUSIC', 336, 254, '700 22px Arial', '#d8ad55', 700);
  drawText('OFFICIAL DIGITAL BUSINESS CARD', 74, 90, '700 22px Arial', '#d8ad55', 900);
  drawText(name, 74, 470, '800 46px Arial', '#ffffff', 1000);
  drawText(role, 76, 522, '600 23px Arial', '#d6d0c2', 1000);
  drawText((verified ? '✓ VERIFIED MEMBER' : 'OFFICIAL WEMABEATZ MEMBER') + '   ·   ' + memberCode, 76, 600, '700 20px Arial', '#c9a65c', 1000);
  drawText('BEATS THAT HIT DIFFERENT', 76, 645, '700 18px Arial', '#b9e52e', 1000);

  drawText('OFFICIAL CONTACT', 1340, 82, '700 22px Arial', '#d8ad55', 800);
  drawText('Connect with WEMABEATZ', 1340, 163, '800 42px Arial', '#f4f0e6', 720);
  const contactRows = [
    ['BUSINESS EMAIL', email],
    ['WEBSITE', 'wemabeatz263.pages.dev'],
    ['YOUTUBE', '@Prod.Wemabeatz263'],
    ['INSTAGRAM', '@prod.wemabeatz'],
    ['TIKTOK', '@prod.wemabeatz'],
    ['WHATSAPP / PHONE', whatsapp || phone]
  ];
  let y = 255;
  for (const [label, value] of contactRows) {
    drawText(label, 1340, y, '700 14px Arial', '#cda452', 620);
    drawText(value, 1340, y + 29, '600 21px Arial', '#f3f0e8', 640);
    y += 66;
  }
  drawText('PROD.WEMABEATZ', 1340, 665, '700 19px Arial', '#cda452', 600);
  drawText('YOUR SOUND. YOUR IDENTITY.', 1340, 695, '600 15px Arial', '#b9e52e', 650);
  const qr = new Image();
  qr.crossOrigin = 'anonymous';
  qr.src = 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&format=png&data=' + encodeURIComponent(CONFIG.siteUrl);
  try {
    await new Promise((resolve,reject) => {
      qr.onload = resolve;
      qr.onerror = () => reject(new Error('QR image unavailable'));
    });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2050, 235, 245, 245);
    ctx.drawImage(qr, 2060, 245, 225, 225);
    drawText('SCAN TO VISIT', 2070, 510, '700 17px Arial', '#d8ad55', 220);
  } catch {
    drawText(CONFIG.siteUrl, 2050, 360, '700 14px Arial', '#f4f0e6', 245);
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Your browser could not export the business card PNG.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'WEMABEATZ263-business-card-' + memberCode + '.png';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Both sides of your WEMABEATZ business card were exported.', 'success');
}

function paymentReturnPage() {
  return `${pageHeading('Secure payment status','Your order is being confirmed.','The return from a payment provider is not proof of payment. WEMABEATZ checks the provider status on the server before issuing your ticket or downloads.')}<section class="section"><div class="container form-card" style="max-width:680px"><div id="payment-return-status"><span class="eyebrow">Checking order status</span><h2>Waiting for payment confirmation…</h2><p class="muted">Keep this page open or visit My Account to see the final status.</p></div><div class="hero-ctas"><a class="btn btn-ghost" href="/account" data-link>My account</a><a class="btn btn-primary" href="/store" data-link>Back to store</a></div></div></section>`;
}
async function refreshPaymentReturn() {
  const orderId = new URLSearchParams(location.search).get('order');
  const target = $('#payment-return-status');
  if (!target) return;
  if (!orderId || !state.user) {
    target.innerHTML = '<h2>Sign in to check your order.</h2><p class="muted">Your payment return is not proof of payment. Sign in to view the final order status.</p>';
    return;
  }
  try {
    const data = await api('/api/commerce/orders');
    const order = (data.orders || []).find(item => item.id === orderId);
    if (!order) throw new Error('This order could not be found in your account.');
    if (order.status === 'approved') {
      target.innerHTML = '<span class="success-mark">✓</span><span class="eyebrow">Payment approved</span><h2>Your order is approved.</h2><p>' + esc(order.order_code) + ' · ' + money(order.total_cents) + '</p>' +
        (order.receipt_number ? '<p class="gold">Official receipt: ' + esc(order.receipt_number) + '</p>' : '');
    } else {
      target.innerHTML = '<span class="eyebrow">' + esc(order.status) + '</span><h2>Payment is not approved yet.</h2><p class="muted">Order ' + esc(order.order_code) + ' remains ' + esc(order.status) + '. The payment review is handled by WEMABEATZ.</p><button class="btn btn-ghost" data-action="refresh-payment">Refresh status</button>';
    }
  } catch (error) {
    target.innerHTML = '<h2>We could not check this order.</h2><p class="muted">' + esc(error.message || 'Order status is unavailable.') + '</p><a class="btn btn-primary" href="/account" data-link>Open My Account</a>';
  }
}

async function lookupYoutubeVideo(form) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  const url = String(new FormData(form).get('url') || '').trim();
  if (!url) throw new Error('Paste a public YouTube video link or video ID.');
  const session = await currentSession();
  if (!session?.user) throw new Error('Your administrator session has expired. Sign in again.');
  const submit = form.querySelector('[type="submit"]');
  if (submit) { submit.disabled = true; submit.textContent = 'Fetching metadata…'; }
  state.youtubeDraftError = null;
  try {
    const result = await authenticatedApi('/api/admin/youtube-lookup', session, {
      method: 'POST',
      body: JSON.stringify({ url })
    });
    if (!result?.video?.video_id) throw new Error('YouTube did not return a valid video record.');
    state.youtubeDraft = result.video;
    renderPage();
    toast('Video metadata fetched. Verify the fields and save it as a private draft.', 'success', 6500);
  } finally {
    if (submit?.isConnected) { submit.disabled = false; submit.textContent = 'Fetch video details'; }
  }
}

async function saveYoutubeDraft(form) {
  if (!state.isAdmin) throw new Error('Administrator access is required.');
  if (!state.youtubeDraft?.video_id) throw new Error('Fetch a YouTube video before saving a draft.');
  const fd = new FormData(form);
  const title = String(fd.get('clean_title') || '').trim();
  const genre = String(fd.get('genre') || '').trim();
  const bpmRaw = String(fd.get('bpm') || '').trim();
  const bpm = bpmRaw ? Number(bpmRaw) : null;
  if (title.length < 2 || title.length > 120) throw new Error('The store title must contain 2 to 120 characters.');
  if (genre.length < 2 || genre.length > 40) throw new Error('Genre must contain 2 to 40 characters.');
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 40 || bpm > 240)) throw new Error('BPM must be a whole number between 40 and 240.');
  const tags = value => String(value || '').split(',').map(x => x.trim()).filter(Boolean).slice(0,6);
  const session = await currentSession();
  const submit = form.querySelector('[type="submit"]');
  if (submit) { submit.disabled = true; submit.textContent = 'Saving draft…'; }
  try {
    const result = await authenticatedApi('/api/admin/youtube-save-draft', session, {
      method: 'POST',
      body: JSON.stringify({
        video: state.youtubeDraft,
        clean_title: title,
        genre,
        bpm,
        musical_key: String(fd.get('musical_key') || '').trim(),
        artist_tags: tags(fd.get('artist_tags')),
        mood_tags: tags(fd.get('mood_tags'))
      })
    });
    state.youtubeDraft = null;
    state.youtubeDraftError = null;
    await loadAdminTab();
    renderPage();
    toast('YouTube metadata saved as a private draft. Add licensed master files before publishing.', 'success', 7000);
    return result;
  } finally {
    if (submit?.isConnected) { submit.disabled = false; submit.textContent = 'Save as private draft'; }
  }
}

async function syncYoutube() {
  const session=await currentSession();
  const result=await authenticatedApi('/api/admin/youtube-sync',session,{method:'POST',body:JSON.stringify({})});
  await refreshCatalog(); renderPage(); toast(`YouTube sync completed. ${result.synced || 0} videos checked.`,'success');
}

async function copyText(value) {
  const text = String(value ?? '');
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Copy is unavailable in this browser. Please select and copy the text manually.');
  return true;
}
function mobileMenu(forceOpen) {
  const nav = $('#mobile-nav');
  if (!nav) return;
  const wasOpen = nav.classList.contains('open');
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : !wasOpen;
  if (shouldOpen && !wasOpen) mobileNavReturnFocus = document.activeElement;
  nav.classList.toggle('open', shouldOpen);
  nav.setAttribute('aria-hidden', String(!shouldOpen));
  $('[data-action="mobile-menu"]')?.setAttribute('aria-expanded', String(shouldOpen));
  if (shouldOpen && !wasOpen) {
    ModalLockManager.lock('mobile');
    nav.querySelector('.mobile-nav-links a, .mobile-nav-signin, button')?.focus({ preventScroll: true });
  } else if (!shouldOpen && wasOpen) {
    ModalLockManager.unlock('mobile');
    const target = mobileNavReturnFocus?.isConnected ? mobileNavReturnFocus : $('[data-action="mobile-menu"]');
    mobileNavReturnFocus = null;
    target?.focus({ preventScroll: true });
  }
}
function openExpandedPlayer() {
  const player = $('#expanded-player');
  if (!player) return;
  player.hidden = false;
  player.classList.remove('minimized');
  player.setAttribute('aria-modal','true');
  if (!player.classList.contains('open')) {
    player.classList.add('open');
    player.setAttribute('aria-hidden','false');
    ModalLockManager.lock('player');
  }
}
function closeExpandedPlayer(force = false) {
  const player = $('#expanded-player');
  if (!player) return;
  const wasOpen = Boolean(player.classList.contains('open'));
  const active = getCurrentTrack();
  const preserveVideo = !force && active?.source === 'youtube' && Boolean(active.youtube_video_id);
  player.classList.remove('open');
  player?.setAttribute('aria-hidden','true');
  player?.setAttribute('aria-modal','false');
  if (preserveVideo && window.WemaUnifiedPlayer?.minimize?.()) {
    player.hidden = false;
  } else {
    player.classList.remove('minimized');
    player.hidden = true;
  }
  if (wasOpen) ModalLockManager.unlock('player');
}

window.addEventListener('wema:player-stop', () => {
  closeExpandedPlayer(true);
});
function closeTransientOverlays() {
  if ($('#active-modal')) closeModal();
  if ($('#cart-drawer.open')) closeDrawer();
  else ModalLockManager.unlock('drawer');
  if ($('#mobile-nav.open')) mobileMenu(false);
  else ModalLockManager.unlock('mobile');
  if ($('#expanded-player.open')) closeExpandedPlayer();
  else ModalLockManager.unlock('player');
  ModalLockManager.reset();
  document.body.classList.remove('drawer-open');
}
function preparePageRender() {
  if ($('#cart-drawer.open')) closeDrawer();
  else ModalLockManager.unlock('drawer');
  if ($('#mobile-nav.open')) mobileMenu(false);
  else ModalLockManager.unlock('mobile');
  if ($('#expanded-player.open')) closeExpandedPlayer();
  else ModalLockManager.unlock('player');
}
function focusSearch() {
  showModal('Search WEMABEATZ', `<form id="search-form" class="search-modal-form">
    <label for="global-search">Find a beat, artist or genre</label>
    <div class="search-field">${icon('search')}<input id="global-search" name="query" type="search" maxlength="100" autocomplete="off" placeholder="Try Traphall, ZimDancehall or Afro…" value="${esc(state.search)}" required></div>
    <button type="submit" class="btn btn-primary btn-block">Search the store</button>
  </form>`);
  setTimeout(() => $('#global-search')?.focus({ preventScroll: true }), 0);
}
function submitSearch(form) {
  state.search = String(new FormData(form).get('query') || '').trim().slice(0, 100);
  state.genre = 'All';
  state.listFilter = 'all';
  closeModal();
  if (state.route !== '/store') { clearToasts(); history.pushState({}, '', '/store'); state.route = '/store'; }
  renderPage();
  window.scrollTo({ top: 0, behavior: 'instant' });
  $('#store-search')?.focus();
}
function navigate(path, options = {}) {
  let target;
  try { target = new URL(String(path || '/'), window.location.origin); }
  catch { throw new Error('That page address is invalid.'); }
  if (target.origin !== window.location.origin) {
    window.location.assign(target.href);
    return;
  }
  const route = target.pathname || '/';
  const destination = route + target.search + target.hash;
  const current = location.pathname + location.search + location.hash;
  if (destination === current) return;
  closeTransientOverlays();
  clearToasts();
  history.pushState({}, '', destination);
  state.route = route;
  if (route === '/store' && !options.preserveStoreState) {
    state.search = '';
    state.genre = 'All';
    state.listFilter = 'all';
  }
  renderPage();
  if (target.hash) {
    requestAnimationFrame(() => {
      let id = target.hash.slice(1);
      try { id = decodeURIComponent(id); } catch {}
      document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
  } else if (!options.preserveScroll) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  mobileMenu(false);
}

// Broken remote artwork falls back to the locally bundled brand image without inline event handlers.
document.addEventListener('error', event => {
  const image=event.target;
  if(image instanceof HTMLImageElement && image.dataset.fallbackSrc && image.dataset.fallbackApplied!=='true') {
    image.dataset.fallbackApplied='true';
    image.src=image.dataset.fallbackSrc;
  }
}, true);

// Click routing preserves open-in-new-tab, middle-click, modifier keys and real href behaviour.
document.addEventListener('click', event => {
  const anchor=event.target.closest('a[data-link]');
  if(anchor && event.button===0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && anchor.target!=='_blank') {
    event.preventDefault(); navigate(anchor.getAttribute('href'));
  }
});
window.addEventListener('popstate', () => {
  closeTransientOverlays();
  clearToasts();
  state.route = location.pathname;
  renderPage();
  if (location.hash) requestAnimationFrame(() => {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'auto' });
  });
});

document.addEventListener('click', async event => {
  if (!event.target.closest('.theme-wrap')) {
    $('#theme-menu')?.classList.add('hidden');
    $('[data-action="theme-menu"]')?.setAttribute('aria-expanded', 'false');
  }
  if (event.target.id === 'cart-drawer') { closeDrawer(); return; }
  if (event.target.id === 'mobile-nav') { mobileMenu(false); return; }
  const button=event.target.closest('[data-action]'); if(!button) return;
  const action=button.dataset.action;
  try {
    if(action==='reload') location.reload();
    else if(action==='auth') { mobileMenu(false); openAuth(); }
    else if(action==='close-modal') closeModal();
    else if(action==='auth-tab') openAuth(button.dataset.tab);
    else if(action==='google-login') {
      const authForm = $('#auth-form');
      const signupMode = Boolean(authForm?.querySelector('[name="confirm_password"]'));
      let termsQuery = '';
      if (signupMode) {
        const terms = authForm.querySelector('[name="terms"]');
        if (!terms?.checked) {
          setAuthFieldError(authForm, 'terms', 'You must agree to the Terms & Conditions and Privacy Policy before creating a Google account.');
          terms?.focus();
          return;
        }
        termsQuery = '&terms_accepted=true&terms_version=' + encodeURIComponent(CONFIG.termsVersion);
      }
      const nextPath = window.location.pathname + window.location.search;
      button.disabled = true;
      button.classList.add('is-loading');
      button.setAttribute('aria-busy', 'true');
      window.location.assign('/api/auth/google?next=' + encodeURIComponent(nextPath) + termsQuery);
      return;
    }
    else if(action==='resend-verification') {
      await resendVerificationEmail(button.dataset.email || state.user?.email, button);
    }
    else if(action==='forgot-password') forgotPassword();
    else if(action==='resend-otp') {
      await resendVerificationEmail(state.user?.email, button);
    }
    else if(action==='password-reset') {
      const email=state.user?.email;
      if(!email) return openAuth();
      await api('/api/auth/forgot',{method:'POST',body:JSON.stringify({email})});
      toast('If the account is registered, a password reset email has been sent.','success',6500);
    }
    else if(action==='logout') {
      let serverCleared = false;
      try {
        await api('/api/auth/logout',{method:'POST',body:JSON.stringify({})});
        serverCleared = true;
      } catch (logoutError) {
        console.warn('[WEMABEATZ] Server logout could not be confirmed; clearing local account state.', { status: logoutError?.status || 0 });
      } finally {
        state.user=null;state.profile=null;state.isAdmin=false;state.accountSuspended=false;state.notifications=[];state.favourites=new Set();state.likes=new Set();
        closeTransientOverlays();renderPage();
      }
      toast(serverCleared ? 'You have signed out.' : 'This device has been signed out locally, but the server could not confirm session revocation. Refresh after reconnecting.', serverCleared ? 'success' : 'warning', 6500);
    }
    else if(action==='cart') openDrawer();
    else if(action==='close-cart') closeDrawer();
    else if(action==='clear-cart') {if(!state.cart.length)return;state.cart=[];storageRemove('wb-cart-pack');saveCart();if($('#cart-items'))$('#cart-items').innerHTML=renderCartItems();}
    else if(action==='remove-cart') {
      const index = Number(button.dataset.index);
      if (!Number.isInteger(index) || index < 0 || index >= state.cart.length) return;
      if (storageGet('wb-cart-pack')) storageRemove('wb-cart-pack');
      state.cart.splice(index, 1);
      if (!state.cart.length) storageRemove('wb-cart-pack');
      saveCart();
      if ($('#cart-items')) $('#cart-items').innerHTML = renderCartItems();
    }
    else if(action==='reset-store-filters') {
      state.search = '';
      state.genre = 'All';
      state.listFilter = 'all';
      state.sort = 'newest';
      renderPage();
      $('#store-search')?.focus({ preventScroll: true });
      toast('Store filters reset.', 'success');
    }
    else if(action==='checkout') await openCheckout();
    else if(action==='theme-menu') {const menu=$('#theme-menu');const open=menu?.classList.toggle('hidden')===false;button.setAttribute('aria-expanded',String(open));if(open)menu?.querySelector('button')?.focus();}
    else if(action==='set-theme') {const theme=THEME_OPTIONS.find(item=>item.id===button.dataset.theme);if(!theme)throw new Error('That theme is not available.');applyTheme(theme.id);$('#theme-menu')?.classList.add('hidden');$('[data-action="theme-menu"]')?.setAttribute('aria-expanded','false');if($('#mobile-nav.open'))mobileMenu(false);renderPage();toast(`${theme.label} applied.`,'success');}
    else if(action==='mobile-menu') mobileMenu();
    else if(action==='focus-search') focusSearch();
    else if(action==='play-track') {
      const track=trackByKey(button.dataset.track);
      if(!track) throw new Error('This release could not be found.');
      const active=getCurrentTrack();
      if(active && String(active.id)===String(track.id) && active.playing) await pauseTrack();
      else if(active && String(active.id)===String(track.id) && !active.error && active.source!=='none') await resumeTrack();
      else {
        const all=currentCatalogue();
        const index=all.findIndex(x=>String(x.id)===String(track.id));
        setQueue(all,index,updatePlayerUI);
        await playTrack(track);
        if(track.source==='manual') recordBeatPlay(track.id);
      }
    }
    else if(action==='toggle-player') { if(state.currentPlayer?.playing) await pauseTrack(); else if(state.currentPlayer) await resumeTrack(); }
    else if(action==='next-track') next();
    else if(action==='previous-track') previous();
    else if(action==='expand-player') openExpandedPlayer();
    else if(action==='close-player') closeExpandedPlayer();
    else if(action==='buy-track') addToCart(trackByKey(button.dataset.track));
    else if(action==='buy-beat-license') {const t=state.catalog.beats.find(x=>String(x.id)===button.dataset.beat);addToCart(t,button.dataset.license);}
    else if(action==='favorite-track') await toggleEngagement('favorite',button.dataset.track);
    else if(action==='like-track') await toggleEngagement('like',button.dataset.track);
    else if(action==='genre') {state.genre=button.dataset.genre;renderPage();}
    else if(action==='list-filter') {
      if (!['all', 'favorites', 'liked'].includes(button.dataset.filter)) throw new Error('That store filter is unavailable.');
      if (button.dataset.filter !== 'all' && !state.user) return openAuth('login');
      state.listFilter = button.dataset.filter;
      renderPage();
    }
    else if(action==='select-bulk') chooseBulk(button.dataset.pack);
    else if(action==='confirm-bulk') await handleBulkConfirm();
    else if(action==='admin-tab') {state.adminTab=button.dataset.tab;renderPage();}
    else if(action==='admin-edit-user') await openAdminUserEditor(button.dataset.user);
    else if(action==='admin-toggle-user-status') await toggleAdminUserStatus(button.dataset.user,button.dataset.status);
    else if(action==='admin-user-password-reset') await sendAdminPasswordReset(button.dataset.user);
    else if(action==='admin-download-document') await downloadAdminDocument(button.dataset.type,button.dataset.document);
    else if(action==='admin-reissue-document') await reissueAdminDocument(button.dataset.type,button.dataset.document);
    else if(action==='account-download-receipt') await downloadAccountReceipt(button.dataset.order);
    else if(action==='account-download-license') await downloadAccountLicence(button.dataset.order,button.dataset.item);
    else if(action==='account-store-filter') {
      const filter=button.dataset.filter;
      if(!['favorites','liked'].includes(filter))throw new Error('That account catalogue view is unavailable.');
      state.listFilter=filter;
      state.route='/store';
      history.pushState({},'','/store');
      renderPage();
    }
    else if(action==='admin-move-order-review') {
      await api('/api/commerce/admin/orders/'+encodeURIComponent(button.dataset.order)+'/review',{method:'POST',body:JSON.stringify({})});
      await loadAdminTab();
      toast('Order moved to administrator approval review.','success');
    }
    else if(action==='admin-verify-payment') {
      const note=String(window.prompt('Verification audit note: identify the EcoCash/PayPal/Western Union source you checked and the matching amount/reference.')||'').trim();
      if(note.length<5)throw new Error('Enter a verification note of at least 5 characters.');
      await api('/api/commerce/admin/orders/'+encodeURIComponent(button.dataset.order)+'/verify-payment',{method:'POST',body:JSON.stringify({note})});
      await loadAdminTab();
      toast('Payment verification recorded. The order is ready for approval review.','success');
    }
    else if(action==='admin-investigate-order') {
      const note=String(window.prompt('Investigation reason (minimum 5 characters):')||'').trim();
      if(note.length<5)throw new Error('Enter an investigation reason of at least 5 characters.');
      await api('/api/commerce/admin/orders/'+encodeURIComponent(button.dataset.order)+'/investigate',{method:'POST',body:JSON.stringify({note})});
      await loadAdminTab();
      toast('Order flagged and audit logged.','success');
    }
    else if(action==='admin-refund-order') {
      const note=String(window.prompt('Enter the external refund reference or refund reason. Only use this after the funds have actually been returned:')||'').trim();
      if(note.length<5)throw new Error('Enter a refund reference or reason of at least 5 characters.');
      await api('/api/commerce/admin/orders/'+encodeURIComponent(button.dataset.order)+'/refund',{method:'POST',body:JSON.stringify({reason:note})});
      await loadAdminTab();
      toast('Refund status recorded. This action does not send funds to the customer.','success',6500);
    }
    else if(action==='request-profile-change') openProfileChangeRequest();
    else if(action==='admin-review-profile-change') await reviewProfileChange(button.dataset.request,button.dataset.approve==='true');
    else if(action==='remove-admin-file') removeAdminFile(button.dataset.file);
    else if(action==='cancel-admin-upload') await cancelAdminUpload();
    else if(action==='admin-attach-order-media') openOrderDeliveryModal(button.dataset.order,button.dataset.beat,button.dataset.license,button.dataset.title,button.dataset.hasMp3==='true',button.dataset.hasWav==='true');
    else if(action==='edit-beat') editBeat(button.dataset.beat);
    else if(action==='attach-beat-media') {
      const premium = button.dataset.premium === 'true';
      openOrderDeliveryModal('', button.dataset.beat, premium ? 'premium' : 'basic', button.dataset.title,
        button.dataset.hasMp3 === 'true', button.dataset.hasWav === 'true');
    }
    else if(action==='feature-beat') { if(!state.isAdmin) throw new Error('Administrator access is required.'); await api('/api/admin/beats/' + encodeURIComponent(button.dataset.beat) + '/feature',{method:'POST',body:JSON.stringify({featured:button.dataset.featured!=='true'})}); await refreshCatalog(); await loadAdminTab(); renderPage(); toast('Homepage feature setting updated.','success'); }
    else if(action==='beat-visibility') await setBeatVisibility(button.dataset.beat,button.dataset.published==='true');
    else if(action==='beat-exclusive') await setBeatExclusive(button.dataset.beat,button.dataset.sold!=='true');
    else if(action==='beat-archive') await archiveBeat(button.dataset.beat);
    else if(action==='sync-youtube') await syncYoutube();
    else if(action==='clear-youtube-draft') {state.youtubeDraft=null;state.youtubeDraftError=null;renderPage();}
    else if(action==='download-ticket') await downloadTicket(button.dataset.order);
    else if(action==='download-member-card') await downloadMemberCard();
    else if(action==='flip-business-card') flipBusinessCard();
    else if(action==='copy-business-card') await copyBusinessCardLink();
    else if(action==='save-business-card-vcard') saveBusinessCardVCard();
    else if(action==='print-business-card') printBusinessCard();
    else if(action==='download-license') await downloadAgreement(button.dataset.license);
    else if(action==='refresh-payment') await refreshPaymentReturn();
    else if(action==='admin-review-payment') await reviewManualPayment(button.dataset.order,button.dataset.approve==='true');
    else if(action==='admin-payment-proof') await openAdminProof(button.dataset.payment);
    else if(action==='download-file') { const result=await api('/api/storage/sign-download',{method:'POST',body:JSON.stringify({order_item_id:button.dataset.item,media_type:button.dataset.type})}); if(!result.signed_url) throw new Error('Secure download link was not returned.'); location.href=result.signed_url; }
    else if(action==='notifications') {
      if(!state.user) {openAuth('login','Sign in to view your notifications, receipts, and Account Inbox.');return;}
      if(state.notifications.length) showModal('Your notifications',state.notifications.map(n=>`<div class="order-card"><strong>${esc(n.title)}</strong><p class="small muted">${esc(n.body||'')} · ${date(n.created_at)}</p></div>`).join(''));
      else showModal('Your notifications','<div class="track-empty"><strong>You are all caught up.</strong>New order and account alerts will appear here.</div>');
    }
    else if(action==='share-beat') {
      const slug = button.dataset.slug || button.dataset.beat || '';
      if (!slug) throw new Error('This beat does not have a shareable link yet.');
      const url = CONFIG.siteUrl.replace(/\/$/, '') + '/beat/' + encodeURIComponent(slug);
      await copyText(url);
      toast('Copied!', 'success');
    }
    else if(action==='share-copy-open') {
      await copyText(button.dataset.copyUrl || location.href);
      toast('Copied! Paste the beat link into your post.', 'success');
    }
    else if(action==='copy') {await copyText(button.dataset.copy);toast('Copied!','success');}
  } catch(error) { toast(error.message||'Something went wrong. Please try again.','error',6000); }
});

document.addEventListener('submit', async event=>{
  const form=event.target;
  try {
    if(form.id==='search-form') {event.preventDefault();submitSearch(form);}
    if(form.id==='verify-form') {event.preventDefault();await handleVerify(form);}
    if(form.id==='reset-form') {event.preventDefault();await handleReset(form);}
    if(form.id==='password-update-form') {event.preventDefault();await handlePasswordUpdate(form);}
    if(form.id==='checkout-form') {
      event.preventDefault();
      if (form.dataset.submitting === 'true') return;
      form.dataset.submitting = 'true';
      const btn = form.querySelector('[type=submit]');
      if (btn) { btn.disabled = true; btn.classList.add('is-loading'); btn.setAttribute('aria-busy','true'); btn.textContent='Creating order…'; }
      try {
        await handleCheckout(form);
      } finally {
        form.dataset.submitting = 'false';
        if (btn?.isConnected) { btn.disabled = false; btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy'); btn.textContent='Create order and continue'; }
      }
    }
    if(form.id==='collab-form') {
      event.preventDefault();
      if (!validateCollabForm(form)) return;
      const btn = form.querySelector('[type=submit]');
      if (form.dataset.submitting === 'true') return;
      form.dataset.submitting = 'true';
      if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; btn.setAttribute('aria-busy', 'true'); }
      try {
        await submitCollab(form);
      } finally {
        form.dataset.submitting = 'false';
        if (btn?.isConnected) { btn.disabled = false; btn.textContent = 'Submit project enquiry'; btn.removeAttribute('aria-busy'); }
      }
    }
    if(form.id==='admin-beat-form') {event.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;btn.textContent='Uploading…';try{await adminUpload(form);}finally{btn.disabled=false;btn.textContent='Upload and publish beat';}}
    if(form.id==='order-beat-media-form') {event.preventDefault();const btn=form.querySelector('[type=submit]');if(btn){btn.disabled=true;btn.textContent='Uploading…';}try{await saveOrderDeliveryMedia(form);}finally{if(btn?.isConnected){btn.disabled=false;btn.textContent='Upload and attach to order';}}}
    if(form.id==='edit-beat-form') {event.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;btn.textContent='Saving…';try{await saveBeatEdits(form);}finally{btn.disabled=false;btn.textContent='Save beat changes';}}
    if(form.id==='manual-proof-form') {event.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;btn.textContent='Submitting proof…';try{await submitManualProof(form);}finally{btn.disabled=false;btn.textContent='Submit proof for review';}}
    if(form.id==='profile-form') {event.preventDefault();const btn=form.querySelector('[type=submit]');btn.disabled=true;try{await updateProfile(form);}finally{btn.disabled=false;}}
    if(form.id==='admin-user-form') {
      event.preventDefault();
      if(form.dataset.submitting==='true')return;
      form.dataset.submitting='true';
      const btn=form.querySelector('[type=submit]');
      if(btn){btn.disabled=true;btn.classList.add('is-loading');btn.setAttribute('aria-busy','true');btn.textContent='Saving…';}
      try{await saveAdminUser(form);}
      finally{form.dataset.submitting='false';if(btn?.isConnected){btn.disabled=false;btn.classList.remove('is-loading');btn.removeAttribute('aria-busy');btn.textContent='Save user changes';}}
    }
    if(form.id==='profile-change-request-form') {event.preventDefault();if(!form.reportValidity())return;const btn=form.querySelector('[type=submit]');try{await submitProfileChangeRequest(form);}finally{if(btn?.isConnected)btn.disabled=false;}}
    if(form.id==='youtube-lookup-form') {event.preventDefault();if(!form.reportValidity())return;await lookupYoutubeVideo(form);}
    if(form.id==='youtube-save-draft-form') {event.preventDefault();if(!form.reportValidity())return;await saveYoutubeDraft(form);}
  } catch(error) {
    toast(error.message||'Your request could not be completed.','error',6500);
    const status=form.querySelector('.form-help') || form.querySelector('#reset-status');
    if(status)status.textContent=error.message;
  }
});

document.addEventListener('input',event=>{
  if(event.target.id==='store-search') {state.search=event.target.value;const pos=event.target.selectionStart;renderPage();const search=$('#store-search');if(search){search.focus();search.setSelectionRange(pos,pos);}}
  if(event.target.matches('input[name="bulk-beat"]')) {
    const n=qsa('input[name="bulk-beat"]:checked').length;const max=state.selectedBulkPack?.beats||0;
    $('#bulk-selected-count').textContent=`${n} / ${max} selected`;$('#bulk-confirm').disabled=n!==max;
  }
});
document.addEventListener('change', async event => {
  if(event.target.matches('#admin-beat-form input[type="file"],#order-beat-media-form input[type="file"]')) { rememberAdminFile(event.target); return; }
  if (event.target.id === 'store-sort') {
    if (!['newest', 'popular', 'price-low', 'price-high'].includes(event.target.value)) return;
    state.sort = event.target.value;
    renderPage();
  }
  if (event.target.matches('[data-cart-license]')) {
    const index = Number(event.target.dataset.index);
    const item = state.cart[index];
    if (!item || storageGet('wb-cart-pack')) return;
    const beat = (state.catalog.beats || []).find(candidate => String(candidate.id) === String(item.beat_id));
    const license = (beat?.licenses || []).find(candidate => String(candidate.id) === String(event.target.value));
    if (!license || license.price_cents == null) {
      toast('That licence is no longer available. Refresh the catalogue and try again.', 'warning');
      updateCartDrawerState();
      return;
    }
    item.license_id = license.id;
    item.license_name = license.name;
    item.license_terms = license.terms || '';
    item.terms_version = license.terms_version || '';
    item.price_cents = Number(license.price_cents);
    saveCart();
    toast('Cart licence updated.', 'success');
  }
  if (event.target.id === 'cart-terms-accept' && event.target.checked) {
    const error = $('#cart-terms-error');
    if (error) error.hidden = true;
    event.target.removeAttribute('aria-invalid');
  }
  if(event.target.id==='player-seek'||event.target.id==='expanded-seek')seek(event.target.value);
  if(event.target.matches('[data-collab-status]')) {
    try {
      if(!state.isAdmin) throw new Error('Administrator access is required.');
      await api('/api/admin/collabs/' + encodeURIComponent(event.target.dataset.id), {
        method: 'PUT',
        body: JSON.stringify({ status: event.target.value })
      });
      toast('Enquiry status updated in D1.','success');
    } catch(error) { toast(error.message||'Could not update the enquiry.','error'); }
  }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
    const top = ModalLockManager.top();
    if (top === 'modal') { closeModal(); event.preventDefault(); return; }
    if (top === 'drawer') { closeDrawer(); event.preventDefault(); return; }
    if (top === 'mobile') { mobileMenu(false); event.preventDefault(); return; }
    if (top === 'player') { closeExpandedPlayer(); event.preventDefault(); return; }
    const themeWasOpen = Boolean($('#theme-menu') && !$('#theme-menu').classList.contains('hidden'));
    if (themeWasOpen) {
      $('#theme-menu')?.classList.add('hidden');
      $('[data-action="theme-menu"]')?.setAttribute('aria-expanded','false');
      $('[data-action="theme-menu"]')?.focus();
    }
    return;
  }
  if(event.key==='Tab'){
    const modal=ModalLockManager.target();
    if(!modal) return;
    const focusable=$('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',modal).filter(el=>el.getClientRects().length);
    if(!focusable.length){event.preventDefault();modal.focus({ preventScroll: true });return;}
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus({ preventScroll: true });}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus({ preventScroll: true });}
  }
});

function safeAuthDestination(value, isAdmin) {
  const candidate = typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/account';
  if (candidate === '/admin' && !isAdmin) return '/account';
  if (!/^\/(?:account|admin|)$/.test(candidate)) return '/account';
  return candidate;
}

async function completeAuthCallback() {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  if (params.has('error') || params.has('error_description')) {
    const providerError = String(params.get('error_description') || params.get('error') || 'Sign-in was cancelled.');
    throw new Error(/access_denied|user_cancelled/i.test(providerError)
      ? 'Google sign-in was cancelled. You can try again or use email and password.'
      : 'Google sign-in could not complete. Please start again.');
  }
  const identity = await api('/api/auth/me');
  if (!identity?.authenticated || !identity.user) throw new Error('No WEMABEATZ session was returned. Please sign in again.');
  const destination = params.get('next') || '/account';
  history.replaceState({}, '', '/auth/callback');
  return destination;
}

function authCallbackPage() {
  if (state.authCallbackError) return '<section class="page-hero"><div class="container page-heading"><span class="eyebrow">Secure account access</span><h1>Sign-in could not be completed.</h1><p>Your account was not changed. Please start again using the secure sign-in option.</p></div></section><section class="section"><div class="container form-card" style="max-width:560px"><div class="notice" role="alert">' + esc(state.authCallbackError) + '</div><div class="hero-ctas"><button class="btn btn-primary" data-action="auth">Try sign in again</button><a class="btn btn-ghost" href="/" data-link>Return home</a></div></div></section>';
  return '<section class="page-hero"><div class="container page-heading"><span class="eyebrow">Secure account access</span><h1>Completing your sign-in.</h1><p>Your secure WEMABEATZ session is being checked.</p></div></section><section class="section"><div class="container form-card" style="max-width:560px"><div class="auth-callback-loading" role="status"><span class="auth-callback-spinner" aria-hidden="true"></span><p>Verifying your secure account session…</p></div></div></section>';
}

function passwordRecoveryFormMarkup(token = '') {
  const missingToken = String(token || '').length < 20;
  const errorMarkup = missingToken
    ? '<div class="notice" role="alert">This password reset link is missing or invalid. Request a new reset email from the Sign in screen.</div>'
    : '';
  return '<form id="password-update-form" novalidate><input type="hidden" name="token" value="' + esc(token) + '">' + errorMarkup +
    '<div class="form-field"><label for="password-update-new">New password</label><input id="password-update-new" name="password" type="password" minlength="10" maxlength="256" autocomplete="new-password" required></div>' +
    '<div class="auth-password-rules"><span>10+ characters</span><span>Uppercase</span><span>Lowercase</span><span>Number</span></div>' +
    '<div class="form-field"><label for="password-update-confirm">Confirm password</label><input id="password-update-confirm" name="confirm_password" type="password" minlength="10" maxlength="256" autocomplete="new-password" required></div>' +
    '<p class="field-error" data-password-update-error hidden></p><button class="btn btn-primary btn-block" type="submit"' + (missingToken ? ' disabled' : '') + '>Update password</button>' +
    '<p class="form-help" role="status">Use at least 10 characters with uppercase, lowercase and a number. The reset link expires after one hour.</p></form>';
}
function passwordResetPage() {
  const token = new URLSearchParams(location.search).get('token') || '';
  return pageHeading('Secure your account', 'Reset password.', 'Enter a new password to finish resetting your WEMABEATZ account.') +
    '<section class="section"><div class="container"><div class="form-card" style="max-width:560px;margin:auto">' +
    passwordRecoveryFormMarkup(token) + '</div></div></section>';
}
function showPasswordRecoveryForm(token = '') {
  const body = passwordRecoveryFormMarkup(token);
  showModal('Set a new password', body);
}
async function init() {
  const app = $('#app');
  try {
    if (!app) throw new Error('Application mount element is missing.');
    let callbackDestination = null;
    let callbackCompleted = false;
    if (location.pathname === '/auth/callback') {
      app.innerHTML = `<main class="auth-callback-screen"><div class="auth-callback-card"><img src="/assets/brand-logo.webp" alt="WEMABEATZ"><strong>SECURE ACCOUNT ACCESS</strong><p>Confirming your sign-in…</p><span class="auth-callback-spinner" aria-hidden="true"></span></div></main>`;
      try {
        callbackDestination = await completeAuthCallback();
        callbackCompleted = true;
      } catch (error) {
        state.authCallbackError = error.message || 'Sign-in could not be completed. Please try again.';
        state.route = '/auth/callback';
      }
    }

    try {
      await refreshUser();
    } catch (error) {
      state.user = null;
      state.profile = null;
      state.isAdmin = false;
      console.warn('[WEMABEATZ] Account profile could not be verified:', error.message || error);
    }

    if (callbackCompleted) {
      const desiredDestination = callbackDestination || (state.isAdmin ? '/admin' : '/account');
      const target = safeAuthDestination(desiredDestination, state.isAdmin);
      state.route = target;
      history.replaceState({}, '', target);
      if (desiredDestination === '/admin' && target !== '/admin') {
        toast('This account does not have administrator access.', 'warning');
      } else if (state.user) {
        toast('Your WEMABEATZ account is connected.', 'success');
      }
    } else {
      state.route = location.pathname;
    }

    await refreshCatalog();
    renderPage();
    if (location.hash) requestAnimationFrame(() => {
      let id = location.hash.slice(1);
      try { id = decodeURIComponent(id); } catch {}
      document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });

    const currentUrl = new URL(window.location.href);
    const verifiedStatus = currentUrl.searchParams.get('verified');
    const oauthStatus = currentUrl.searchParams.get('oauth');
    if (verifiedStatus || oauthStatus) {
      history.replaceState({}, '', location.pathname + location.hash);
      if (verifiedStatus === '1') toast('Your email is verified. Notifications, Receipts, Account Inbox and Checkout are now unlocked.', 'success', 7000);
      else if (verifiedStatus === 'expired') toast('That verification link is invalid or expired. Sign in and request a new verification email.', 'warning', 7000);
      if (oauthStatus === 'cancelled') toast('Google sign-in was cancelled. You can try again or use email and password.', 'info', 6500);
      else if (oauthStatus === 'terms_required') {
        toast('Accept the Terms & Conditions and Privacy Policy before creating a Google account.', 'warning', 7000);
        openAuth('signup');
      } else if (oauthStatus === 'not_configured') toast('Google sign-in is not configured on this deployment. Use email and password.', 'error', 7000);
      else if (oauthStatus && oauthStatus !== 'cancelled') toast('Google sign-in could not complete. Please try again.', 'error', 6500);
    }

    if (state.pendingPasswordRecovery) {
      state.pendingPasswordRecovery = false;
      showPasswordRecoveryForm();
    }

    // /reset-password is rendered as a first-class page route above; do not
    // open a second modal over the page on hard refresh.
  } catch (error) {
    if (app) app.innerHTML = `<main class="section"><div class="container form-card"><h1>WEMABEATZ</h1><p>${esc(error.message || 'The website could not finish loading.')}</p><button class="btn btn-primary" data-action="reload">Refresh website</button><a class="btn btn-ghost" href="${links.whatsapp}" target="_blank" rel="noopener noreferrer">Contact support</a></div></main>`;
    toast('WEMABEATZ encountered a startup problem. Please refresh or contact support.', 'error', 6500);
  } finally {
    setTimeout(() => $('#app-loader')?.classList.add('done'), 75);
  }
}

window.addEventListener('wema:player-error',event=>{
  if (getCurrentTrack()) return;
  const message=String(event.detail?.message||'The player could not start. Please try again.');
  toast(message,'error',6000);
});
window.addEventListener('wema:player-open-expanded',()=>openExpandedPlayer());
window.addEventListener('wema:player-expanded-close',()=>closeExpandedPlayer());

init();
