// SabkaSplit frontend — vanilla JS, no framework. Money in paise internally.
// Zoom lock (user-ordered, native-app feel): block iOS pinch/gesture zoom.
['gesturestart','gesturechange','gestureend'].forEach(e=>document.addEventListener(e,ev=>ev.preventDefault(),{passive:false}));
'use strict';
const $app = document.getElementById('app');
const state = { me: null, lists: [], list: null, listCache: {}, tab: 'lists', listTab: 'entries', joinToken: null, googleLogin: false, emailReset: false, emailVerification: false, verifyToken: null, turnstileSiteKey: '', androidDriveUrl: '', webPush: false, vapidPublicKey: '', pushSubscribed: false, pushBusy: false, pushPrefs: null, csvImport: null, resetToken: null, menuOpen: false, friends: null, friendSearch: null, cashbooks: null, cashbook: null, openCashbookId: null, cashbookView: 'home', cashSearch: '', cashReport: null, cashFrom: '', cashTo: '', cashReportLoading: false, cashReportError: '', cashReportKey: '', cashReportDay: '', cashReportDayDetail: null, cashReportDayEntries: null, cashReportScrollY: 0, cashDateFilter: '', pending: [], chatPending: [], chat: { listId: null, messages: [], loading: false, error: '', hasMore: false, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false }, chatBannerCursor: 0, dmFriend: null, syncing: false, profileEdit: false, accountView: '', safeChatUnlocked: false, chatLockPending: null, appUnlocked: false, appLockPending: null, appLockForgot: false, admin: null, adminLoading: false, adminError: '', categoryFilter: '', online: navigator.onLine !== false, updateVersion: null, refreshing: false };
const VERSION = 'ss-v1.12.81';
// Portrait lock: installed/fullscreen app me browser ko portrait lock bolte hain.
// Normal browser tab/iOS Safari isse mana kar sakta hai; wahan CSS portrait column rakhta hai.
let portraitLockTried=false;
function tryPortraitLock(){
  if(portraitLockTried)return;portraitLockTried=true;
  try{
    const standalone=window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches;
    if((standalone||document.fullscreenElement)&&screen.orientation&&screen.orientation.lock){
      const p=screen.orientation.lock('portrait');if(p&&p.catch)p.catch(()=>{});
    }
  }catch(e){}
}
function syncDeviceAngle(){
  let angle=0;
  try{
    if(screen.orientation&&typeof screen.orientation.angle==='number')angle=screen.orientation.angle;
    else if(typeof window.orientation==='number')angle=window.orientation===-90?90:window.orientation===90?270:window.orientation;
  }catch(e){}
  document.documentElement.dataset.deviceAngle=String(((angle%360)+360)%360);
}
syncDeviceAngle();
window.addEventListener('resize',syncDeviceAngle,{passive:true});
window.addEventListener('orientationchange',()=>setTimeout(syncDeviceAngle,50));
try{if(screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener('change',syncDeviceAngle);}catch(e){}
window.addEventListener('pointerdown',tryPortraitLock,{once:true,passive:true});
window.addEventListener('keydown',tryPortraitLock,{once:true});
document.addEventListener('fullscreenchange',()=>{portraitLockTried=false;tryPortraitLock();});


// Popover/menu band karna: bahar kahin bhi tap = sirf menu band, neeche
// wali cheez par wohi tap nahi lagega. Menu ke andar aur use kholne wale
// button par tap normal chalega.
function positionMenuPanel(panel, button) {
  if (!panel || !button || panel.hidden) return;
  panel.classList.remove('menu-up');
  const panelRect = panel.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  const footerSpace = 112;
  const spaceBelow = window.innerHeight - footerSpace - buttonRect.bottom;
  const spaceAbove = buttonRect.top;
  if (panelRect.height > spaceBelow && spaceAbove > panelRect.height + 8) {
    panel.classList.add('menu-up');
  }
}
function closeOpenMenus() {
  let closed = false;
  if (state.menuOpen) { state.menuOpen = false; closed = true; render(); }
  const detailMenu = document.getElementById('detail-menu');
  if (detailMenu && !detailMenu.hidden) { detailMenu.hidden = true; closed = true; }
  document.querySelectorAll('.friend-menu:not([hidden])').forEach((m) => { m.hidden = true; closed = true; });
  document.querySelectorAll('[data-friend-menu][aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  document.querySelectorAll('.admin-menu:not([hidden])').forEach((m) => { m.hidden = true; closed = true; });
  document.querySelectorAll('[data-admin-menu][aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  return closed;
}
document.addEventListener('click', (e) => {
  const overflow = document.getElementById('overflow-menu');
  const detailMenu = document.getElementById('detail-menu');
  const detailOpen = detailMenu && !detailMenu.hidden;
  const friendOpen = !!document.querySelector('.friend-menu:not([hidden])');
  const adminOpen = !!document.querySelector('.admin-menu:not([hidden])');
  if (!state.menuOpen && !detailOpen && !friendOpen && !adminOpen) return;
  const inside = (overflow && overflow.contains(e.target))
    || (detailOpen && detailMenu.contains(e.target))
    || e.target.closest?.('#menu-btn, #detail-menu-btn, .friend-menu, [data-friend-menu], .admin-menu, [data-admin-menu]');
  if (inside) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  closeOpenMenus();
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const picker = document.getElementById('category-filter-picker')
    || document.getElementById('category-picker');
  if (picker) { picker.remove(); return; }
  if (closeOpenMenus()) return;
  // Sheet/confirm ke bahar tap pehle se band karta hai; Escape bhi wahi kare.
  const confirm = document.getElementById('confirmwrap');
  if (confirm) { confirm.click(); return; }
  if (document.getElementById('sheet')) closeSheet();
});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (paise) => '₹' + (Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
const rsSigned = (paise) => (paise < 0 ? '−' : '') + rs(paise);
// Ek hi rang ka niyam har jagah: lena hai (positive) = hara, dena hai
// (negative) = laal, settled (zero) = neutral grey. Shabd hamesha saath.
const balClass = (net) => net > 0 ? 'pos' : net < 0 ? 'neg' : 'zero';
const today = () => new Date().toISOString().slice(0, 10);
// Amount field me hisaab bhi chalega: "150+155+160" -> 46500 paise.
// Parser public/calc.js me hai (eval kabhi nahi); na mile to seedha number.
const calcPaise = (v) => (window.TKCalc ? window.TKCalc.amountToPaise(v)
  : Math.round((parseFloat(v) || 0) * 100));
const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
// Naam ke titles (Dr/Mr/Shri) pehla naam nahi hote; greeting me poora naam.
const greetingName = (name) => window.TKNames ? window.TKNames.greetingName(name) : String(name || '').trim();
const greetingClass = (name) => window.TKNames ? window.TKNames.greetingClass(name) : 'hello-name';
const displayFirstName = (name) => window.TKNames ? window.TKNames.displayFirstName(name)
  : String(name || '').trim().split(/\s+/)[0] || '';
const nameInitials = (name) => window.TKNames ? window.TKNames.initials(name)
  : String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// Slow network par tap ka turant jawab: button disable + spinner + label,
// double-submit band. Error par purana button wapas (restore()).
function setButtonBusy(btn, label) {
  if (!btn || btn.dataset.busy) return null;
  const oldHtml = btn.innerHTML;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.classList.add('btn-busy');
  btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${esc(label)}`;
  return () => {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.classList.remove('btn-busy');
    btn.innerHTML = oldHtml;
  };
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200);
}

// Full photo viewer: mobile-fit contain, close + download hamesha visible.
// Download iOS par share sheet (Save to Files/Photos), baaki jagah file save.
function openPhotoViewer(src) {
  closePhotoViewer();
  const wrap = document.createElement('div');
  wrap.className = 'photoview'; wrap.id = 'photoview'; wrap.setAttribute('role', 'dialog');
  wrap.innerHTML = `<div class="photoview-bar"><b>Receipt photo</b>
    <div class="photoview-btns">
      <button type="button" id="photoview-download">⬇ Download</button>
      <button type="button" id="photoview-close" aria-label="Close">✕ Close</button>
    </div></div>
    <div class="photoview-stage"><img alt="Receipt photo"></div>`;
  wrap.querySelector('img').src = src;
  document.body.appendChild(wrap);
  wrap.querySelector('#photoview-close').onclick = closePhotoViewer;
  wrap.querySelector('.photoview-stage').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closePhotoViewer();
  });
  const img = wrap.querySelector('img');
  img.addEventListener('dblclick', () => img.classList.toggle('zoomed'));
  wrap.querySelector('#photoview-download').onclick = async () => {
    try {
      const blob = src.startsWith('data:')
        ? await (await fetch(src)).blob()
        : await (await fetch(src, { credentials: 'same-origin' })).blob();
      const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
      const file = new File([blob], `SabkaSplit-bill.${ext}`, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: state.list?.list?.name ? `SabkaSplit bill · ${state.list.list.name}` : 'SabkaSplit bill' });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      if (e && e.name !== 'AbortError') toast('Download failed — try again');
    }
  };
}
function closePhotoViewer() { document.getElementById('photoview')?.remove(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePhotoViewer(); });

function themePref() { try { return localStorage.getItem('tk-theme') || 'system'; } catch { return 'system'; } }
// Status bar current header ke saath: Cashbook blue, light near-white,
// dark black. iOS PWA me black-translucent + viewport-fit=cover se header
// ka rang status area tak jata hai; light par default (dark icons) rehta hai.
function syncThemeColor(pref = themePref()) {
  const dark = pref === 'dark'
    || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const cashbook = !!(state.me && state.tab === 'cashbook' && state.cashbookView !== 'day');
  // iOS status style launch par fix ho jata hai — 'default' par switch
  // karne se white patti chipak jati thi. Hamesha black-translucent
  // (white icons) + strip ka rang header jaisa: Cashbook exact blue,
  // light par brand navy, dark par black — teeno par white icons saaf.
  const color = cashbook ? '#075DB8' : dark ? '#000000' : '#0B2F57';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', color);
  const apple = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (apple) apple.setAttribute('content', 'black-translucent');
  document.documentElement.style.setProperty('--status-bar-bg', color);
  document.body?.classList.toggle('status-cashbook', cashbook);
}
const defaultHome = () => {
  try { return localStorage.getItem('tk-default-home:' + (state.me?.id || 'guest')) === 'cashbook' ? 'cashbook' : 'lists'; }
  catch { return 'lists'; }
};
const setDefaultHome = (v) => {
  try { localStorage.setItem('tk-default-home:' + (state.me?.id || 'guest'), v === 'cashbook' ? 'cashbook' : 'lists'); } catch {}
};
function applyTheme(pref) {
  if (pref === 'dark' || pref === 'light') document.documentElement.dataset.theme = pref;
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('tk-theme', pref); } catch {}
  syncThemeColor(pref);
}
applyTheme(themePref());
try {
  window.matchMedia('(prefers-color-scheme: dark)')
    .addEventListener('change', () => { if (themePref() === 'system') syncThemeColor('system'); });
} catch {}

// Short-lived GET cache + in-flight dedupe (v1.11.8): tab badalne par har
// baar wahi lists/friends/list-detail dobara network se nahi aata. Koi bhi
// successful change (POST/PATCH/DELETE) cache turant saaf kar deta hai, isliye
// apni entry/balance kabhi purana nahi dikhta. 15s baad fresh data aata hai;
// Refresh hamesha poora reload hai.
const GET_CACHE_TTL_MS = 15000;
const getCache = new Map();
const getInflight = new Map();
let getCacheGeneration = 0;
const cloneData = (data) => (window.structuredClone ? structuredClone(data) : JSON.parse(JSON.stringify(data)));
const isCacheableGet = (path) => path === '/api/lists' || path === '/api/friends' || path === '/api/activity'
  || /^\/api\/lists\/[A-Za-z0-9-]+$/.test(path)
  || /^\/api\/cashbooks(?:\?|$)/.test(path)
  || /^\/api\/cashbooks\/[A-Za-z0-9-]+(?:\?(?:today|q|date|cursor|limit)=[^&]*(?:&(?:today|q|date|cursor|limit)=[^&]*)*)?$/.test(path)
  || /^\/api\/cashbooks\/[A-Za-z0-9-]+\/report\?/.test(path);
function isGetCacheFresh(path) {
  const hit = getCache.get(path);
  return !!hit && Date.now() - hit.at < GET_CACHE_TTL_MS;
}
function seedGetCache(path, data) {
  if (isCacheableGet(path)) getCache.set(path, { at: Date.now(), data: cloneData(data) });
}
function invalidateGetCache() {
  getCacheGeneration++;
  getCache.clear();
}
async function api(path, opts = {}) {
  const method = opts.method || 'GET';
  const cacheable = method === 'GET' && isCacheableGet(path);
  if (cacheable) {
    if (!opts.fresh) {
      const hit = getCache.get(path);
      if (hit && Date.now() - hit.at < GET_CACHE_TTL_MS) return cloneData(hit.data);
    }
    if (getInflight.has(path)) return getInflight.get(path).then(cloneData);
  }
  const generation = getCacheGeneration;
  const request = (async () => {
    // Default 20s timeout; photo save ko 60s + ek retry milta hai
    // (client_uuid/PATCH idempotent hai, duplicate nahi banega).
    const timeoutMs = opts.timeoutMs || 20000;
    const attempts = 1 + (opts.retries || 0);
    let lastErr = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
        priority: method === 'POST' && path.startsWith('/api/') ? 'high' : undefined,
      });
    } catch (err) {
      clearTimeout(timer);
      const e = new Error(err.name === 'AbortError'
        ? 'Network is very slow — please try again' : 'No internet connection — please try again');
      e.status = 0; lastErr = e;
      if (attempt + 1 < attempts) { await new Promise((r) => setTimeout(r, 800)); continue; }
      throw e;
    }
    clearTimeout(timer);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Something went wrong'); e.status = res.status; e.data = data; throw e; }
    if (method !== 'GET') invalidateGetCache();
    else if (cacheable && generation === getCacheGeneration) {
      getCache.set(path, { at: Date.now(), data: cloneData(data) });
    }
    return data;
    }
    throw lastErr || new Error('Something went wrong');
  })();
  if (cacheable) {
    getInflight.set(path, request);
    request.then(() => getInflight.delete(path), () => getInflight.delete(path));
    return request.then(cloneData);
  }
  return request;
}

// Lazy-load heavy libs only when needed (QR ~57KB, receipt parser) so
// first paint is just HTML+CSS+app.js.
const _libs = {};
function loadLib(src, ready) {
  if (ready()) return Promise.resolve();
  if (!_libs[src]) _libs[src] = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src; el.onload = resolve;
    el.onerror = () => { delete _libs[src]; reject(new Error('load')); };
    document.head.appendChild(el);
  });
  return _libs[src];
}
const loadQr = () => loadLib('/qrcode.js?v=' + VERSION, () => typeof window.qrcode === 'function');
const loadReceipt = () => loadLib('/receipt.js?v=' + VERSION, () => !!window.TKReceipt);
const loadAutoCrop = () => loadLib('/autocrop.js?v=' + VERSION, () => !!window.TKAutoCrop);
const loadPdf = async () => {
  await loadLib('/pdf.js?v=' + VERSION, () => !!window.TKPDF);
  if (!window.TKPDF_FONT) {
    try {
      const res = await fetch('/fonts/noto-pdf.ttf?v=' + VERSION);
      if (res.ok) window.TKPDF_FONT = new Uint8Array(await res.arrayBuffer());
    } catch { /* Helvetica fallback in pdf.js */ }
  }
};

// List icon/colour (chosen in New list sheet; old lists get defaults).
const LIST_ICONS = ['🧾', '✈️', '🏖️', '🏔️', '🏠', '🍽️', '🚗', '🎉', '💼', '❤️'];
const LIST_COLORS = ['#2563eb', '#ea580c', '#7c3aed', '#db2777', '#17365d', '#16a34a', '#b45309', '#475569'];
const listIcon = (l) => LIST_ICONS.includes(l?.icon) ? l.icon : '🧾';
const listColor = (l) => (l?.color && l.color !== '#0f766e' && LIST_COLORS.includes(l.color)) ? l.color : '#2563eb'; // old teal default -> trust blue
const listBadge = (l, cls = '') =>
  `<span class="listbadge ${cls}" style="background:${listColor(l)}1f;border-color:${listColor(l)}55">${listIcon(l)}</span>`;

// Instant repeat-open: last known state renders immediately from a local
// snapshot, then fresh data replaces it in the background. Cleared on logout.
let snapshotTimer = null;
function writeSnapshotNow() {
  snapshotTimer = null;
  try {
    if (!state.me) return;
    if (state.list) state.listCache[state.list.list.id] = state.list;
    localStorage.setItem('tk-snap', JSON.stringify({
      me: state.me, lists: state.lists, list: state.list, listCache: state.listCache,
      friends: state.friends, activity: state.activity || null, cashbooks: state.cashbooks, cashbook: state.cashbook, googleLogin: state.googleLogin, emailReset: state.emailReset, turnstileSiteKey: state.turnstileSiteKey, androidDriveUrl: state.androidDriveUrl,
    }));
  } catch {}
}
// Snapshot likhna (bada JSON stringify) har render/open par main thread rokta
// tha; ab 250ms debounce, page chhupne/band hone par turant flush.
function saveSnapshot() {
  if (snapshotTimer) return;
  snapshotTimer = setTimeout(writeSnapshotNow, 250);
}
function flushSnapshot() {
  if (!snapshotTimer) return;
  clearTimeout(snapshotTimer);
  writeSnapshotNow();
}
function loadSnapshot() {
  try { return JSON.parse(localStorage.getItem('tk-snap') || 'null'); } catch { return null; }
}
function clearSnapshot() { if (snapshotTimer) clearTimeout(snapshotTimer); snapshotTimer = null; try { localStorage.removeItem('tk-snap'); localStorage.removeItem('tk-chat-cache'); } catch {} }

// ---------- ROUTE PERSISTENCE (v1.11.4) ----------
// Refresh/reload/auto-update par user jahan tha wahin rahe. Pehle snapshot
// me padi state.list dekh kar boot seedha wahi purani list khol deta tha —
// user home/friends/account par ho tab bhi. Ab current screen (tab, list,
// subview, scroll) har navigation par alag se save hoti hai aur reload par
// sirf wahi restore hoti hai. Entry sheet restore nahi hoti (band rehti
// hai), offline queue ko haath nahi lagta.
const ROUTE_KEY = 'tk-route';
let lastRouteKey = null;
let routeRestoring = true; // boot ke beech route overwrite nahi hogi
let pendingScrollRestore = null;
let userScrolledSinceBoot = false;
// App shell: sirf beech wala .wrap scroll hota hai; header sticky aur
// footer fixed shell ke bahar rehte hain, isliye iOS rubber-band me bhi
// header/footer page ke saath nahi khisakte.
function appScrollEl() { return document.querySelector('#app > .wrap:not(.auth-wrap)'); }
function appScrollY() { return appScrollEl()?.scrollTop || 0; }
function scrollAppTo(y) { const el = appScrollEl(); if (el) el.scrollTop = y; else window.scrollTo(0, y); }
function loadRoute() {
  try {
    const raw = JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null');
    return window.TKRoute ? window.TKRoute.normalizeRoute(raw)
      : { tab: 'lists', listId: null, listTab: 'entries', scrollY: 0 };
  } catch { return { tab: 'lists', listId: null, listTab: 'entries', scrollY: 0 }; }
}
function saveRoute(scrollY) {
  if (!state.me || !window.TKRoute) return;
  try {
    const route = window.TKRoute.routeFromState(state,
      scrollY !== undefined ? scrollY : appScrollY());
    localStorage.setItem(ROUTE_KEY, JSON.stringify(route));
    lastRouteKey = window.TKRoute.routeKey(route);
  } catch {}
}
function clearRoute() { try { localStorage.removeItem(ROUTE_KEY); } catch {} lastRouteKey = null; }
// render() har navigation ka common rasta hai — wahi route save karta hai.
// Screen badli to scroll upar se, wahi screen dobara render ho to scroll
// jaisa tha waisa (entry save ke baad list wahin rehti hai).
function persistRouteOnRender() {
  if (!state.me || !window.TKRoute || routeRestoring) return;
  const key = window.TKRoute.routeKey(window.TKRoute.routeFromState(state, 0));
  if (lastRouteKey !== null && key !== lastRouteKey) {
    pendingScrollRestore = null;
    saveRoute(0);
    scrollAppTo(0);
  } else if (pendingScrollRestore !== null && !userScrolledSinceBoot) {
    saveRoute(pendingScrollRestore);
  } else {
    saveRoute();
  }
}
function restoreScrollIfPending() {
  if (pendingScrollRestore === null || userScrolledSinceBoot) return;
  const y = pendingScrollRestore;
  requestAnimationFrame(() => { if (!userScrolledSinceBoot) scrollAppTo(y); });
}


// ---------- OFFLINE ENTRIES + AUTO-SYNC (v1.9) ----------
// Net na ho to entry phone me hi save hoti hai (IndexedDB queue), list me
// "Waiting to sync" badge ke saath dikhti hai, balance me judti hai. Net
// aate hi apne aap server par jati hai. Har entry ka client_uuid hai —
// dobara bhejne par server duplicate nahi banata. Kuch bhi chup-chaap
// delete nahi hota: sync fail ho to entry queue me rehti hai, error dikhta hai.
const isOnline = () => navigator.onLine !== false;

// ---------- APP UPDATE / FULL REFRESH (v1.10.7) ----------
// Purana PWA shell chipak jaye to user ke paas saaf Refresh button hai, aur
// naya version milte hi safe moment par app khud refresh ho jati hai.
// Offline queue (IndexedDB), login cookie aur snapshot kabhi clear nahi hote.
let swRegistration = null;
let lastUpdateCheckAt = 0;
const isNewerVersion = (candidate) => window.TKUpdate
  ? (window.SSUpdate || window.TKUpdate).isNewerVersion(candidate, VERSION)
  : String(candidate || '') > VERSION;
const sheetIsOpen = () => !!document.querySelector('#sheet, #confirmwrap, #scan-source');
const canAutoRefreshNow = () => window.TKUpdate
  ? window.TKUpdate.canAutoRefresh({ pendingCount: state.pending.length + (state.chatPending?.length || 0), sheetOpen: sheetIsOpen(), online: isOnline() })
  : (isOnline() && !state.pending.length && !sheetIsOpen());

function setRefreshingUi() {
  document.querySelectorAll('.refresh-app-btn, #update-refresh-btn').forEach((btn) => {
    btn.disabled = true;
    btn.classList.add('is-refreshing');
    btn.setAttribute('aria-busy', 'true');
    btn.setAttribute('aria-label', 'Refreshing app');
    btn.title = 'Refreshing…';
  });
}

// Ek hi sundar circular Refresh button har jagah (home, list ke andar,
// Activity, Account, update banner) — behaviour fullAppRefresh wala hi:
// SW update + shell cache clear + reload, route preserve, offline toast.
// SVG glyph font par depend nahi karta, isliye har phone par ek jaisa dikhta hai.
const refreshIconSvg = '<svg class="refresh-icon-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 0 0-15.5-6.2L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.2L21 16"/><path d="M21 21v-5h-5"/></svg>';
function refreshButtonHtml(extraClass = '', id = '') {
  const refreshing = state.refreshing;
  return `<button type="button"${id ? ` id="${id}"` : ''} class="refresh-app-btn refresh-icon${extraClass ? ' ' + extraClass : ''}${refreshing ? ' is-refreshing' : ''}" aria-label="${refreshing ? 'Refreshing app' : 'Refresh app'}" title="${refreshing ? 'Refreshing…' : 'Refresh'}" ${refreshing ? 'disabled aria-busy="true"' : ''}>${refreshIconSvg}</button>`;
}

function waitForWorkerActivation(worker) {
  if (!worker || worker.state === 'activated') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    const timer = setTimeout(done, 3000);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        clearTimeout(timer); done();
      }
    });
  });
}

async function fullAppRefresh() {
  if (state.refreshing) return;
  if (!isOnline()) {
    toast('No internet — refresh needs connection');
    return;
  }
  state.refreshing = true;
  saveRoute(); // reload ke baad yahi screen wapas aayegi, purani list nahi
  setRefreshingUi();
  toast('Refreshing app…');
  try {
    if ('serviceWorker' in navigator) {
      swRegistration = swRegistration || await navigator.serviceWorker.getRegistration().catch(() => null);
      if (swRegistration) {
        await swRegistration.update().catch(() => {});
        const nextWorker = swRegistration.waiting || swRegistration.installing;
        if (nextWorker) {
          nextWorker.postMessage({ type: 'SKIP_WAITING' });
          await waitForWorkerActivation(nextWorker);
        }
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      // Sirf app-shell caches; IndexedDB offline queue isse alag hai.
      await Promise.all(keys.filter((k) => /^(?:ss|tk)-v\d/.test(k)).map((k) => caches.delete(k)));
    }
  } catch {
    // Cache saaf na bhi ho to reload phir bhi network-first HTML layega.
  }
  location.reload();
}

function noteServerVersion(serverVersion, { auto = true } = {}) {
  if (!isNewerVersion(serverVersion)) return false;
  state.updateVersion = serverVersion;
  const attemptKey = 'ss-update-attempt:' + serverVersion;
  let attemptedRecently = false;
  try {
    attemptedRecently = Date.now() - Number(sessionStorage.getItem(attemptKey) || 0) < 2 * 60 * 1000;
  } catch {}
  if (auto && !attemptedRecently && canAutoRefreshNow()) {
    try { sessionStorage.setItem(attemptKey, String(Date.now())); } catch {}
    toast('New version available — refreshing…');
    setTimeout(() => fullAppRefresh(), 350);
    return true;
  }
  if (state.me) render();
  return true;
}

async function checkForAppUpdate({ force = false } = {}) {
  if (!isOnline() || state.refreshing) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastUpdateCheckAt < 60 * 1000) return;
  lastUpdateCheckAt = nowMs;
  try {
    if (swRegistration) swRegistration.update().catch(() => {});
    const res = await fetch('/api/config?check=' + nowMs, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    noteServerVersion(data.version);
  } catch {}
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    swRegistration.update().catch(() => {});
  } catch {}
}
const newClientUuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    }));

function queueDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no-idb'));
    const req = indexedDB.open('tk-offline', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('queue', { keyPath: 'client_uuid' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function queueStore(mode, fn) {
  const db = await queueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('queue', mode);
    const req = fn(tx.objectStore('queue'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const lsQueue = () => { try { return JSON.parse(localStorage.getItem('tk-queue') || '[]'); } catch { return []; } };
const lsQueueSave = (items) => { try { localStorage.setItem('tk-queue', JSON.stringify(items)); } catch {} };

async function loadPendingQueue() {
  let items = [];
  try { items = await queueStore('readonly', (st) => st.getAll()) || []; }
  catch { items = lsQueue(); }
  const sorted = (items || []).sort((a, b) => a.created_at - b.created_at);
  state.pending = sorted.filter((x) => x.kind !== 'chat');
  state.chatPending = sorted.filter((x) => x.kind === 'chat');
  return state.pending;
}
async function queuePut(item) {
  const bucket = item.kind === 'chat' ? state.chatPending : state.pending;
  const i = bucket.findIndex((x) => x.client_uuid === item.client_uuid);
  if (i >= 0) bucket[i] = item; else bucket.push(item);
  bucket.sort((a, b) => a.created_at - b.created_at);
  try { await queueStore('readwrite', (st) => st.put(item)); }
  catch { lsQueueSave([...state.pending, ...state.chatPending]); }
}
async function queueDelete(clientUuid) {
  state.pending = state.pending.filter((x) => x.client_uuid !== clientUuid);
  state.chatPending = state.chatPending.filter((x) => x.client_uuid !== clientUuid);
  try { await queueStore('readwrite', (st) => st.delete(clientUuid)); }
  catch { lsQueueSave([...state.pending, ...state.chatPending]); }
}
const pendingForList = (listId) => state.pending.filter((x) => x.list_id === listId && x.kind !== 'cashbook');

// Ek entry ka mere balance par asar (server money.js wala hi niyam).
function entryEffectFor(entry, memberId) {
  const share = entry.splits.find((x) => x.member_id === memberId)?.amount_paise || 0;
  if (entry.type === 'income') return (entry.payer_id === memberId ? -entry.amount_paise : 0) + share;
  return (entry.payer_id === memberId ? entry.amount_paise : 0) - share;
}
function computeLocalBalances(memberIds, entries, settlements) {
  const net = new Map(memberIds.map((id) => [id, 0]));
  for (const e of entries) for (const id of memberIds) net.set(id, net.get(id) + entryEffectFor(e, id));
  for (const s of settlements || []) {
    if (s.status !== 'confirmed') continue;
    net.set(s.from_id, (net.get(s.from_id) || 0) + s.amount_paise);
    net.set(s.to_id, (net.get(s.to_id) || 0) - s.amount_paise);
  }
  return memberIds.map((id) => ({ member_id: id, net_paise: net.get(id) || 0 }));
}
function minimizeLocal(balances) {
  const debtors = balances.filter((b) => b.net_paise < 0)
    .map((b) => ({ id: b.member_id, amt: -b.net_paise })).sort((a, b) => b.amt - a.amt);
  const creditors = balances.filter((b) => b.net_paise > 0)
    .map((b) => ({ id: b.member_id, amt: b.net_paise })).sort((a, b) => b.amt - a.amt);
  const payments = []; let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0) payments.push({ from_id: debtors[i].id, to_id: creditors[j].id, amount_paise: pay });
    debtors[i].amt -= pay; creditors[j].amt -= pay;
    if (!debtors[i].amt) i++;
    if (!creditors[j].amt) j++;
  }
  return payments;
}
// Server data + pending offline entries mila kar dikhaya jata hai.
function mergedListDetail(d) {
  if (!d) return d;
  const serverUuids = new Set(d.entries.map((e) => e.client_uuid).filter(Boolean));
  const pending = pendingForList(d.list.id).filter((x) => !serverUuids.has(x.client_uuid));
  if (!pending.length) return d;
  const entries = [...pending.map((x) => ({ ...x.entry, has_photo: Boolean(x.entry.has_photo || x.entry.photo_data_url || x.payload?.photo) })), ...d.entries];
  const balances = computeLocalBalances(d.members.map((m) => m.id), entries, d.settlements);
  return {
    ...d, entries, balances, payments: minimizeLocal(balances),
    summary: {
      total_spent_paise: entries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount_paise, 0),
      spent_by_me_paise: entries.filter((e) => e.type === 'expense' && e.payer_id === state.me.id)
        .reduce((s, e) => s + e.amount_paise, 0),
      my_net_paise: balances.find((b) => b.member_id === state.me.id)?.net_paise || 0,
      entry_count: entries.length,
    },
  };
}
function mergedLists() {
  return state.lists.map((l) => {
    const pending = pendingForList(l.id);
    if (!pending.length) return l;
    const out = { ...l, pending_count: pending.length };
    for (const x of pending) {
      out.my_net_paise += entryEffectFor(x.entry, state.me.id);
      if (x.entry.type === 'expense') {
        out.total_spent_paise += x.entry.amount_paise;
        if (x.entry.payer_id === state.me.id) out.spent_by_me_paise = (out.spent_by_me_paise || 0) + x.entry.amount_paise;
      }
      out.entry_count = (out.entry_count || 0) + 1;
    }
    return out;
  });
}

async function syncPending(manual = false) {
  if (state.syncing) { state.syncAgain = true; return; }
  if (!state.me || (!state.pending.length && !state.chatPending.length)) return;
  if (!isOnline()) { if (manual) toast('Still offline — entries and messages are safe on this phone'); return; }
  state.syncing = true;
  let synced = 0, splitSynced = 0, cashSynced = 0, chatSynced = 0, stopped = false;
  try {
    for (const item of [...state.chatPending]) {
      if (item.user_id && item.user_id !== state.me.id) continue;
      try {
        const data = await api(item.dm_friend_id
          ? `/api/friends/${item.dm_friend_id}/messages`
          : `/api/lists/${item.list_id}/messages`, {
          method: 'POST', body: { body: item.body, client_uuid: item.client_uuid, reply_to_id: item.reply_to_id || null },
        });
        mergeChatMessages(item.list_id, [data.message]);
        // Memory se turant hatao; IndexedDB delete peeche chalega.
        queueDelete(item.client_uuid).catch(() => {});
        if (item.dm_friend_id) {
          applyDmSummary({ ...dmSummaryForFriend(item.dm_friend_id),
            last_message: data.message });
        } else {
          applyChatSummary(item.list_id, { ...chatSummaryForList(item.list_id),
            last_message: data.message });
        }
        chatSynced++;
      } catch (e) {
        item.retries = (item.retries || 0) + 1;
        item.last_error = e.status === 401
          ? 'Login expired — log in again, then sync. Your message is safe.'
          : (e.message || 'Sync failed');
        item.status = e.status ? 'error' : 'waiting';
        await queuePut(item);
        if (!e.status || e.status === 401) { stopped = true; break; }
      }
    }
    for (const item of stopped ? [] : [...state.pending]) {
      const isCash = item.kind?.startsWith('cashbook');
      if (isCash) {
        item.status = 'syncing';
        if (state.tab === 'cashbook') render();
      }
      try {
        const data = await api(isCash
          ? `/api/cashbooks/${item.list_id}/entries${item.entry_id ? '/' + item.entry_id : ''}`
          : `/api/lists/${item.list_id}/entries`, {
          method: item.kind === 'cashbook-edit' ? 'PATCH'
            : item.kind === 'cashbook-delete' ? 'DELETE' : 'POST',
          body: item.kind === 'cashbook-delete' ? {}
            : { ...item.payload, client_uuid: item.client_uuid },
          timeoutMs: item.payload?.photo ? 60000 : 20000, retries: item.payload?.photo ? 1 : 0,
        });
        if (isCash && typeof applyCashSyncedEntry === 'function')
          applyCashSyncedEntry(item, data.entry || null);
        await queueDelete(item.client_uuid);
        synced++; if (isCash) cashSynced++; else splitSynced++;
        if (isCash && state.tab === 'cashbook') render();
      } catch (e) {
        item.retries = (item.retries || 0) + 1;
        item.last_error = e.status === 401
          ? 'Login expired — log in again, then sync. Your entries are safe.'
          : (e.message || 'Sync failed');
        // Cash entry server ne permanent reject ki (member removed/validation):
        // optimistic row rollback, galat totals nahi rukte.
        if (isCash && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)) {
          await queueDelete(item.client_uuid);
          toast(item.kind === 'cashbook-delete'
            ? `Entry could not delete: ${item.last_error}`
            : `Entry could not save: ${item.last_error}`);
          if (state.tab === 'cashbook') render();
          continue;
        }
        item.status = e.status ? 'error' : 'waiting';
        await queuePut(item);
        if (isCash && state.tab === 'cashbook') render();
        if (!e.status || e.status === 401) { stopped = true; break; }
      }
    }
  } finally { state.syncing = false; }
  if (state.syncAgain) { state.syncAgain = false; if (state.pending.length || state.chatPending.length) setTimeout(() => syncPending(), 0); }
  if (splitSynced) {
    const openId = state.list?.list.id;
    await loadLists().catch(() => {});
    if (openId && state.lists.some((l) => l.id === openId)) {
      const tab = state.listTab;
      await openList(openId).catch(() => {});
      state.listTab = tab;
    }
    toast(`Synced ✓ ${splitSynced} ${splitSynced === 1 ? 'entry' : 'entries'} saved online`);
  } else if (cashSynced && manual) {
    toast(`Synced ✓ ${cashSynced} ${cashSynced === 1 ? 'entry' : 'entries'} saved online`);
  } else if (chatSynced) {
    // Background sync: no toast, no notification poll, no full render.
    // Sirf chat bubbles/badges update, composer focus waise hi rahega.
    if ((state.tab === 'list' && state.listTab === 'chat') || state.tab === 'dm') {
      drawChatMessages({ scrollBottom: true });
    }
    updateChatBadgesDom();
    if (manual) toast(`Synced ✓ ${chatSynced} ${chatSynced === 1 ? 'message' : 'messages'} sent`);
  } else if (manual && (state.pending.length || state.chatPending.length)) {
    toast(state.pending[0]?.last_error || state.chatPending[0]?.last_error || 'Could not sync yet — saved on this phone');
  }
  if (state.me && splitSynced) render();
  return { synced, chatSynced, stopped };
}

function openPendingSheet() {
  const items = state.pending;
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Waiting to sync (${items.length})</div><span></span></div>
    <p class="sub">These entries are saved on this phone and will sync automatically
    when internet returns. Nothing is lost if you close the app.</p>
    ${items.map((x) => `
      <div class="card" style="margin:8px 0">
        <b>${esc(x.entry.description || x.entry.note || 'Cash entry')}</b> · ${rs(x.entry.amount_paise)}
        <div class="muted">${esc(x.list_name || 'List')} · ${fmtDate(x.entry.entry_date)} · ${esc(x.entry.type)}</div>
        ${x.last_error ? `<div class="err" style="margin-top:6px">${esc(x.last_error)}</div>` : ''}
        <div class="btnrow" style="margin-top:8px">
          <button class="btn secondary" data-pending-copy="${x.client_uuid}">Copy details</button>
          <button class="btn danger" data-pending-discard="${x.client_uuid}">Discard</button>
        </div>
      </div>`).join('') || '<p class="muted">All synced ✓</p>'}
    <button class="btn" id="pending-sync" style="width:100%">Sync now</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('pending-sync').onclick = async () => { await syncPending(true); openPendingSheet(); };
  document.querySelectorAll('[data-pending-discard]').forEach((b) => b.onclick = async () => {
    if (!await confirmDialog({ title: 'Discard this offline entry?',
      body: 'It has not reached the server yet. Discarding removes it from this phone.',
      confirmLabel: 'Discard', danger: true })) return;
    await queueDelete(b.dataset.pendingDiscard);
    toast('Offline entry discarded');
    if (state.pending.length) openPendingSheet(); else { closeSheet(); render(); }
  });
  document.querySelectorAll('[data-pending-copy]').forEach((b) => b.onclick = async () => {
    const x = state.pending.find((i) => i.client_uuid === b.dataset.pendingCopy);
    const text = x ? `${x.entry.description || x.entry.note || 'Cash entry'} — ${rs(x.entry.amount_paise)} (${x.list_name || 'list'}, ${x.entry.entry_date})` : '';
    try { await navigator.clipboard.writeText(text); toast('Details copied'); }
    catch { toast(text); }
  });
}
const requireOnline = (what) => {
  if (isOnline()) return true;
  toast(`${what} needs internet. Entries can still be added offline.`);
  return false;
};



// ---------- Safe Chat PIN lock ----------
// Lock on ho to Safe Chat tab, DM aur list chat — teeno par PIN. Unlock
// sirf tab tak jab tak user chat area me hai; dusre tab par jaate hi ya
// app background me jaate hi phir lock. PIN server par hashed hai.
const safeChatLockOn = () => Boolean(state.me?.safe_chat_lock);
const safeChatLocked = () => safeChatLockOn() && !state.safeChatUnlocked;
const isChatSurface = () => state.tab === 'friends' || state.tab === 'dm'
  || (state.tab === 'list' && state.listTab === 'chat');
function relockSafeChat() { state.safeChatUnlocked = false; }
function viewSafeChatLock() {
  const keys = ['1','2','3','4','5','6','7','8','9','','0','⌫'];
  return `<div class="chat-lock">
    <div class="chat-lock-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/></svg></div>
    <h2>Safe Chat is locked</h2>
    <p class="muted">Enter your 4-digit PIN</p>
    <div class="pin-dots" id="pin-dots" aria-label="PIN entry"><i></i><i></i><i></i><i></i></div>
    <p class="pin-error" id="pin-error" role="alert"></p>
    <div class="pin-pad" role="group" aria-label="PIN keypad">
      ${keys.map((k) => k
        ? `<button type="button" class="pin-key" data-pin-key="${k}" aria-label="${k === '⌫' ? 'Delete digit' : 'Digit ' + k}">${k}</button>`
        : '<span></span>').join('')}
    </div>
    <button type="button" class="pin-forgot" id="pin-forgot">Forgot PIN?</button>
  </div>`;
}
async function afterSafeChatUnlock() {
  const pending = state.chatLockPending;
  state.chatLockPending = null;
  if (pending?.type === 'list' && pending.listId) {
    await openChat(pending.listId).catch(() => toast('Could not open chat'));
  } else if (pending?.type === 'dm' && pending.friend) {
    await openDm(pending.friend).catch(() => toast('Could not open chat'));
  } else if (state.tab === 'friends') {
    render();
    if (!isGetCacheFresh('/api/friends')) loadFriends().then(render).catch(() => {});
  } else if (state.tab === 'dm' && state.dmFriend) {
    render(); scheduleChatPolling();
    await loadChatMessages('dm:' + state.dmFriend.id).catch(() => {});
  } else if (state.tab === 'list' && state.listTab === 'chat' && state.list) {
    render(); scheduleChatPolling();
    await loadChatMessages(state.list.list.id).catch(() => {});
  } else render();
}
function bindSafeChatLock() {
  const dots = document.getElementById('pin-dots');
  if (!dots) return;
  let pin = '', busy = false;
  const err = document.getElementById('pin-error');
  const draw = () => [...dots.children].forEach((d, i) => d.classList.toggle('filled', i < pin.length));
  const submit = async () => {
    busy = true; err.textContent = '';
    try {
      await api('/api/me/safe-chat-pin/verify', { method: 'POST', body: { pin } });
      state.safeChatUnlocked = true;
      await afterSafeChatUnlock();
    } catch (e) {
      pin = ''; draw(); busy = false;
      err.textContent = e.data?.attempts_left !== undefined && e.data.attempts_left > 0
        ? `${e.message} · ${e.data.attempts_left} ${e.data.attempts_left === 1 ? 'try' : 'tries'} left`
        : e.message;
      dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
    }
  };
  $app.querySelectorAll('[data-pin-key]').forEach((b) => b.onclick = () => {
    if (busy) return;
    const k = b.dataset.pinKey;
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length === 4) submit();
  });
  const forgot = document.getElementById('pin-forgot');
  if (forgot) forgot.onclick = () => {
    state.tab = 'account'; state.accountView = 'chatlock'; render(); scrollAppTo(0);
  };
}


// ---------- Full app lock (Safe Chat lock se bilkul alag PIN) ----------
// On ho to app khulte/reload/background se wapas aate hi poori screen
// PIN pad ke peeche. Invite join, login/signup, reset/verify public
// flow lock nahi hote. Offline queue/sync chalta rehta hai — ye sirf
// screen gate hai, logout nahi. Push tap: pehle PIN, phir destination;
// chat destination par Safe Chat PIN alag se phir bhi lagega.
const appLockOn = () => Boolean(state.me?.app_lock);
const appLocked = () => appLockOn() && !state.appUnlocked && !state.joinToken;
function relockApp() { state.appUnlocked = false; state.appLockForgot = false; }
function viewAppLock() {
  const keys = ['1','2','3','4','5','6','7','8','9','','0','⌫'];
  const forgot = state.appLockForgot ? `
    <form id="app-lock-reset-form" class="app-lock-reset">
      ${state.me.google
        ? '<p class="muted">This account signs in with Google. Log out, sign in with Google again, then reset the PIN here within 10 minutes.</p>'
        : `${pwField('password', 'Account password', 'current-password')}
      <label>Or recovery code</label><input name="recovery_code" autocomplete="off" autocapitalize="characters" placeholder="TK-XXXX-XXXX-XXXX">`}
      <button class="btn secondary" style="width:100%">Reset PIN and open app</button>
      <p class="muted">Resetting removes the Full app lock PIN. Safe Chat lock is not changed.</p>
    </form>
    <button type="button" class="pin-forgot" id="app-lock-logout">Log out</button>` : '';
  return `<div class="chat-lock app-lock">
    <div class="chat-lock-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/></svg></div>
    <h2>SabkaSplit is locked</h2>
    <p class="muted">Enter your 4-digit Full app lock PIN</p>
    <div class="pin-dots" id="app-pin-dots" aria-label="PIN entry"><i></i><i></i><i></i><i></i></div>
    <p class="pin-error" id="app-pin-error" role="alert"></p>
    <div class="pin-pad" role="group" aria-label="PIN keypad">
      ${keys.map((k) => k
        ? `<button type="button" class="pin-key" data-app-pin-key="${k}" aria-label="${k === '⌫' ? 'Delete digit' : 'Digit ' + k}">${k}</button>`
        : '<span></span>').join('')}
    </div>
    <button type="button" class="pin-forgot" id="app-pin-forgot">${state.appLockForgot ? 'Back to PIN' : 'Forgot PIN?'}</button>
    ${forgot}
  </div>`;
}
async function afterAppUnlock() {
  state.appLockForgot = false;
  const pending = state.appLockPending;
  state.appLockPending = null;
  render();
  if (pending) await openPushTarget(pending).catch(() => {});
}
function bindAppLock() {
  const dots = document.getElementById('app-pin-dots');
  if (!dots) return;
  let pin = '', busy = false;
  const err = document.getElementById('app-pin-error');
  const draw = () => [...dots.children].forEach((d, i) => d.classList.toggle('filled', i < pin.length));
  const submit = async () => {
    busy = true; err.textContent = '';
    try {
      await api('/api/me/app-pin/verify', { method: 'POST', body: { pin } });
      state.appUnlocked = true;
      await afterAppUnlock();
    } catch (e) {
      pin = ''; draw(); busy = false;
      err.textContent = e.data?.attempts_left !== undefined && e.data.attempts_left > 0
        ? `${e.message} · ${e.data.attempts_left} ${e.data.attempts_left === 1 ? 'try' : 'tries'} left`
        : e.message;
      dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
    }
  };
  $app.querySelectorAll('[data-app-pin-key]').forEach((b) => b.onclick = () => {
    if (busy) return;
    const k = b.dataset.appPinKey;
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length === 4) submit();
  });
  const forgotBtn = document.getElementById('app-pin-forgot');
  if (forgotBtn) forgotBtn.onclick = () => { state.appLockForgot = !state.appLockForgot; render(); };
  const resetForm = document.getElementById('app-lock-reset-form');
  if (resetForm) resetForm.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(resetForm));
    try {
      await api('/api/me/app-pin/reset', { method: 'POST',
        body: { password: d.password || '', recovery_code: d.recovery_code || '' } });
      state.me.app_lock = false; state.appUnlocked = true; saveSnapshot();
      toast('Full app lock removed — set a new PIN in Settings');
      await afterAppUnlock();
    } catch (err2) { toast(err2.message); }
  };
  const logoutBtn = document.getElementById('app-lock-logout');
  if (logoutBtn) logoutBtn.onclick = async () => {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch {}
    clearSnapshot(); clearRoute(); state.me = null; relockApp(); relockSafeChat();
    renderAuth('login');
  };
}
