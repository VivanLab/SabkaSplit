// ---------- install app (PWA) ----------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function installButtonHtml() {
  if (isStandalone()) return '<div class="install-status installed"><span aria-hidden="true">✓</span><span><b>App installed on this phone</b><small>You can open SabkaSplit from your home screen.</small></span></div>';
  if (deferredInstall) return '<button class="btn install-primary" id="install-app">Install SabkaSplit</button><p class="install-status-note">Tap Install, then confirm on the prompt from your browser.</p>';
  if (isIos()) return '<div class="install-status"><span aria-hidden="true">i</span><span><b>Use Safari on this iPhone</b><small>Follow the iPhone steps below. Apple does not show an automatic install button.</small></span></div>';
  return '<div class="install-status"><span aria-hidden="true">i</span><span><b>Install from your browser menu</b><small>Follow the Android Chrome steps below, or download the Android app.</small></span></div>';
}
async function doInstall() {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') { deferredInstall = null; toast('Installing… check your home screen'); render(); }
    return;
  }
  toast(isIos() ? 'Tap Share in Safari, then Add to Home Screen' : 'Use the browser menu: Install app / Add to Home Screen');
}

const INSTALL_ICONS = {
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 5.5v5c0 4.6 2.9 8 7 10 4.1-2 7-5.4 7-10v-5Z"/><path d="m9 12 2 2 4-4"/></svg>',
};
function installStep(number, icon, title, text) {
  return `<li class="install-step"><span class="install-step-number">${number}</span><span class="install-step-icon" aria-hidden="true">${icon}</span><span class="install-step-copy"><b>${title}</b><small>${text}</small></span></li>`;
}
function iphoneInstallCardHtml() {
  return `<section class="card install-platform-card" aria-labelledby="install-iphone-title">
    <div class="install-card-head"><span class="install-platform-badge">iPhone</span><span><b id="install-iphone-title">iPhone · Safari</b><small>Add SabkaSplit to your home screen</small></span></div>
    <div class="install-path" aria-label="Share, then Add to Home Screen, then Add"><span>${INSTALL_ICONS.share} Share</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.plus} Add to Home Screen</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.check} Add</span></div>
    <ol class="install-steps">
      ${installStep(1, INSTALL_ICONS.share, 'Tap Share', 'Use the Share button in Safari. It is the square with an arrow pointing up.')}
      ${installStep(2, INSTALL_ICONS.plus, 'Choose “Add to Home Screen”', 'Scroll down in the Share menu if you do not see it at first.')}
      ${installStep(3, INSTALL_ICONS.check, 'Tap Add', 'Keep the name SabkaSplit, then tap Add at the top right.')}
    </ol>
    <p class="install-card-note">The SabkaSplit icon will appear on your home screen and open like an app.</p>
  </section>`;
}
function androidChromeInstallCardHtml() {
  return `<section class="card install-platform-card" aria-labelledby="install-android-title">
    <div class="install-card-head"><span class="install-platform-badge android">Android</span><span><b id="install-android-title">Android · Chrome</b><small>Install directly from Chrome</small></span></div>
    <div class="install-path" aria-label="Chrome menu, then Install app or Add to Home screen, then Install"><span><b class="install-dots" aria-hidden="true">⋮</b> Chrome menu</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.download} Install app</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.check} Install</span></div>
    <ol class="install-steps">
      ${installStep(1, '<b class="install-dots" aria-hidden="true">⋮</b>', 'Tap the ⋮ menu', 'Use the three-dot menu at the top right of Chrome.')}
      ${installStep(2, INSTALL_ICONS.download, 'Choose “Install app”', 'On some phones this option is called “Add to Home screen”.')}
      ${installStep(3, INSTALL_ICONS.check, 'Tap Install', 'Confirm the prompt. The icon will be added to your home screen.')}
    </ol>
    <p class="install-card-note">No Play Store download is needed for this home-screen app.</p>
  </section>`;
}

// Android APK guide — Account aur sign-in dono par. Drive link server config
// se aata hai; khali ho to saaf "coming soon", kabhi nakli link nahi.
function androidAppHtml(full = false) {
  const url = /^https:\/\/drive\.google\.com\//.test(state.androidDriveUrl || '') ? state.androidDriveUrl : '';
  const steps = `<ol class="install-steps install-warning-steps">
      ${installStep(1, INSTALL_ICONS.download, 'Open the downloaded file', 'Open <b>SabkaSplit.apk</b> from your downloads or Google Drive.')}
      ${installStep(2, INSTALL_ICONS.shield, 'Allow installs from this source', 'If Android asks, turn on <b>Allow from this source</b> or <b>Install unknown apps</b> for Chrome or Drive, then go back.')}
      ${installStep(3, INSTALL_ICONS.shield, 'If Play Protect warns you', 'Tap <b>More details → Install anyway</b>. This warning appears because the app is not on the Play Store yet.')}
      ${installStep(4, INSTALL_ICONS.check, 'Sign in with the same email', 'Use your existing SabkaSplit email. Your lists and balances will be there.')}
    </ol>`;
  if (!full) {
    return `<section class="android-app install-auth-apk" aria-labelledby="install-auth-apk-title">
      <div class="install-card-head"><span class="install-platform-badge apk">APK</span><span><b id="install-auth-apk-title">Android app file</b><small>Optional download from Google Drive</small></span></div>
      <p class="install-apk-intro">Prefer a regular Android app icon? Download the SabkaSplit APK and install it manually.</p>
      ${url
        ? `<a class="btn secondary android-download" href="${esc(url)}" target="_blank" rel="noopener">${INSTALL_ICONS.download} Download Android app (Google Drive)</a>`
        : '<button type="button" class="btn secondary android-download" disabled>Android app download link coming soon</button>'}
      <details class="install-guide install-guide-compact install-warning-guide">
        <summary><span>If an install warning appears</span><span class="install-guide-chevron" aria-hidden="true">▾</span></summary>
        ${steps}
        <div class="install-why"><span aria-hidden="true">${INSTALL_ICONS.shield}</span><p><b>Why does this warning appear?</b><br>Android shows it for apps installed outside the Play Store. Only install the file from the SabkaSplit link above.</p></div>
      </details>
    </section>`;
  }
  return `<section class="card install-platform-card install-apk-card" aria-labelledby="install-apk-title">
    <div class="install-card-head"><span class="install-platform-badge apk">APK</span><span><b id="install-apk-title">Android app file</b><small>Optional download from Google Drive</small></span></div>
    <p class="install-apk-intro">Prefer a regular Android app icon? Download the SabkaSplit APK and install it manually.</p>
    ${url
      ? `<a class="btn install-download-btn" href="${esc(url)}" target="_blank" rel="noopener">${INSTALL_ICONS.download} Download Android app</a><p class="install-download-note">Opens Google Drive · SabkaSplit.apk</p>`
      : '<button type="button" class="btn install-download-btn" disabled>Android app download link coming soon</button>'}
    <h3 class="install-subhead">If Android shows a warning</h3>
    ${steps}
    <div class="install-why"><span aria-hidden="true">${INSTALL_ICONS.shield}</span><p><b>Why does this warning appear?</b><br>Android shows it for apps installed outside the Play Store. Only install the file from the SabkaSplit link above.</p></div>
  </section>`;
}
function installGuideHtml() {
  return `<details class="install-guide install-guide-compact">
    <summary>
      <span class="install-guide-summary-icon" aria-hidden="true">${INSTALL_ICONS.download}</span>
      <span class="install-guide-summary-copy"><b>Make SabkaSplit an app on your phone</b><small>iPhone · Android · APK</small></span>
      <span class="install-guide-chevron" aria-hidden="true">▾</span>
    </summary>
    <div class="install-auth-body">
      <div class="install-benefits install-auth-benefits" aria-label="Install benefits">
        <span>✓ Completely free</span><span>✓ No Play Store needed</span><span>✓ Updates automatically</span>
      </div>
      ${(isStandalone() || deferredInstall) ? installButtonHtml() : ''}
      <div class="install-section-head install-auth-section-head"><b>Choose your phone</b><small>Follow only the card for your phone.</small></div>
      ${iphoneInstallCardHtml()}
      ${androidChromeInstallCardHtml()}
      ${androidAppHtml()}
      <p class="install-footnote">Your account stays the same everywhere. Sign in with the same email on the home-screen app, Android app and website.</p>
    </div>
  </details>`;
}
function installPageHtml() {
  return `<section class="card install-hero" aria-labelledby="install-page-title">
      <img src="/icon-192.png" alt="" class="install-hero-icon">
      <div class="install-hero-copy">
        <span class="install-eyebrow">Free · No ads</span>
        <h2 id="install-page-title">Install SabkaSplit</h2>
        <p>Put SabkaSplit on your home screen for faster access to your splits, cashbook and balances.</p>
      </div>
      <div class="install-benefits" aria-label="Install benefits">
        <span>✓ Completely free</span><span>✓ No Play Store needed</span><span>✓ Updates automatically</span>
      </div>
      ${installButtonHtml()}
    </section>
    <div class="install-section-head"><b>Choose your phone</b><small>Follow only the card for your phone.</small></div>
    ${iphoneInstallCardHtml()}
    ${androidChromeInstallCardHtml()}
    ${androidAppHtml(true)}
    <p class="install-footnote">Your account stays the same everywhere. Sign in with the same email on the home-screen app, Android app and website.</p>`;
}


// SabkaSplit frontend — vanilla JS, no framework. Money in paise internally.
// Zoom lock (user-ordered, native-app feel): block iOS pinch/gesture zoom.
['gesturestart','gesturechange','gestureend'].forEach(e=>document.addEventListener(e,ev=>ev.preventDefault(),{passive:false}));
'use strict';
const $app = document.getElementById('app');
const state = { me: null, lists: [], list: null, listCache: {}, tab: 'lists', listTab: 'entries', joinToken: null, googleLogin: false, emailReset: false, androidDriveUrl: '', webPush: false, vapidPublicKey: '', pushSubscribed: false, pushBusy: false, resetToken: null, menuOpen: false, friends: null, friendSearch: null, cashbooks: null, cashbook: null, openCashbookId: null, cashbookView: 'home', cashSearch: '', cashReport: null, cashFrom: '', cashTo: '', pending: [], chatPending: [], chat: { listId: null, messages: [], loading: false, error: '', hasMore: false, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false }, chatBannerCursor: 0, dmFriend: null, syncing: false, profileEdit: false, accountView: '', safeChatUnlocked: false, chatLockPending: null, admin: null, adminLoading: false, adminError: '', categoryFilter: '', online: navigator.onLine !== false, updateVersion: null, refreshing: false };
const VERSION = 'ss-v1.12.45';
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
// Phone status bar app theme ke saath badle: light cream, dark charcoal.
// Status bar: light near-white / dark black; orange icon identity unchanged.
function syncThemeColor(pref) {
  const dark = pref === 'dark'
    || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#000000' : '#F6F9FD');
  const apple = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (apple) apple.setAttribute('content', dark ? 'black-translucent' : 'default');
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
  || /^\/api\/lists\/[A-Za-z0-9-]+$/.test(path);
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
  if (cacheable && !opts.fresh) {
    const hit = getCache.get(path);
    if (hit && Date.now() - hit.at < GET_CACHE_TTL_MS) return cloneData(hit.data);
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
  if (cacheable && !opts.fresh) {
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
const loadPdf = () => loadLib('/pdf.js?v=' + VERSION, () => !!window.TKPDF);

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
      friends: state.friends, activity: state.activity || null, cashbooks: state.cashbooks, cashbook: state.cashbook, googleLogin: state.googleLogin, emailReset: state.emailReset, androidDriveUrl: state.androidDriveUrl,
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
  let synced = 0, chatSynced = 0, stopped = false;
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
      try {
        await api(item.kind === 'cashbook' ? `/api/cashbooks/${item.list_id}/entries` : `/api/lists/${item.list_id}/entries`, {
          method: 'POST', body: { ...item.payload, client_uuid: item.client_uuid },
          timeoutMs: item.payload?.photo ? 60000 : 20000, retries: item.payload?.photo ? 1 : 0,
        });
        await queueDelete(item.client_uuid);
        synced++;
      } catch (e) {
        item.retries = (item.retries || 0) + 1;
        item.last_error = e.status === 401
          ? 'Login expired — log in again, then sync. Your entries are safe.'
          : (e.message || 'Sync failed');
        item.status = e.status ? 'error' : 'waiting';
        await queuePut(item);
        if (!e.status || e.status === 401) { stopped = true; break; } // net gaya / login gaya
        // List delete/member removed jaisi permanent galti: entry queue me
        // rehti hai, error dikhta hai, baaki sync hote rehte hain.
      }
    }
  } finally { state.syncing = false; }
  if (state.syncAgain) { state.syncAgain = false; if (state.pending.length || state.chatPending.length) setTimeout(() => syncPending(), 0); }
  if (synced) {
    if (state.tab === 'cashbook') { await loadCashbooks(true).catch(() => {}); if (state.cashbook) await openCashbook(state.cashbook.cashbook.id, { fresh: true }).catch(() => {}); }
    const openId = state.list?.list.id;
    await loadLists().catch(() => {});
    if (openId && state.lists.some((l) => l.id === openId)) {
      const tab = state.listTab;
      await openList(openId).catch(() => {});
      state.listTab = tab;
    }
    toast(`Synced ✓ ${synced} ${synced === 1 ? 'entry' : 'entries'} saved online`);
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
  if (state.me && synced) render();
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
        <b>${esc(x.entry.description)}</b> · ${rs(x.entry.amount_paise)}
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
    const text = x ? `${x.entry.description} — ${rs(x.entry.amount_paise)} (${x.list_name || 'list'}, ${x.entry.entry_date})` : '';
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


'use strict';
// ---------- PER-LIST CHAT + IN-APP NOTIFICATIONS (ss-v1.12.45 local) ----------
// Polling adaptive: chat khuli + visible = 5s; warna badge 30s (unread ho)
// ya 60s (na ho), sirf app visible + online. Background me poll band.
let chatPollTimer = null;
let chatBadgeTimer = null;
let chatPollCount = 0;
const chatSeenBannerIds = new Set();
// Instant chat open: last messages per list cached on-device (user-scoped),
// rendered immediately; fresh messages merge in the background.
const chatCacheByList = {};
function loadChatCache(listId) {
  if (chatCacheByList[listId]) return chatCacheByList[listId];
  try {
    const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
    const entry = raw[listId];
    if (entry && entry.user_id === state.me?.id && Array.isArray(entry.messages)) {
      chatCacheByList[listId] = entry.messages.slice(-50);
      return chatCacheByList[listId];
    }
  } catch {}
  return [];
}
function saveChatCache(listId) {
  if (state.chat.listId !== listId || !state.me) return;
  const messages = state.chat.messages.filter((m) => !m.pending).slice(-50);
  chatCacheByList[listId] = messages;
  try {
    const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
    raw[listId] = { user_id: state.me.id, messages };
    localStorage.setItem('tk-chat-cache', JSON.stringify(raw));
  } catch {}
}
function clearChatCache() {
  for (const k of Object.keys(chatCacheByList)) delete chatCacheByList[k];
  try { localStorage.removeItem('tk-chat-cache'); } catch {}
}
const chatUnreadTotal = () => (state.lists || [])
  .reduce((sum, l) => sum + (l.chat_muted || l.chat_hidden ? 0 : Number(l.chat_unread_count || 0)), 0);
const dmUnreadTotal = () => (state.friends?.friends || [])
  .reduce((sum, u) => sum + (u.dm_muted || u.dm_hidden ? 0 : Number(u.dm_unread_count || 0)), 0);
const isDmChat = () => String(state.chat.listId || '').startsWith('dm:');
const dmFriendIdFromChat = () => isDmChat() ? state.chat.listId.slice(3) : null;
function dmSummaryForFriend(friendId) {
  const u = (state.friends?.friends || []).find((x) => x.id === friendId);
  return { friend_id: friendId, unread_count: Number(u?.dm_unread_count || 0),
    last_read_created_at: Number(u?.dm_last_read_created_at || 0),
    muted: Boolean(u?.dm_muted), hidden: Boolean(u?.dm_hidden), last_message: u?.dm_last_message || null };
}
function applyDmSummary(summary) {
  if (!summary?.friend_id) return;
  const u = (state.friends?.friends || []).find((x) => x.id === summary.friend_id);
  if (u) {
    u.dm_unread_count = Number(summary.unread_count || 0);
    u.dm_last_read_created_at = Number(summary.last_read_created_at || 0);
    u.dm_last_message = summary.last_message || null;
    if (summary.muted !== undefined) u.dm_muted = Boolean(summary.muted);
    if (summary.hidden !== undefined) u.dm_hidden = Boolean(summary.hidden);
  }
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.muted !== undefined) state.chat.muted = Boolean(summary.muted);
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.hidden !== undefined) state.chat.hidden = Boolean(summary.hidden);
  if (state.chat.listId === 'dm:' + summary.friend_id && summary.pinned_message !== undefined) state.chat.pinned = summary.pinned_message;
  if (state.chat.listId === 'dm:' + summary.friend_id
    && summary.seen_up_to_created_at !== undefined) {
    state.chat.seenUpTo = Math.max(state.chat.seenUpTo || 0,
      Number(summary.seen_up_to_created_at || 0));
  }
}
const chatBadgeHtml = (count, cls = '') => count
  ? `<span class="chat-badge ${cls}" aria-label="${count} unread messages">${count > 99 ? '99+' : count}</span>` : '';
function chatSummaryForList(listId) {
  const l = (state.lists || []).find((x) => x.id === listId);
  if (l) return {
    unread_count: Number(l.chat_unread_count || 0),
    last_read_created_at: Number(l.chat_last_read_created_at || 0),
    muted: Boolean(l.chat_muted), hidden: Boolean(l.chat_hidden), last_message: l.chat_last_message || null,
  };
  if (state.list?.list?.id === listId) return state.list.chat || { unread_count: 0, last_message: null };
  return { unread_count: 0, last_read_created_at: 0, last_message: null };
}
function applyChatSummary(listId, summary) {
  if (!summary) return;
  const l = (state.lists || []).find((x) => x.id === listId);
  if (l) {
    l.chat_unread_count = Number(summary.unread_count || 0);
    l.chat_last_read_created_at = Number(summary.last_read_created_at || 0);
    l.chat_last_message = summary.last_message || null;
    if (summary.muted !== undefined) l.chat_muted = Boolean(summary.muted);
    if (summary.hidden !== undefined) l.chat_hidden = Boolean(summary.hidden);
  }
  if (state.list?.list?.id === listId) state.list.chat = summary;
  if (state.listCache?.[listId]) state.listCache[listId].chat = summary;
  if (state.chat.listId === listId && summary.muted !== undefined) state.chat.muted = Boolean(summary.muted);
  if (state.chat.listId === listId && summary.hidden !== undefined) state.chat.hidden = Boolean(summary.hidden);
  if (state.chat.listId === listId && summary.pinned_message !== undefined) state.chat.pinned = summary.pinned_message;
  if (state.chat.listId === listId && summary.seen_up_to_created_at !== undefined) {
    state.chat.seenUpTo = Math.max(state.chat.seenUpTo || 0,
      Number(summary.seen_up_to_created_at || 0));
  }
}
function initChatBannerCursor() {
  const latest = Math.max(0, ...(state.lists || [])
    .map((l) => Number(l.chat_last_message?.created_at || 0)),
    ...(state.friends?.friends || []).map((u) => Number(u.dm_last_message?.created_at || 0)));
  state.chatBannerCursor = Math.max(state.chatBannerCursor || 0, latest);
}
function mergeChatMessages(listId, incoming) {
  if (!incoming?.length) return false;
  if (state.chat.listId !== listId) return false;
  const byId = new Map(state.chat.messages.map((m) => [m.id, m]));
  const byClient = new Map(state.chat.messages.filter((m) => m.client_uuid)
    .map((m) => [m.client_uuid, m]));
  let changed = false;
  for (const m of incoming) {
    const old = byId.get(m.id) || (m.client_uuid ? byClient.get(m.client_uuid) : null);
    if (!old || JSON.stringify(old) !== JSON.stringify(m)) changed = true;
    if (old && old.id !== m.id) byId.delete(old.id);
    byId.set(m.id, m);
  }
  state.chat.messages = [...byId.values()]
    .sort((a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id)));
  saveChatCache(listId);
  return changed;
}
async function markChatReadClient(listId) {
  const last = state.chat.listId === listId
    ? [...state.chat.messages].reverse().find((m) => !m.pending) : null;
  const dmFriendId = String(listId).startsWith('dm:') ? listId.slice(3) : null;
  if (dmFriendId) {
    applyDmSummary({ ...dmSummaryForFriend(dmFriendId), unread_count: 0,
      last_read_created_at: last?.created_at || Date.now() });
  } else {
    applyChatSummary(listId, { ...chatSummaryForList(listId), unread_count: 0,
      last_read_created_at: last?.created_at || Date.now() });
  }
  if (!isOnline()) return;
  try {
    const data = await api(dmFriendId
      ? `/api/friends/${dmFriendId}/messages/read`
      : `/api/lists/${listId}/messages/read`, {
      method: 'POST', body: last ? { message_id: last.id } : {},
    });
    if (dmFriendId) applyDmSummary(data.dm); else applyChatSummary(listId, data.chat);
  } catch {}
}
async function loadChatMessages(listId, { older = false, after = false } = {}) {
  if (state.chat.listId !== listId) {
    const cached = loadChatCache(listId);
    state.chat = { listId, messages: cached, loading: !cached.length, error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  if (!older && !after && state.chat.messages.length) after = true;
  if (!older && !after) state.chat.loading = true;
  state.chat.error = '';
  const first = state.chat.messages[0];
  const last = [...state.chat.messages].reverse().find((m) => !m.pending);
  const qs = new URLSearchParams({ limit: older ? '50' : '30' });
  if (older && first) {
    qs.set('before_created_at', first.created_at); qs.set('before_id', first.id);
  } else if (after && last) {
    qs.set('after_created_at', last.created_at); qs.set('after_id', last.id);
  }
  try {
    const dmFriendId = String(listId).startsWith('dm:') ? listId.slice(3) : null;
    const data = await api(dmFriendId
      ? `/api/friends/${dmFriendId}/messages?${qs}`
      : `/api/lists/${listId}/messages?${qs}`, { fresh: true });
    const changed = mergeChatMessages(listId, data.messages || []);
    if (!older && !after) state.chat.hasMore = Boolean(data.has_more);
    else if (after && state.chat.messages.length >= 30) state.chat.hasMore = true;
    if (older) state.chat.hasMore = Boolean(data.has_more);
    if (dmFriendId) applyDmSummary(data.dm); else applyChatSummary(listId, data.chat);
    state.chat.loading = false;
    if ((state.tab === 'list' && state.listTab === 'chat' && state.list?.list?.id === listId)
      || (state.tab === 'dm' && dmFriendIdFromChat() === dmFriendId)) {
      drawChatMessages({ scrollBottom: !older });
      await markChatReadClient(listId);
      updateChatBadgesDom();
    }
    return changed;
  } catch (e) {
    state.chat.loading = false;
    state.chat.error = e.message || 'Could not load messages';
    if ((state.tab === 'list' && state.listTab === 'chat') || state.tab === 'dm') drawChatMessages();
    throw e;
  }
}
async function openChat(listId) {
  if (safeChatLocked()) {
    state.chatLockPending = { type: 'list', listId };
    state.tab = 'list'; state.listTab = 'chat'; state.menuOpen = false;
    render(); return;
  }
  if (!state.list || state.list.list.id !== listId) await openList(listId, { listTab: 'chat' });
  state.tab = 'list'; state.listTab = 'chat'; state.menuOpen = false;
  if (state.chat.listId !== listId) {
    const cached = loadChatCache(listId);
    state.chat = { listId, messages: cached, loading: !cached.length, error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  render();
  scheduleChatPolling();
  if ((state.lists || []).find((l) => l.id === listId)?.chat_hidden) {
    try { const data = await api(`/api/lists/${listId}/messages/unhide`, { method: 'POST', body: {} });
      applyChatSummary(listId, data.chat); } catch {}
  }
  await loadChatMessages(listId).catch(() => {});
}
async function openDm(friend) {
  if (!friend?.id) return;
  if (safeChatLocked()) {
    state.chatLockPending = { type: 'dm', friend };
    state.dmFriend = friend; state.tab = 'dm'; state.menuOpen = false;
    render(); return;
  }
  state.dmFriend = friend;
  state.tab = 'dm'; state.menuOpen = false;
  const chatId = 'dm:' + friend.id;
  if (state.chat.listId !== chatId) {
    const cached = loadChatCache(chatId);
    state.chat = { listId: chatId, messages: cached, loading: !cached.length,
      error: '', hasMore: cached.length >= 30, seenUpTo: 0, replyTo: null, searchQuery: '', searchResults: null, muted: false, pinned: null, hidden: false };
  }
  render();
  scheduleChatPolling();
  if (friend.dm_hidden) {
    try { const data = await api(`/api/friends/${friend.id}/messages/unhide`, { method: 'POST', body: {} });
      applyDmSummary(data.dm); friend.dm_hidden = false; } catch {}
  }
  await loadChatMessages(chatId).catch(() => {});
}
function chatTime(ts) {
  return new Date(Number(ts)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
function chatPendingForList(listId) {
  return (state.chatPending || []).filter((x) => x.list_id === listId
    && (!x.user_id || x.user_id === state.me?.id));
}
function chatCardHtml(m) {
  const x = m.payload || {};
  if (m.kind === 'expense') {
    return `<button type="button" class="chat-card expense-card" data-chat-card="${esc(m.id)}">
      <span class="chat-card-icon">${CAT_ICON[x.category] || '🧾'}</span>
      <span class="chat-card-main"><small>Expense · ${esc(x.list_name || 'List')}</small>
        <b>${esc(x.description || 'Expense')}</b>
        <span>Paid by ${esc(x.payer_name || 'Member')} · ${esc(x.entry_date || '')}</span></span>
      <strong>${rsExact(x.amount_paise || 0)}</strong></button>`;
  }
  if (m.kind === 'payment_request') {
    return `<button type="button" class="chat-card payment-card" data-chat-card="${esc(m.id)}">
      <span class="chat-card-icon">💸</span>
      <span class="chat-card-main"><small>Payment request${x.list_name ? ' · ' + esc(x.list_name) : ''}</small>
        <b>${esc(x.target_name || 'Member')}, please pay ${rsExact(x.amount_paise || 0)}</b>
        <span>${esc(x.note || 'Tap to open Settle up')}</span></span>
      <strong>${rsExact(x.amount_paise || 0)}</strong></button>`;
  }
  return esc(m.body).replace(/\n/g, '<br>');
}
function chatMessageHtml(m, d) {
  const mine = m.sender_id === state.me.id;
  const pending = Boolean(m.pending);
  const reactions = (m.reactions || []).map((r) =>
    `<button type="button" class="chat-reaction ${r.mine ? 'mine' : ''}"
      data-chat-reaction="${esc(m.id)}" data-emoji="${esc(r.emoji)}"
      aria-label="${esc(r.emoji)} reaction, ${r.count}">${esc(r.emoji)} ${r.count}</button>`).join('');
  return `<div class="chat-row ${mine ? 'mine' : 'theirs'}" data-chat-row="${esc(m.id)}">
    ${mine ? '' : avatar(m.sender_name || '?')}
    <div class="chat-bubble-wrap">
      ${mine ? '' : `<div class="chat-sender">${esc(m.sender_name || 'Deleted user')}</div>`}
      <div class="chat-bubble ${m.deleted ? 'deleted' : ''} ${m.kind && m.kind !== 'text' ? 'has-card' : ''}" data-chat-bubble="${esc(m.id)}">
        ${m.reply ? `<div class="chat-quote"><b>${esc(m.reply.sender_name || 'Deleted user')}</b><span>${m.reply.deleted ? 'Message deleted' : esc(m.reply.body)}</span></div>` : ''}
        ${m.deleted ? '<em>Message deleted</em>' : chatCardHtml(m)}
      </div>
      ${reactions ? `<div class="chat-reactions">${reactions}</div>` : ''}
      <div class="chat-meta">
        <span>${pending ? (m.status === 'error' ? '⚠ Not sent' : 'Sending…') : chatTime(m.created_at)}${m.edited_at ? ' · edited' : ''}</span>
        ${mine && !m.deleted ? (pending
          ? '<span class="chat-tick sending" role="img" aria-label="Sending" title="Sending">◷</span>'
          : (Number(m.created_at) <= Number(state.chat.seenUpTo || 0)
            ? '<span class="chat-tick seen" role="img" aria-label="Seen" title="Seen">✓✓</span>'
            : '<span class="chat-tick sent" role="img" aria-label="Sent" title="Sent">✓</span>')) : ''}
        ${pending && m.status === 'error' ? `<button type="button" data-chat-retry="${esc(m.client_uuid)}">Retry</button>
          <button type="button" data-chat-discard="${esc(m.client_uuid)}">Discard</button>` : ''}
        ${!pending && !m.deleted ? `<button type="button" class="chat-menu-btn" data-chat-menu="${esc(m.id)}" aria-label="Message options">⋯</button>` : ''}
      </div>
      ${pending && m.last_error && m.status === 'error' ? `<div class="chat-error">${esc(m.last_error)}</div>` : ''}
    </div>
  </div>`;
}
function chatMessagesHtml(d) {
  const serverUuids = new Set(state.chat.messages.map((m) => m.client_uuid).filter(Boolean));
  const pending = chatPendingForList(d.list.id)
    .filter((x) => !serverUuids.has(x.client_uuid))
    .map((x) => ({ id: 'pending-' + x.client_uuid, client_uuid: x.client_uuid,
      list_id: x.list_id, sender_id: state.me.id, sender_name: state.me.name,
      body: x.body, reply_to_id: x.reply_to_id || null, reply: x.reply || null,
      created_at: x.created_at, pending: true,
      status: x.status || 'waiting', last_error: x.last_error || '' }));
  const searching = Array.isArray(state.chat.searchResults);
  const all = searching ? state.chat.searchResults : [...state.chat.messages, ...pending]
    .sort((a, b) => a.created_at - b.created_at || String(a.id).localeCompare(String(b.id)));
  if (state.chat.loading && !all.length) {
    return '<div class="chat-skeleton" aria-label="Loading messages"><div class="sk-row theirs"></div><div class="sk-row mine"></div><div class="sk-row theirs short"></div></div>';
  }
  if (searching && !all.length) return `<div class="card empty-state chat-empty"><b>No messages found</b><p class="muted">Try another word.</p><button type="button" class="btn secondary" id="chat-search-clear">Clear search</button></div>`;
  if (!all.length) {
    return `<div class="card empty-state chat-empty">
      <div class="empty-state-ic" aria-hidden="true">💬</div>
      <b>No messages yet</b>
      <p class="muted">${d.isDm ? 'Messages are visible only to you two.' : 'Chat with the members of this list — every conversation stays with the list.'}</p>
      <button type="button" class="btn empty-state-cta" id="chat-hello">👋 Say hello</button>
    </div>`;
  }
  let lastDay = '';
  return `${searching ? `<div class="chat-search-head"><span>Search: <b>${esc(state.chat.searchQuery)}</b> · ${all.length} found</span><button type="button" id="chat-search-clear">Clear</button></div>` : ''}
    ${!searching && state.chat.hasMore ? '<button type="button" class="chat-older" id="chat-older">Load older messages</button>' : ''}
    ${state.chat.error ? `<div class="err chat-load-error">${esc(state.chat.error)} <button type="button" id="chat-retry-load">Retry</button></div>` : ''}
    ${all.map((m) => {
      const day = dateGroupLabel(new Date(Number(m.created_at)).toISOString().slice(0, 10));
      const head = day !== lastDay ? `<div class="chat-day">${esc(day)}</div>` : '';
      lastDay = day;
      return head + chatMessageHtml(m, d);
    }).join('')}`;
}
function viewChat(d) {
  const reply = state.chat.replyTo;
  return `<section class="chat-screen" aria-label="${d.isDm ? 'Direct messages' : 'List chat'}">
    ${state.chat.pinned ? `<button type="button" class="chat-pinned" id="chat-pinned">
      <span>📌</span><span><b>Pinned · ${esc(state.chat.pinned.sender_name || 'Member')}</b><small>${esc(state.chat.pinned.body)}</small></span><span>›</span></button>` : ''}
    <div id="chat-messages" class="chat-messages">${chatMessagesHtml(d)}</div>
    ${reply ? `<div class="chat-reply-bar"><span><b>Reply to ${esc(reply.sender_name || 'Member')}</b><small>${esc(reply.body)}</small></span><button type="button" id="chat-reply-cancel" aria-label="Cancel reply">✕</button></div>` : ''}
    <div class="chat-composer">
      <button type="button" class="chat-plus" id="chat-plus" aria-label="Chat options">＋</button>
      <textarea id="chat-input" rows="1" maxlength="1000" placeholder="Message…"
        enterkeyhint="enter" aria-label="Write a message"></textarea>
      <span class="chat-count" id="chat-count">0/1000</span>
      <button type="button" class="chat-send" id="chat-send" aria-label="Send message">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 16-7-5 16-3.5-6.5L4 12Z"/><path d="M11.5 14.5 20 5"/></svg>
      </button>
    </div>
  </section>`;
}
function dmDetail() {
  const f = state.dmFriend || {};
  return { isDm: true, list: { id: 'dm:' + f.id, name: f.name || 'Friend', owner_id: state.me.id },
    members: [state.me, f] };
}
function viewDm() {
  const f = state.dmFriend || {};
  return `<div class="stickyhead list-sticky chat-sticky"><div class="topline settle-topline">
      <button class="iconcircle" id="back-friends" aria-label="Back to friends">←</button>
      ${avatar(f.name || '?')}
      <span class="chat-title dm-title"><b class="dm-name">${esc(f.name || 'Friend')}</b><span class="dm-username">@${esc(f.username || '')}</span></span>
      <button class="iconcircle" id="dm-menu-btn" aria-label="More options">⋯</button>
    </div></div>
    ${viewChat(dmDetail())}`;
}
function drawChatMessages({ scrollBottom = false } = {}) {
  const box = document.getElementById('chat-messages');
  if (!box || (!state.list && state.tab !== 'dm')) return;
  const previousTop = box.scrollTop;
  const previousHeight = box.scrollHeight;
  const nearBottom = previousHeight - previousTop - box.clientHeight < 180;
  box.innerHTML = chatMessagesHtml(state.tab === 'dm' ? dmDetail() : mergedListDetail(state.list));
  bindChatMessageButtons();
  requestAnimationFrame(() => {
    if (scrollBottom || nearBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = previousTop + Math.max(0, box.scrollHeight - previousHeight);
  });
}
function chatApiBase() {
  const dmFriendId = dmFriendIdFromChat();
  return dmFriendId ? `/api/friends/${dmFriendId}/messages`
    : `/api/lists/${state.list.list.id}/messages`;
}
function findChatMessage(id) {
  return (state.chat.searchResults || state.chat.messages).find((x) => x.id === id)
    || state.chat.messages.find((x) => x.id === id);
}
async function reactToChatMessage(messageId, emoji) {
  if (!requireOnline('Reactions')) return;
  try {
    const data = await api(`${chatApiBase()}/${messageId}/react`,
      { method: 'POST', body: { emoji } });
    const m = findChatMessage(messageId);
    if (m) m.reactions = data.reactions;
    const base = state.chat.messages.find((x) => x.id === messageId);
    if (base) base.reactions = data.reactions;
    saveChatCache(state.chat.listId); drawChatMessages();
  } catch (e) { toast(e.message); }
}
function amountFromChatText(text) {
  const clean = String(text || '').replace(/,/g, '');
  const match = clean.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i)
    || clean.match(/\b(\d+(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?)\b/i)
    || clean.match(/\b(\d{2,}(?:\.\d{1,2})?)\b/);
  const amount = match ? Number(match[1]) : 0;
  return amount > 0 && amount <= 100000000 ? amount : 0;
}
async function splitFromChat(message) {
  const amount = amountFromChatText(message.body);
  if (!amount) { toast('No amount found in this message'); return; }
  const description = message.body.replace(/(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d{1,2})?/i, '').trim().slice(0, 80);
  if (state.tab !== 'dm' && state.list) {
    closeSheet(); state.listTab = 'entries'; render();
    openEntrySheet(null, null, { prefill: { amount, description } });
    return;
  }
  if (!state.lists?.length) { toast('Create a list first, then split this amount'); return; }
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Split ${rs(Math.round(amount * 100))}</div><span></span></div>
    <p class="sub">Choose the list for this expense.</p>
    ${state.lists.map((l) => `<button type="button" class="btn secondary chat-choice" data-split-list="${esc(l.id)}">${esc(l.name)}</button>`).join('')}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-split-list]').forEach((b) => b.onclick = async () => {
    closeSheet(); await openList(b.dataset.splitList, { listTab: 'entries' });
    openEntrySheet(null, null, { prefill: { amount, description } });
  });
}
function openChatMessageMenu(messageId) {
  const m = findChatMessage(messageId);
  if (!m || m.deleted || (!state.list && state.tab !== 'dm')) return;
  const canDelete = m.sender_id === state.me.id
    || (state.tab !== 'dm' && state.list.list.owner_id === state.me.id);
  const canEdit = m.sender_id === state.me.id && (!m.kind || m.kind === 'text')
    && Date.now() - Number(m.created_at) <= 15 * 60 * 1000;
  const amount = amountFromChatText(m.body);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Message</div><span></span></div>
    <p class="sub chat-menu-preview">${esc(m.body)}</p>
    <div class="chat-react-row">${['👍','❤️','😂','😮','😢','🙏'].map((e) =>
      `<button type="button" data-react-emoji="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
    <div class="chat-menu-actions">
      <button class="btn secondary" id="chat-reply">↩ Reply</button>
      <button class="btn secondary" id="chat-pin">${state.chat.pinned?.id === m.id ? '📌 Unpin message' : '📌 Pin message'}</button>
      <button class="btn secondary" id="chat-copy">Copy</button>
      ${amount ? '<button class="btn secondary" id="chat-split-this">Split this amount</button>' : ''}
      ${canEdit ? '<button class="btn secondary" id="chat-edit">Edit message</button>' : ''}
      ${canDelete ? '<button class="btn danger" id="chat-delete">Delete message</button>' : ''}
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-react-emoji]').forEach((b) => b.onclick = async () => {
    closeSheet(); await reactToChatMessage(m.id, b.dataset.reactEmoji);
  });
  document.getElementById('chat-reply').onclick = () => {
    state.chat.replyTo = m; closeSheet(); render();
    document.getElementById('chat-input')?.focus();
  };
  document.getElementById('chat-pin').onclick = async () => {
    closeSheet();
    try {
      const data = await api(`${chatApiBase()}/pin`, { method: 'POST',
        body: { message_id: state.chat.pinned?.id === m.id ? null : m.id } });
      if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
      render(); toast(state.chat.pinned ? 'Message pinned' : 'Message unpinned');
    } catch (e) { toast(e.message); }
  };
  document.getElementById('chat-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(m.body); toast('Message copied'); }
    catch { toast(m.body); }
    closeSheet();
  };
  const splitBtn = document.getElementById('chat-split-this');
  if (splitBtn) splitBtn.onclick = () => splitFromChat(m);
  const editBtn = document.getElementById('chat-edit');
  if (editBtn) editBtn.onclick = () => {
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Edit message</div><span></span></div>
      <textarea id="chat-edit-input" maxlength="1000" rows="4">${esc(m.body)}</textarea>
      <div style="height:10px"></div>
      <button class="btn" id="chat-edit-save" style="width:100%">Save changes</button>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const input = document.getElementById('chat-edit-input'); input.focus();
    document.getElementById('chat-edit-save').onclick = async (e) => {
      const restore = setButtonBusy(e.currentTarget, 'Saving…'); if (!restore) return;
      try {
        const data = await api(`${chatApiBase()}/${m.id}`,
          { method: 'PATCH', body: { body: input.value } });
        mergeChatMessages(state.chat.listId, [data.message]);
        if (state.chat.searchResults) {
          const i = state.chat.searchResults.findIndex((x) => x.id === m.id);
          if (i >= 0) state.chat.searchResults[i] = data.message;
        }
        closeSheet(); drawChatMessages(); toast('Message edited');
      } catch (err) { restore(); toast(err.message); }
    };
  };
  const del = document.getElementById('chat-delete');
  if (del) del.onclick = async () => {
    const restore = setButtonBusy(del, 'Deleting…');
    if (!restore) return;
    try {
      const chatId = state.chat.listId;
      await api(`${chatApiBase()}/${m.id}`, { method: 'DELETE' });
      mergeChatMessages(chatId, [{ ...m, body: '', kind: 'text', payload: null,
        reactions: [], deleted: true, deleted_at: Date.now() }]);
      if (state.chat.searchResults) state.chat.searchResults =
        state.chat.searchResults.filter((x) => x.id !== m.id);
      closeSheet(); drawChatMessages();
      pollChatNotifications({ banner: false }).catch(() => {});
      toast('Message deleted');
    } catch (e) { restore(); toast(e.message); }
  };
}
async function sendChatCard(payload, btn) {
  if (!requireOnline('Sharing in chat')) return;
  const restore = btn ? setButtonBusy(btn, 'Sending…') : null;
  if (btn && !restore) return;
  try {
    const data = await api(chatApiBase(), { method: 'POST',
      body: { ...payload, client_uuid: newClientUuid(),
        reply_to_id: state.chat.replyTo?.id || null } });
    state.chat.replyTo = null;
    mergeChatMessages(state.chat.listId, [data.message]);
    closeSheet(); render(); drawChatMessages({ scrollBottom: true });
    toast(payload.kind === 'expense' ? 'Expense shared in chat' : 'Payment request sent');
  } catch (e) { if (restore) restore(); toast(e.message); }
}
async function openChatExpensePicker(listId = null) {
  let detail = state.list;
  const targetListId = listId || detail?.list?.id;
  if (!targetListId) {
    if (!state.lists?.length) { toast('Create a list first'); return; }
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Share an expense</div><span></span></div>
      <p class="sub">Choose a list you both are members of.</p>
      ${state.lists.map((l) => `<button type="button" class="btn secondary chat-choice" data-expense-list="${esc(l.id)}">${esc(l.name)}</button>`).join('')}`);
    document.getElementById('sheet-x').onclick = closeSheet;
    document.querySelectorAll('[data-expense-list]').forEach((b) =>
      b.onclick = () => openChatExpensePicker(b.dataset.expenseList));
    return;
  }
  if (!detail || detail.list.id !== targetListId) {
    try { detail = await api(`/api/lists/${targetListId}`, { fresh: true }); }
    catch (e) { toast(e.message); return; }
  }
  const entries = (detail.entries || []).filter((e) => !e.deleted_at && !e.pending).slice(0, 30);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Share an expense</div><span></span></div>
    ${entries.length ? entries.map((e) => `<button type="button" class="chat-pick-row" data-share-entry="${esc(e.id)}">
      <span>${CAT_ICON[e.category] || '🧾'}</span><span><b>${esc(e.description)}</b><small>${esc(detail.list.name)} · ${fmtDate(e.entry_date)}</small></span><strong>${rsExact(e.amount_paise)}</strong></button>`).join('')
      : '<p class="sub">No expenses in this list yet.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-share-entry]').forEach((b) => b.onclick = () =>
    sendChatCard({ kind: 'expense', entry_id: b.dataset.shareEntry, list_id: targetListId }, b));
}
function openChatPaymentRequest() {
  const isDm = state.tab === 'dm';
  const members = isDm ? [] : (state.list?.members || []).filter((m) => m.id !== state.me.id);
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Request payment</div><span></span></div>
    ${isDm ? `<p class="sub">Ask ${esc(state.dmFriend.name)} to pay you.</p>`
      : `<label>Who should pay?</label><select id="pay-target">${members.map((m) =>
        `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select>`}
    <label>Amount (₹)</label>
    <input id="pay-amount" inputmode="decimal" placeholder="e.g. 500" autocomplete="off">
    <label>Note (optional)</label>
    <input id="pay-note" maxlength="200" placeholder="e.g. Petrol share" autocomplete="off">
    <div style="height:12px"></div>
    <button class="btn" id="pay-send" style="width:100%">Send payment request</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('pay-send').onclick = (e) => {
    const amount = Math.round(Number(document.getElementById('pay-amount').value) * 100);
    if (!amount || amount <= 0) { toast('Enter a valid amount'); return; }
    sendChatCard({ kind: 'payment_request', amount_paise: amount,
      target_user_id: isDm ? state.dmFriend.id : document.getElementById('pay-target').value,
      list_id: isDm ? null : state.list.list.id,
      note: document.getElementById('pay-note').value }, e.currentTarget);
  };
}
function openChatSplitAmount() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Split an amount</div><span></span></div>
    <label>Amount (₹)</label><input id="split-amount" inputmode="decimal" placeholder="e.g. 1200">
    <label>Description</label><input id="split-desc" maxlength="80" placeholder="e.g. Dinner">
    <div style="height:12px"></div>
    <button class="btn" id="split-go" style="width:100%">Continue to split</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('split-go').onclick = () => {
    const amount = Number(document.getElementById('split-amount').value);
    if (!amount || amount <= 0) { toast('Enter a valid amount'); return; }
    splitFromChat({ body: `₹${amount} ${document.getElementById('split-desc').value}` });
  };
}
function openChatActions() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Safe Chat</div><span></span></div>
    <div class="chat-menu-actions">
      <button class="btn secondary" id="chat-act-search">🔍 Search messages</button>
      <button class="btn secondary" id="chat-act-mute" aria-pressed="${Boolean(state.chat.muted)}">${state.chat.muted ? '🔕 Unmute chat' : '🔔 Mute chat'}</button>
      <button class="btn secondary" id="chat-act-expense">🧾 Share an expense</button>
      <button class="btn secondary" id="chat-act-payment">💸 Request payment</button>
      <button class="btn secondary" id="chat-act-split">➗ Split an amount</button>
      <button class="btn secondary" id="chat-act-clear">🧹 Clear chat</button>
      <button class="btn danger" id="chat-act-delete">🗑 Delete chat</button>
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('chat-act-search').onclick = openChatSearch;
  document.getElementById('chat-act-mute').onclick = (e) => toggleChatMute(e.currentTarget);
  document.getElementById('chat-act-expense').onclick = () => openChatExpensePicker();
  document.getElementById('chat-act-payment').onclick = openChatPaymentRequest;
  document.getElementById('chat-act-split').onclick = openChatSplitAmount;
  document.getElementById('chat-act-clear').onclick = () => clearOrDeleteChat(false);
  document.getElementById('chat-act-delete').onclick = () => clearOrDeleteChat(true);
}
async function clearOrDeleteChat(deleteChat) {
  closeSheet();
  const isDm = state.tab === 'dm';
  const name = isDm ? state.dmFriend.name : state.list.list.name;
  const first = await confirmDialog({
    title: deleteChat ? `Delete chat with ${name}?` : `Clear chat with ${name}?`,
    body: deleteChat
      ? 'This deletes the chat only from your side. The other side will still see every message. New messages will bring the chat back.'
      : 'This clears all messages only from your side. Other members will still see every message. This cannot be undone.',
    confirmLabel: deleteChat ? 'Continue' : 'Clear chat', danger: true,
  });
  if (!first) return;
  if (deleteChat && !await confirmDialog({
    title: 'Last warning',
    body: 'Your copy of this chat will be deleted and hidden. Balances, entries and the other side\u2019s messages will not change.',
    confirmLabel: 'Delete chat', danger: true,
  })) return;
  if (!requireOnline(deleteChat ? 'Deleting chat' : 'Clearing chat')) return;
  try {
    const data = await api(`${chatApiBase()}/${deleteChat ? 'delete-chat' : 'clear'}`,
      { method: 'POST', body: {} });
    state.chat.messages = []; state.chat.searchResults = null; state.chat.searchQuery = '';
    state.chat.replyTo = null; state.chat.pinned = null; state.chat.hasMore = false;
    delete chatCacheByList[state.chat.listId];
    try { const raw = JSON.parse(localStorage.getItem('tk-chat-cache') || '{}');
      delete raw[state.chat.listId]; localStorage.setItem('tk-chat-cache', JSON.stringify(raw)); } catch {}
    if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
    if (deleteChat) {
      if (isDm) { state.tab = 'friends'; state.dmFriend = null; }
      else state.listTab = 'entries';
    }
    render(); updateChatBadgesDom();
    toast(deleteChat ? 'Chat deleted from your side' : 'Chat cleared from your side');
  } catch (e) { toast(e.message); }
}
function openChatSearch() {
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Search messages</div><span></span></div>
    <input id="chat-search-input" maxlength="100" placeholder="Search in this chat" autocomplete="off">
    <div style="height:12px"></div>
    <button class="btn" id="chat-search-go" style="width:100%">Search</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const input = document.getElementById('chat-search-input'); input.focus();
  const go = async (e) => {
    const q = input.value.trim(); if (!q) { toast('Type a word to search'); return; }
    const restore = setButtonBusy(e.currentTarget, 'Searching…'); if (!restore) return;
    try {
      const data = await api(`${chatApiBase()}?q=${encodeURIComponent(q)}&limit=50`, { fresh: true });
      state.chat.searchQuery = q; state.chat.searchResults = data.messages || [];
      closeSheet(); drawChatMessages();
    } catch (err) { restore(); toast(err.message); }
  };
  document.getElementById('chat-search-go').onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('chat-search-go').click(); };
}
async function toggleChatMute(btn) {
  if (!requireOnline('Mute')) return;
  const restore = setButtonBusy(btn, 'Saving…'); if (!restore) return;
  try {
    const data = await api(`${chatApiBase()}/mute`,
      { method: 'POST', body: { muted: !state.chat.muted } });
    if (data.dm) applyDmSummary(data.dm); else applyChatSummary(state.chat.listId, data.chat);
    closeSheet(); render(); updateChatBadgesDom();
    toast(state.chat.muted ? 'Chat muted — no banner or badge' : 'Chat unmuted');
  } catch (e) { restore(); toast(e.message); }
}
async function openChatCard(messageId) {
  const m = findChatMessage(messageId); const x = m?.payload || {};
  if (m?.kind === 'expense' && x.list_id) {
    await openList(x.list_id, { listTab: 'entries' });
    const entry = state.list?.entries?.find((e) => e.id === x.entry_id);
    if (entry) openEntryDetail(entry); else toast('This expense is no longer available');
  } else if (m?.kind === 'payment_request') {
    if (x.list_id) await openList(x.list_id, { listTab: 'balances' });
    else { state.tab = 'payments'; render(); }
  }
}
function bindChatMessageButtons() {
  const box = document.getElementById('chat-messages');
  if (!box) return;
  box.querySelector('#chat-hello')?.addEventListener('click', (e) => sendChatMessage('👋 Hello', e.currentTarget));
  box.querySelector('#chat-retry-load')?.addEventListener('click', () => loadChatMessages(state.chat.listId).catch(() => {}));
  box.querySelector('#chat-search-clear')?.addEventListener('click', () => {
    state.chat.searchQuery = ''; state.chat.searchResults = null; drawChatMessages({ scrollBottom: true });
  });
  box.querySelector('#chat-older')?.addEventListener('click', async (e) => {
    const restore = setButtonBusy(e.currentTarget, 'Loading…');
    try { await loadChatMessages(state.chat.listId, { older: true }); }
    catch {} finally { if (restore && document.body.contains(e.currentTarget)) restore(); }
  });
  box.querySelectorAll('[data-chat-menu]').forEach((b) => {
    b.onclick = () => openChatMessageMenu(b.dataset.chatMenu);
  });
  box.querySelectorAll('[data-chat-card]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openChatCard(b.dataset.chatCard); };
  });
  box.querySelectorAll('[data-chat-reaction]').forEach((b) => {
    b.onclick = () => reactToChatMessage(b.dataset.chatReaction, b.dataset.emoji);
  });
  box.querySelectorAll('[data-chat-bubble]').forEach((el) => {
    let timer = null;
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); openChatMessageMenu(el.dataset.chatBubble); });
    el.addEventListener('pointerdown', () => {
      timer = setTimeout(() => openChatMessageMenu(el.dataset.chatBubble), 550);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
      el.addEventListener(ev, () => clearTimeout(timer)));
  });
  box.querySelectorAll('[data-chat-retry]').forEach((b) => b.onclick = async () => {
    const item = state.chatPending.find((x) => x.client_uuid === b.dataset.chatRetry);
    if (!item) return;
    item.status = 'waiting'; item.last_error = '';
    await queuePut(item); drawChatMessages({ scrollBottom: true });
    syncPending(true);
  });
  box.querySelectorAll('[data-chat-discard]').forEach((b) => b.onclick = async () => {
    await queueDelete(b.dataset.chatDiscard);
    drawChatMessages(); toast('Message discarded');
  });
}
function sendChatMessage(text) {
  const body = String(text || '').trim();
  if (!body || (!state.list && state.tab !== 'dm')) return;
  if (body.length > 1000) { toast('Message is too long (maximum 1000 characters)'); return; }
  const dmFriendId = state.tab === 'dm' ? state.dmFriend?.id : null;
  const reply = state.chat.replyTo;
  const item = {
    kind: 'chat', client_uuid: newClientUuid(),
    list_id: dmFriendId ? 'dm:' + dmFriendId : state.list.list.id,
    dm_friend_id: dmFriendId || null,
    list_name: dmFriendId ? state.dmFriend.name : state.list.list.name,
    user_id: state.me.id, body,
    reply_to_id: reply?.id || null,
    reply: reply ? { id: reply.id, sender_id: reply.sender_id,
      sender_name: reply.sender_name, body: reply.body, deleted: false } : null,
    created_at: Date.now(), status: isOnline() ? 'sending' : 'waiting',
  };
  state.chat.replyTo = null;
  state.chat.searchQuery = ''; state.chat.searchResults = null;
  // Optimistic instant send: memory + screen pehle, IndexedDB/server peeche.
  state.chatPending.push(item);
  state.chatPending.sort((a, b) => a.created_at - b.created_at);
  const input = document.getElementById('chat-input');
  if (input) { input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); }
  if (reply) render(); else drawChatMessages({ scrollBottom: true });
  queuePut(item).catch(() => {});
  if (isOnline()) syncPending().catch(() => {});
}
function bindChatComposer() {
  const input = document.getElementById('chat-input');
  const send = document.getElementById('chat-send');
  if (!input || !send) return;
  const sync = () => {
    const count = document.getElementById('chat-count');
    if (count) count.textContent = `${input.value.length}/1000`;
    send.disabled = !input.value.trim();
    input.style.height = 'auto';
    input.style.height = Math.min(120, input.scrollHeight) + 'px';
  };
  input.oninput = sync; sync();
  const hideFooterForKeyboard = () => {
    // Touch/focus hote hi, keyboard animation se pehle, footer synchronously
    // hide — warna footer 1 second keyboard ke upar flash karta hai.
    clearTimeout(chatBlurTimer);
    chatComposerFocused = true;
    document.body.classList.add('chat-keyboard');
    // Touch par layout/viewport mat badlo: textarea ungli ke neeche se
    // hat jata tha aur iOS keyboard band kar deta tha. Sirf footer hide;
    // asli height visualViewport resize par sync hogi.
  };
  input.addEventListener('touchstart', hideFooterForKeyboard, { passive: true });
  input.addEventListener('pointerdown', hideFooterForKeyboard);
  input.onfocus = () => {
    hideFooterForKeyboard();
    setTimeout(() => drawChatMessages({ scrollBottom: true }), 80);
  };
  input.onblur = () => {
    clearTimeout(chatBlurTimer);
    chatBlurTimer = setTimeout(() => {
      // Send/reply render ke baad focus turant wapas aa sakta hai; tab footer
      // ek pal ke liye keyboard ke upar flash nahi karega.
      if (document.activeElement?.id !== 'chat-input') chatComposerFocused = false;
      syncChatViewport();
    }, 350);
  };
  // Enter sirf nayi line banayega; message sirf send button se jayega.
  send.onclick = () => sendChatMessage(input.value, send);
  document.getElementById('chat-plus').onclick = openChatActions;
  document.getElementById('chat-pinned')?.addEventListener('click', () => {
    const row = document.querySelector(`[data-chat-row="${state.chat.pinned?.id}"]`);
    const box = document.getElementById('chat-messages');
    if (row && box) box.scrollTo({ top: Math.max(0, row.offsetTop - box.clientHeight / 2), behavior: 'smooth' });
    else if (state.chat.pinned) openChatMessageMenu(state.chat.pinned.id);
  });
  document.getElementById('chat-reply-cancel')?.addEventListener('click', () => {
    state.chat.replyTo = null; render(); document.getElementById('chat-input')?.focus();
  });
  bindChatMessageButtons();
  requestAnimationFrame(() => {
    const box = document.getElementById('chat-messages');
    if (box) box.scrollTop = box.scrollHeight;
  });
  const chatId = state.tab === 'dm' ? 'dm:' + state.dmFriend.id : state.list.list.id;
  if (state.chat.listId !== chatId || (!state.chat.messages.length && !state.chat.loading)) {
    loadChatMessages(chatId).catch(() => {});
  }
  scheduleChatPolling();
}
function updateChatBadgesDom() {
  const total = chatUnreadTotal();
  document.querySelectorAll('[data-nav="lists"] .navbadge').forEach((el) => {
    el.textContent = total > 9 ? '9+' : String(total);
    el.style.display = total ? '' : 'none';
  });
  const dmTotal = dmUnreadTotal() + (state.friends?.incoming?.length || 0);
  document.querySelectorAll('[data-nav="friends"] .navbadge').forEach((el) => {
    el.textContent = dmTotal > 9 ? '9+' : String(dmTotal);
    el.style.display = dmTotal ? '' : 'none';
  });
}
function showChatBanner(message) {
  if (!message || chatSeenBannerIds.has(message.id)) return;
  if (state.tab === 'list' && state.listTab === 'chat'
    && state.list?.list?.id === message.list_id) return;
  if (message.friend_id && state.tab === 'dm' && state.dmFriend?.id === message.friend_id) return;
  chatSeenBannerIds.add(message.id);
  document.getElementById('chat-banner')?.remove();
  const el = document.createElement('button');
  el.type = 'button'; el.id = 'chat-banner'; el.className = 'chat-banner';
  el.innerHTML = `${avatar(message.sender_name || '?')}
    <span class="chat-banner-main"><b>${esc(message.sender_name || 'Someone')}${message.list_name ? ' · ' + esc(message.list_name) : ''}</b>
    <small>${safeChatLocked() ? 'New Safe Chat message' : esc(message.body)}</small></span><span aria-hidden="true">›</span>`;
  el.onclick = () => {
    el.remove();
    if (message.friend_id) {
      const friend = (state.friends?.friends || []).find((u) => u.id === message.friend_id)
        || { id: message.friend_id, name: message.sender_name, username: message.sender_username };
      openDm(friend).catch(() => toast('Could not open chat'));
    } else openChat(message.list_id).catch(() => toast('Could not open chat'));
  };
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}
async function pollChatNotifications({ banner = true } = {}) {
  if (!state.me || !isOnline() || document.visibilityState !== 'visible') return null;
  const data = await api(`/api/chat/notifications?after=${state.chatBannerCursor || 0}`, { fresh: true });
  let changed = false;
  for (const summary of data.lists || []) {
    const before = JSON.stringify(chatSummaryForList(summary.list_id));
    applyChatSummary(summary.list_id, summary);
    if (before !== JSON.stringify(chatSummaryForList(summary.list_id))) changed = true;
  }
  for (const summary of data.dm || []) {
    const before = JSON.stringify(dmSummaryForFriend(summary.friend_id));
    applyDmSummary(summary);
    if (before !== JSON.stringify(dmSummaryForFriend(summary.friend_id))) changed = true;
  }
  const fresh = [...(data.new_messages || []), ...(data.new_dm_messages || [])]
    .sort((a, b) => a.created_at - b.created_at);
  if (fresh.length) {
    state.chatBannerCursor = Math.max(state.chatBannerCursor || 0,
      ...fresh.map((m) => Number(m.created_at || 0)));
    if (banner) showChatBanner(fresh[fresh.length - 1]);
  }
  saveSnapshot();
  const active = document.activeElement;
  const typing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
  if (changed && !typing && !sheetIsOpen()
    && !(state.tab === 'list' && state.listTab === 'chat') && state.tab !== 'dm') render();
  else updateChatBadgesDom();
  return data;
}


'use strict';
// ---------- Web Push (phone notifications) ----------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window
  && 'Notification' in window;
const isStandaloneApp = () => window.matchMedia?.('(display-mode: standalone)').matches
  || navigator.standalone === true;
function vapidKeyBytes(text) {
  const pad = text + '='.repeat((4 - text.length % 4) % 4);
  return Uint8Array.from(atob(pad.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
let pushResyncDone = false;
async function refreshPushState() {
  if (!pushSupported()) { state.pushSubscribed = false; return false; }
  try {
    const reg = swRegistration || await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    state.pushSubscribed = Boolean(sub && Notification.permission === 'granted');
    // Browser me subscription ho par server par na ho (pehla POST fail /
    // purana build) to UI "On" dikhata tha aur push kabhi nahi aata tha.
    // Har session ek baar server par dobara register karo (idempotent).
    if (state.pushSubscribed && state.me && !pushResyncDone) {
      pushResyncDone = true;
      await api('/api/push/subscriptions', { method: 'POST', body: sub.toJSON() })
        .catch(() => { pushResyncDone = false; });
    }
  } catch { state.pushSubscribed = false; }
  return state.pushSubscribed;
}
const PUSH_ASKED_KEY = 'ss-push-permission-asked';
let pushAutoAskDone = false;
function showPushPermissionBanner() {
  if (document.getElementById('push-permission-banner')) return;
  const el = document.createElement('div');
  el.id = 'push-permission-banner'; el.className = 'chat-banner push-permission-banner';
  el.innerHTML = `<span class="chat-banner-main"><b>Turn on phone notifications?</b>
    <small>Get Safe Chat messages even when SabkaSplit is closed.</small></span>
    <button type="button" class="chipbtn" id="push-permission-later">Later</button>
    <button type="button" class="chipbtn primary" id="push-permission-enable">Enable</button>`;
  document.body.appendChild(el);
  el.querySelector('#push-permission-later').onclick = () => {
    try { localStorage.setItem(PUSH_ASKED_KEY, '1'); } catch {}
    el.remove();
  };
  el.querySelector('#push-permission-enable').onclick = async (e) => {
    try { localStorage.setItem(PUSH_ASKED_KEY, '1'); } catch {}
    el.remove();
    await enablePushNotifications(e.currentTarget);
  };
}
// Login ke baad ek baar khud permission maango. Denied/default-asked par
// dobara nag nahi; browser apna jawab yaad rakhta hai. iOS bina tap ke
// prompt rok de to ek baar chhota banner aayega, Enable tap hi gesture hai.
async function maybeAutoAskPushPermission() {
  if (pushAutoAskDone || !state.me || !state.webPush || !state.vapidPublicKey) return;
  if (!pushSupported() || Notification.permission !== 'default') return;
  if (isIos() && !isStandaloneApp()) return;
  let asked = false;
  try { asked = localStorage.getItem(PUSH_ASKED_KEY) === '1'; } catch {}
  if (asked) return;
  pushAutoAskDone = true;
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      try { localStorage.setItem(PUSH_ASKED_KEY, '1'); } catch {}
      await enablePushNotifications(null);
    } else if (permission === 'denied') {
      try { localStorage.setItem(PUSH_ASKED_KEY, '1'); } catch {}
    } else {
      showPushPermissionBanner();
    }
  } catch { showPushPermissionBanner(); }
}
const sameVapidKey = (sub) => {
  try {
    const current = sub.options?.applicationServerKey;
    if (!current || !state.vapidPublicKey) return true;
    const a = new Uint8Array(current); const b = vapidKeyBytes(state.vapidPublicKey);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  } catch { return true; }
};
async function enablePushNotifications(btn) {
  const restore = btn ? setButtonBusy(btn, 'Enabling…') : () => {};
  if (!restore) return;
  try {
    if (!state.webPush || !state.vapidPublicKey) throw new Error('Phone notifications are not active yet');
    if (!pushSupported()) throw new Error('This browser does not support phone notifications');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Notification permission was not allowed');
    const reg = swRegistration || await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameVapidKey(sub)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: vapidKeyBytes(state.vapidPublicKey),
    });
    await api('/api/push/subscriptions', { method: 'POST', body: sub.toJSON() });
    state.pushSubscribed = true;
    toast('Phone notifications are on');
    scheduleChatPolling(); render();
  } catch (e) { toast(e.message || 'Could not enable notifications'); }
  finally { restore(); }
}
async function sendTestPush(btn) {
  const restore = setButtonBusy(btn, 'Sending…');
  if (!restore) return;
  try {
    await refreshPushState();
    const r = await api('/api/push/test', { method: 'POST', body: {} });
    toast(r.sent ? 'Test notification sent — check your phone' : 'No phone registered yet — tap Enable first');
  } catch (e) { toast(e.message || 'Could not send test notification'); }
  finally { restore(); }
}
async function disablePushNotifications(btn) {
  const restore = setButtonBusy(btn, 'Turning off…');
  if (!restore) return;
  try {
    const reg = swRegistration || await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api('/api/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } })
        .catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    state.pushSubscribed = false;
    toast('Phone notifications are off');
    scheduleChatPolling(); render();
  } catch { toast('Could not turn off notifications'); }
  finally { restore(); }
}
function pushSettingsHtml() {
  const supported = pushSupported();
  const permission = supported ? Notification.permission : 'unsupported';
  const on = state.pushSubscribed && permission === 'granted';
  let note = 'Get Safe Chat messages on this phone, even when SabkaSplit is closed.';
  let action = '';
  if (!state.webPush) {
    note = 'Phone notifications are not active yet. In-app badges and banners still work.';
    action = '<span class="account-pill">Coming soon</span>';
  } else if (!supported) {
    note = isIos()
      ? 'On iPhone, first add SabkaSplit to the Home Screen, then open it from there to enable notifications.'
      : 'This browser does not support phone notifications. In-app badges and banners still work.';
    action = '<span class="account-pill">Unavailable</span>';
  } else if (permission === 'denied') {
    note = 'Notifications are blocked for SabkaSplit. Allow them in your phone/browser settings, then come back here.';
    action = '<span class="account-pill">Blocked</span>';
  } else if (on) {
    note = 'On for this phone. Muted and deleted chats stay silent.';
    action = '<span class="push-actions"><button type="button" class="chipbtn" id="push-test">Send test</button><button type="button" class="chipbtn" id="push-disable">Turn off</button></span>';
  } else {
    if (isIos() && !isStandaloneApp()) {
      note = 'On iPhone, add SabkaSplit to the Home Screen and open it from there first.';
    }
    action = '<button type="button" class="chipbtn primary" id="push-enable">Enable</button>';
  }
  return `<div class="datehead">Notifications</div>
    <div class="card account-sub-card">
      <div class="account-info-row account-info-row-last">
        <span class="account-row-main"><b>Phone notifications</b><small>${note}</small></span>
        ${action}
      </div>
    </div>`;
}
async function openPushTarget(urlText) {
  try {
    const url = new URL(urlText || '/', location.origin);
    const kind = url.searchParams.get('chat');
    if (kind === 'list' && url.searchParams.get('list')) {
      await openChat(url.searchParams.get('list')); return;
    }
    if (kind === 'dm' && url.searchParams.get('friend')) {
      if (!state.friends) await loadFriends().catch(() => {});
      const friend = (state.friends?.friends || [])
        .find((u) => u.id === url.searchParams.get('friend'));
      if (friend) { await openDm(friend); return; }
      state.tab = 'friends'; render(); return;
    }
  } catch {}
  state.tab = 'lists'; render();
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-push') openPushTarget(e.data.url).catch(() => {});
    if (e.data?.type === 'push-received') pollChatNotifications().catch(() => {});
  });
}
function scheduleChatPolling() {
  clearTimeout(chatPollTimer); clearTimeout(chatBadgeTimer);
  if (!state.me) return;
  const visible = document.visibilityState === 'visible';
  if (!visible || !isOnline()) return;
  if ((state.tab === 'list' && state.listTab === 'chat' && state.list) || state.tab === 'dm') {
    chatPollTimer = setTimeout(async () => {
      chatPollCount++;
      // Apna message sync ho raha ho to poll usse takraye nahi.
      if ((state.chatPending || []).some((x) => x.list_id === state.chat.listId
        && x.status === 'sending')) { scheduleChatPolling(); return; }
      try {
        await loadChatMessages(state.chat.listId,
          chatPollCount % 4 === 0 ? {} : { after: true });
      } catch {}
      scheduleChatPolling();
    }, state.pushSubscribed ? 15000 : 5000);
  } else {
    chatBadgeTimer = setTimeout(async () => {
      try { await pollChatNotifications(); } catch {}
      scheduleChatPolling();
    }, state.pushSubscribed ? 180000 : ((chatUnreadTotal() + dmUnreadTotal()) ? 30000 : 60000));
  }
}


// Category suggestion — same keyword rules as server (money.js)
const CAT_WORDS = [
  ['fuel', '⛽', ['petrol','diesel','fuel','cng','ev charging','charging','pump']],
  ['groceries', '🛒', ['grocery','groceries','kirana','rashan','sabzi','vegetable','phal','fruit','fruits','doodh','milk','dahi','paneer ghar','atta','chawal','dal','masala','supermarket','provision','bigbasket','blinkit','zepto']],
  ['rent', '🔑', ['rent','kiraya','kiraye','house rent','room rent','pg rent','hostel rent','maintenance rent']],
  ['bills', '💡', ['bijli','electricity','electric bill','bijli bill','pani bill','water bill','gas bill','lpg','cylinder','broadband','wifi','internet','mobile recharge','recharge','dth','utility','utilities']],
  ['gifts', '🎁', ['gift','gifts','tohfa','birthday gift','shagun','present']],
  ['education', '🎓', ['school','college','tuition','coaching','course','books','kitab','stationery','exam','admission','school fees','college fees','padhai','class fees']],
  ['health', '💊', ['dawai','medicine','doctor','hospital','clinic','pharmacy','medical','chemist','lab test','blood test','diagnostic','health checkup','dentist','physio']],
  ['stay', '🏨', ['hotel','stay','room','resort','homestay','dharamshala','lodge','airbnb','oyo','guest house','hostel stay']],
  ['khana', '🍽️', ['khana','dinner','lunch','breakfast','chai','coffee','restaurant','dhaba','pizza','burger','snack','snacks','mithai','food','nashta','paratha','biryani','thali','cafe','bakery','sweets','juice','ice cream','zomato','swiggy']],
  ['fun', '🎉', ['movie','film','cinema','party','fireworks','fire works','fire work','patakhe','game','games','masti','ghumna','picnic','waterfall','water fall','sightseeing','entry ticket','museum','park ticket']],
  ['travel', '🚗', ['cab','taxi','auto rickshaw','rickshaw','bus','train','flight','toll','parking','ola','uber','rapido','yatra','ticket','metro','ferry','boat','travel']],
  ['shopping', '🛍️', ['shopping','kapde','clothes','blanket','kambal','shoes','joote','bazaar','market','saman','samaan','mall','electronics','mobile phone','laptop','watch','bag']],
  ['ghar', '🏠', ['ghar','home','furniture','repair','plumber','electrician','carpenter','paint','cleaning','maid','bai','cook','household','kitchen saman']],
  ['work', '💼', ['office','work','kaam','business','client','meeting','printing','xerox','courier','delivery charges','tools','software','subscription work']],
  ['fees', '💸', ['fees','fee','charge','charges','penalty','fine','late fee','service charge','processing fee','bank charge','gst','tax payment','challan']],
];
const CAT_LABEL = { khana: 'Food & Drink', groceries: 'Groceries', travel: 'Travel', fuel: 'Fuel', stay: 'Stay', shopping: 'Shopping', ghar: 'Home', rent: 'Rent', bills: 'Bills & Utilities', health: 'Health', education: 'Education', fun: 'Fun', gifts: 'Gifts', work: 'Work', fees: 'Fees', other: 'Other' };
const CAT_ICON = Object.fromEntries([...CAT_WORDS.map(([k, i]) => [k, i]), ['other', '🧾']]);
// Category filter picker ke rang wale icon circle (sirf filter sheet;
// entry sheet ka category dropdown/picker isse bilkul alag, locked hai).
const CAT_TONE = { khana: '#ea580c', groceries: '#16a34a', travel: '#2563eb', fuel: '#b45309',
  stay: '#7c3aed', shopping: '#db2777', ghar: '#0f766e', rent: '#9333ea', bills: '#ca8a04',
  health: '#dc2626', education: '#0891b2', fun: '#e11d48', gifts: '#c026d3', work: '#475569',
  fees: '#65a30d', other: '#1769c2' };
function suggestCategory(desc) {
  const t = String(desc || '').toLowerCase();
  for (const [key, , words] of CAT_WORDS) {
    if (words.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t))) return key;
  }
  return 'other';
}

// ---------- boot ----------
const AUTH_ERRORS = {
  google_jald: 'Google login is coming soon — please log in with email for now.',
  google_ruka: 'Google login was cancelled. Try again or log in with email.',
  google_galat: 'Google login failed. Try again or log in with email.',
  google_email: 'That Google email is not verified, so login was blocked. Create an account with email instead.',
  google_dusra: 'This email is already linked to a different Google account. Choose that account or log in with email.',
  bahut_koshish: 'Too many attempts. Please try again after a while.',
};

// Saved route ko state par lagao. List route par cached detail mile to
// turant wahi dikhegi; na mile to home paint hoga aur bootstrap ke baad
// list khulegi. Scroll restore boot ke renders ke baad hota hai.
function applyRoute(route, { fromSnapshot = false } = {}) {
  const r = window.TKRoute ? window.TKRoute.normalizeRoute(route) : route;
  state.listTab = r.listTab; state.cashbookView = r.cashbookView || 'home';
  pendingScrollRestore = r.scrollY > 0 ? r.scrollY : null;
  if (r.tab === 'list') {
    const cached = state.listCache[r.listId]
      || (state.list?.list.id === r.listId ? state.list : null);
    if (cached) {
      state.list = cached;
      state.tab = 'list';
    } else if (fromSnapshot) {
      state.tab = 'lists'; // fresh data aate hi asal list khulegi
      pendingScrollRestore = null;
    } else {
      state.tab = 'list';
    }
  } else {
    state.tab = r.tab;
    // state.list cache ke liye rehta hai, screen nahi banta.
  }
  if (window.TKRoute) lastRouteKey = window.TKRoute.routeKey(r);
}

async function boot() {
  const join = location.pathname.match(/^\/join\/([A-Za-z0-9_-]+)$/);
  if (join) state.joinToken = join[1];
  const authError = new URLSearchParams(location.search).get('auth_error');
  const resetTok = new URLSearchParams(location.search).get('reset');
  if (resetTok) state.resetToken = resetTok;
  if (authError) history.replaceState({}, '', location.pathname);
  // SW register/update pehle paint ke baad: boot ko slow nahi karega.
  setTimeout(() => registerServiceWorker(), 1200);
  const pendingReady = loadPendingQueue().catch(() => {});
  window.addEventListener('online', () => { state.online = true; toast('Back online — syncing…'); render(); syncPending(); pollChatNotifications().catch(() => {}); scheduleChatPolling(); checkForAppUpdate({ force: true }); });
  window.addEventListener('offline', () => { state.online = false; scheduleChatPolling(); render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncPending();
      if (state.tab === 'list' && state.listTab === 'chat' && state.list) {
        loadChatMessages(state.list.list.id, { after: true }).catch(() => {});
      } else pollChatNotifications().catch(() => {});
      scheduleChatPolling(); checkForAppUpdate();
    } else { relockSafeChat(); clearTimeout(chatPollTimer); clearTimeout(chatBadgeTimer); saveRoute(); flushSnapshot(); }
  });
  window.addEventListener('pagehide', () => { saveRoute(); flushSnapshot(); });
  let scrollSaveTimer = null;
  document.addEventListener('scroll', (e) => {
    if (!e.target?.classList?.contains('wrap')) return;
    if (pendingScrollRestore !== null && Math.abs(appScrollY() - pendingScrollRestore) > 4) {
      userScrolledSinceBoot = true;
    }
    clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => saveRoute(), 200);
  }, { passive: true, capture: true });
  // Saved route hi tay karegi kaunsi screen khulegi. Snapshot ki list sirf
  // cache hai — wo apne aap screen nahi banegi (yahi refresh bug tha).
  let savedRoute = state.joinToken
    ? { tab: 'lists', listId: null, listTab: 'entries', scrollY: 0 }
    : loadRoute();
  // Instant paint from snapshot (repeat open), fresh data follows.
  const snap = loadSnapshot();
  if (snap?.me && !authError) {
    state.me = snap.me; state.lists = snap.lists || [];
    state.listCache = snap.listCache || (snap.list ? { [snap.list.list.id]: snap.list } : {});
    state.friends = snap.friends || null; state.activity = snap.activity || null; state.cashbooks = snap.cashbooks || null; state.cashbook = snap.cashbook || null;
    state.allDetails = Object.values(state.listCache);
    state.googleLogin = !!snap.googleLogin; state.emailReset = !!snap.emailReset; state.androidDriveUrl = snap.androidDriveUrl || '';
    try {
      if (!sessionStorage.getItem('tk-session') && !state.joinToken && !state.resetToken
          && !new URLSearchParams(location.search).has('chat')) {
        savedRoute = { tab: defaultHome(), listId: null, cashbookId: null, cashbookView: 'home', listTab: 'entries', scrollY: 0 };
        state.cashbook = null; state.list = null;
      }
      sessionStorage.setItem('tk-session', '1');
    } catch {}
    applyRoute(savedRoute, { fromSnapshot: true }); initChatBannerCursor();
    render();
    restoreScrollIfPending();
  }
  // Login screen bootstrap ka wait nahi karegi: turant paint, session
  // check peeche. Session valid nikla to home aa jayega; 401 par typed
  // email/password nahi udega (neeche dobara render nahi hota).
  let optimisticAuth = false;
  if (!state.me) {
    optimisticAuth = true;
    if (state.resetToken) renderAuth('reset');
    else renderAuth('login', AUTH_ERRORS[authError] || '');
  }
  try {
    const [data] = await Promise.all([api('/api/bootstrap'), pendingReady]); // config + user + lists, queue ke saath parallel
    state.googleLogin = data.google_login === true; state.emailReset = data.email_reset === true; state.androidDriveUrl = data.android_drive_url || ''; state.webPush = data.web_push === true; state.vapidPublicKey = data.vapid_public_key || '';
    state.me = data.user;
    state.lists = data.lists; initChatBannerCursor();
    seedGetCache('/api/lists', { lists: data.lists });
    if (state.joinToken) { await doJoin(); await loadLists(); }
    else {
      const { route, staleList } = window.TKRoute
        ? window.TKRoute.resolveRoute(savedRoute, state.lists)
        : { route: savedRoute, staleList: false };
      if (staleList) {
        state.list = null; state.tab = 'lists'; state.listTab = 'entries';
        pendingScrollRestore = null;
        toast('That list is no longer available');
      } else if (route.tab === 'list') {
        // Wahi list, wahi subview — background me fresh data.
        applyRoute(route);
        openList(route.listId, { listTab: route.listTab })
          .then(() => { render(); saveSnapshot(); restoreScrollIfPending(); })
          .catch(() => {
            state.list = null; state.tab = 'lists'; state.listTab = 'entries';
            pendingScrollRestore = null;
            render();
            toast('That list is no longer available');
          });
      } else {
        applyRoute(route);
        if (route.tab === 'friends') loadFriends().then(() => { if (state.tab === 'friends') render(); }).catch(() => {});
        if (route.tab === 'cashbook') {
          loadCashbooks().then(() => route.cashbookId ? openCashbook(route.cashbookId) : null)
            .then(() => { if (state.tab === 'cashbook') render(); }).catch(() => {});
        }
        if (route.tab === 'activity') loadActivity().then(() => { if (state.tab === 'activity') render(); }).catch(() => {});
        if (route.tab === 'payments') refreshAllLists().then(() => { if (state.tab === 'payments') render(); }).catch(() => {});
        if (route.tab === 'admin') loadAdminAccounts();
      }
    }
    routeRestoring = false;
    render(); saveSnapshot();
    restoreScrollIfPending();
    syncPending(); scheduleChatPolling();
    refreshPushState().then(async () => { scheduleChatPolling(); await maybeAutoAskPushPermission(); scheduleChatPolling(); }).catch(() => {});
    if (new URLSearchParams(location.search).has('chat')) {
      openPushTarget(location.href).catch(() => {});
      history.replaceState({}, '', '/');
    }
    pollChatNotifications({ banner: false }).catch(() => {});
    lastUpdateCheckAt = Date.now(); // bootstrap ne version de diya; dobara /api/config nahi
    noteServerVersion(data.version);
  } catch (e) {
    await pendingReady;
    if (state.me && e.status !== 401) {
      // Offline khula hai: snapshot se app chalta rahega, entry queue sync hogi.
      state.online = false;
      routeRestoring = false;
      render();
      restoreScrollIfPending();
      toast('Offline — entries will sync when internet returns');
      return;
    }
    routeRestoring = false;
    clearSnapshot(); clearRoute(); state.me = null; state.list = null;
    // Config bootstrap ke jawab (401) me hi aa gaya — alag call nahi.
    if (e.data && ('google_login' in e.data || 'email_reset' in e.data)) {
      state.googleLogin = e.data.google_login === true;
      state.emailReset = e.data.email_reset === true;
      state.androidDriveUrl = e.data.android_drive_url || ''; state.webPush = e.data.web_push === true; state.vapidPublicKey = e.data.vapid_public_key || '';
    } else {
      try { const cfg = await api('/api/config'); state.emailReset = cfg.email_reset === true; state.googleLogin = cfg.google_login === true; state.androidDriveUrl = cfg.android_drive_url || ''; state.webPush = cfg.web_push === true; state.vapidPublicKey = cfg.vapid_public_key || ''; } catch {}
    }
    const formTouched = optimisticAuth && [...document.querySelectorAll('#authform input')]
      .some((el) => el.value);
    if (!optimisticAuth || !formTouched) {
      if (state.resetToken) renderAuth('reset');
      else renderAuth('login', AUTH_ERRORS[authError] || '');
    }
  }
}

async function doJoin() {
  try {
    const { list } = await api(`/api/join/${state.joinToken}`, { method: 'POST', body: {} });
    toast(`Joined "${list.name}"`);
    history.replaceState({}, '', '/');
    state.joinToken = null;
    if (list.kind === 'cashbook') { state.tab = 'cashbook'; state.openCashbookId = list.id; } else state.openListId = list.id;
  } catch (e) { toast(e.message); }
}

async function loadLists(fresh = false) {
  const { lists } = await api('/api/lists', { fresh });
  state.lists = lists; saveSnapshot();
  if (state.openListId) { await openList(state.openListId); state.openListId = null; }
}

async function openList(id, { listTab = 'entries', fresh = false } = {}) {
  try {
    state.list = await api(`/api/lists/${id}`, { fresh });
    state.listCache[id] = state.list;
  } catch (e) {
    const cached = state.listCache[id] || (state.list?.list.id === id ? state.list : null);
    if (!cached || e.status === 401 || e.status === 403 || e.status === 404) throw e;
    state.list = cached; state.online = false;
  }
  saveSnapshot();
  state.tab = 'list';
  state.listTab = listTab; state.menuOpen = false; state.categoryFilter = ''; state.searchCat = '';
}

// ---------- auth screens ----------
// Google ka official multicolor "G" (branding guidelines: safed button).
const GOOGLE_G = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.6 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>`;

function googleButton(isSignup) {
  const label = isSignup ? 'Sign up with Google' : 'Continue with Google';
  if (!state.googleLogin) {
    // OAuth client abhi set nahi — toota button nahi, saaf "jald" wala.
    return `<button type="button" class="googlebtn google-soon" disabled aria-disabled="true">${GOOGLE_G}<span>Google login coming soon</span></button>
      <div class="divider"><span>email for now</span></div>`;
  }
  const join = state.joinToken ? `?join=${encodeURIComponent(state.joinToken)}` : '';
  return `<a class="googlebtn" href="/api/auth/google/start${join}">${GOOGLE_G}<span>${label}</span></a>
    <div class="divider"><span>or with email</span></div>`;
}

// Password field + 👁 show/hide toggle (login/signup/change/delete/reset).
const EYE_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 3.9M6.6 6.9A16.9 16.9 0 0 0 2 12s3.5 7 10 7c1.5 0 2.9-.4 4.1-1"/></svg>';
function pwField(name, label, autocomplete, placeholder = '') {
  return `<label>${label}</label><div class="pwwrap"><input name="${name}" type="password" autocomplete="${autocomplete}" required minlength="8" placeholder="${placeholder}"><button type="button" class="eyebtn" data-eye aria-label="Show password" aria-pressed="false">${EYE_SVG}</button></div>`;
}
function bindEyeToggles(root = document) {
  root.querySelectorAll('[data-eye]').forEach((btn) => {
    btn.onclick = () => {
      const input = btn.parentElement.querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(show));
      input.focus();
    };
  });
}

function setAuthMode(on) {
  document.body.classList.toggle('auth-mode', !!on);
  if (on) syncAuthViewport();
}
function syncAuthViewport() {
  const h = window.visualViewport?.height || window.innerHeight;
  document.documentElement.style.setProperty('--auth-vh', `${Math.round(h)}px`);
  document.body.classList.toggle('auth-keyboard', h < window.innerHeight * 0.82);
}
let chatComposerFocused = false;
let chatBlurTimer = 0;
let chatFullViewportHeight = 0;
function syncChatViewport() {
  const root = document.documentElement.style;
  const vv = window.visualViewport;
  if (!document.body.classList.contains('chat-mode') || !vv) {
    root.removeProperty('--chat-vv-top');
    root.removeProperty('--chat-vv-height');
    return;
  }
  // iOS keyboard visual viewport ko neeche pan karta hai; fixed 100dvh shell
  // ka header visible area se upar chala jata tha. Shell ko bina transform ke
  // visible viewport se align karo: header top par, composer keyboard ke upar.
  if (vv.height > 200) {
    root.setProperty('--chat-vv-top', `${Math.max(0, Math.round(vv.offsetTop || 0))}px`);
    root.setProperty('--chat-vv-height', `${Math.round(vv.height)}px`);
  }
}try {
  window.visualViewport?.addEventListener('resize', () => {
    if (document.body.classList.contains('auth-mode')) syncAuthViewport();
    if (document.body.classList.contains('chat-mode')) syncChatViewport();
  });
  window.visualViewport?.addEventListener('scroll', () => {
    if (document.body.classList.contains('chat-mode')) syncChatViewport();
  });
  window.addEventListener('orientationchange', () => setTimeout(syncAuthViewport, 80));
} catch {}

function renderAuth(mode, errMsg = '', okMsg = '', values = {}, lockSeconds = 0) {
  // Auth DOM main-shell DOM ko replace karta hai; purana render-cache
  // login ke baad wahi HTML samajh kar screen badalna rok sakta tha.
  lastRenderedHtml = '';
  setAuthMode(true);
  const isSignup = mode === 'signup';
  const isRecover = mode === 'recover';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';
  const modeTitle = isSignup ? 'Create your account' : isForgot ? 'Reset your password'
    : isRecover ? 'Use your recovery code' : isReset ? 'Set a new password' : 'Welcome back';
  $app.innerHTML = `<div class="wrap auth-wrap auth-${mode}">
    <header class="auth-hero">
      <img src="/icon-192.png" alt="" class="auth-logo">
      <h1 class="auth-name">SabkaSplit</h1>
      <p class="auth-tagline">Split bills, not friendships.</p>
      <p class="auth-sub">Split expenses with friends, settle by UPI.<br>Plus a daily Cashbook for cash in and out.<br>Free, no ads, no premium.</p>
    </header>
    ${state.joinToken ? '<div class="note auth-note">You were invited to a list. Log in or sign up and you will join it automatically.</div>' : ''}
    <main class="card auth-card">
      <h2 class="auth-title">${modeTitle}</h2>
      <div id="auth-err" class="err auth-err" role="alert" ${errMsg ? '' : 'hidden'}>${esc(errMsg)}</div>
      ${okMsg ? `<div class="note auth-ok">${esc(okMsg)}</div>` : ''}
      ${(isRecover || isForgot || isReset) ? '' : googleButton(isSignup)}
      <form id="authform" class="auth-form" novalidate>

      ${isSignup ? `<label>Name</label><input name="name" autocomplete="name" required placeholder="Your name" value="${esc(values.name || '')}">` : ''}
      ${isReset ? '<p class="muted">Set a new password for your account. This link works once.</p>'
        : `<label>Email</label><input name="email" type="email" autocomplete="email" required placeholder="you@email.com" value="${esc(values.email || '')}">`}
      ${isForgot
        ? (state.emailReset
          ? '<p class="muted">We will email you a password reset link. It works once and expires in 1 hour.</p>'
          : '<p class="muted"><b>Email reset is not active yet.</b> Use your recovery code below to change your password.</p>')
        : isRecover
          ? `<label>Recovery code</label><input name="recovery_code" required placeholder="TK-XXXX-XXXX-XXXX">${pwField('new_password', 'New password', 'new-password', 'At least 8 characters')}`
          : isReset
            ? pwField('new_password', 'New password', 'new-password', 'At least 8 characters')
            : pwField('password', 'Password', isSignup ? 'new-password' : 'current-password', 'At least 8 characters')}
      
      <button type="submit" id="auth-submit" class="btn auth-submit" style="width:100%">${isSignup ? 'Create account' : isForgot ? 'Email me a reset link' : (isRecover || isReset) ? 'Change password' : 'Log in'}</button>
          </form>
    </main>
    <nav class="auth-links">
      ${isSignup
        ? '<div>Already have an account? <a href="#" id="to-login">Log in</a></div>'
        : (isRecover || isForgot || isReset)
          ? '<div><a href="#" id="to-login">Back to log in</a></div>' + (isForgot ? '<div><a href="#" id="to-recover">Use recovery code instead</a></div>' : '')
          : '<div>New here? <a href="#" id="to-signup">Create account</a></div><div>Forgot password? <a href="#" id="to-forgot">Email reset link</a> <span class="auth-dot">·</span> <a href="#" id="to-recover">Recovery code</a></div>'}
    </nav>
    <p class="auth-warning auth-warning-compact"><span class="auth-warning-ic" aria-hidden="true">⚠</span><span>Accounts inactive for 2 years are deleted with their data. Log in once in a while to keep your account.</span></p>
    ${installGuideHtml()}
    <p class="auth-foot">Keep the recovery code you get at sign-up safe — it always works.</p>
  </div>`;
  const go = (id, m) => { const el = document.getElementById(id); if (el) el.onclick = (e) => { e.preventDefault(); renderAuth(m); }; };
  go('to-login', 'login'); go('to-signup', 'signup'); go('to-recover', 'recover'); go('to-forgot', 'forgot');
  const authInstallBtn = document.getElementById('install-app');
  if (authInstallBtn) authInstallBtn.onclick = doInstall;
  bindEyeToggles();
  const form = document.getElementById('authform');
  if (lockSeconds > 0) {
    // Lock countdown: button band, bacha samay saaf dikhta hai.
    const btn = document.getElementById('auth-submit');
    const errBox = document.getElementById('auth-err');
    let left = lockSeconds;
    const tick = () => {
      const mm = String(Math.floor(left / 60)).padStart(2, '0');
      const ss = String(left % 60).padStart(2, '0');
      if (left > 0) {
        errBox.textContent = `Too many wrong attempts. For your safety, login is locked — try again in ${mm}:${ss}.`;
        btn.disabled = true; btn.textContent = `Try again in ${mm}:${ss}`;
        left--; setTimeout(tick, 1000);
      } else {
        errBox.hidden = true; btn.disabled = false; btn.textContent = 'Log in';
      }
    };
    tick();
  }
  let authBusy = false; // double-tap par dusri login request kabhi nahi
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (authBusy) return;
    const fd = Object.fromEntries(new FormData(form));
    const errBox = document.getElementById('auth-err');
    const showError = (msg) => {
      errBox.textContent = msg; errBox.hidden = false;
      // Zero-scroll auth: error yahin dikhta hai, page hilta nahi.
    };
    // Native bubble iPhone par kabhi dikhta hi nahi tha — galti yahin saaf dikhao,
    // typed email/name bhi nahi udta.
    if (!isReset && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(fd.email || '').trim())) {
      showError('Enter a valid email'); form.elements.email?.focus(); return;
    }
    if (isSignup && String(fd.name || '').trim().length < 2) {
      showError('Enter your name'); form.elements.name?.focus(); return;
    }
    if (!isForgot && String(fd.password || fd.new_password || '').length < 8) {
      showError('Password must be at least 8 characters');
      (form.elements.password || form.elements.new_password)?.focus(); return;
    }
    if (isRecover && !String(fd.recovery_code || '').trim()) {
      showError('Enter your recovery code'); form.elements.recovery_code?.focus(); return;
    }
    // Tap hote hi turant feedback: spinner + disabled, taaki button
    // "kaam nahi kar raha" na lage jab server password check kar raha ho.
    authBusy = true;
    errBox.hidden = true;
    const btn = document.getElementById('auth-submit');
    const btnLabel = btn.textContent;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${isSignup ? 'Creating account…' : isForgot ? 'Sending…' : (isRecover || isReset) ? 'Changing password…' : 'Logging in…'}`;
    form.setAttribute('aria-busy', 'true');
    form.querySelectorAll('input, .eyebtn').forEach((el) => { el.disabled = true; });
    try {
      if (isForgot) {
        const data = await api('/api/forgot-password', { method: 'POST', body: fd });
        renderAuth('forgot', '', data.message, fd);
        return;
      }
      if (isReset) {
        const data = await api('/api/reset-password', { method: 'POST', body: { token: state.resetToken, new_password: fd.new_password } });
        state.resetToken = null;
        history.replaceState({}, '', '/');
        renderAuth('login', '', data.message);
        return;
      }
      const path = isSignup ? '/api/signup' : isRecover ? '/api/recover' : '/api/login';
      const data = await api(path, { method: 'POST', body: fd });
      state.me = data.user;
      state.tab = 'lists'; state.listTab = 'entries'; state.list = null; state.menuOpen = false; state.profileEdit = false;
      lastRenderedHtml = '';
      if (data.google_login !== undefined) state.googleLogin = data.google_login === true;
      if (data.email_reset !== undefined) state.emailReset = data.email_reset === true;
      if (data.android_drive_url !== undefined) state.androidDriveUrl = data.android_drive_url || ''; state.webPush = data.web_push === true; state.vapidPublicKey = data.vapid_public_key || '';
      if (Array.isArray(data.lists)) { state.lists = data.lists; seedGetCache('/api/lists', { lists: data.lists }); }
      if (data.recovery_code) { renderRecovery(data.recovery_code); return; }
      if (state.joinToken) { await doJoin(); await loadLists(); }
      else if (!Array.isArray(data.lists)) await loadLists();
      render(); saveSnapshot();
    } catch (err) {
      renderAuth(mode, err.message, '', fd, err.data?.retry_after_seconds || 0);
    }
  };
}

function renderRecovery(code) {
  lastRenderedHtml = '';
  setAuthMode(true);
  $app.innerHTML = `<div class="wrap auth-wrap auth-recovery-code">
    <h1>Save your recovery code 🔑</h1>
    <p class="sub">If you forget your password, this code is the only way back in. No email/SMS is sent (that keeps the app free).
    It is shown <b>only now</b> — take a screenshot or write it down.</p>
    <div class="recovery-card">
      <span class="recovery-card-label">Recovery code</span>
      <div class="recovery recovery-code-big">${esc(code)}</div>
      <button class="btn recovery-copy" style="width:100%" id="copy-code">Copy code</button>
    </div>
    <button class="btn secondary recovery-done" style="width:100%" id="code-done">Saved it, continue</button>
  </div>`;
  document.getElementById('copy-code').onclick = async () => {
    try { await navigator.clipboard.writeText(code); toast('Code copied'); } catch { toast('Copy failed — please write it down'); }
  };
  document.getElementById('code-done').onclick = async () => {
    state.tab = 'lists'; state.listTab = 'entries'; state.list = null; lastRenderedHtml = '';
    if (state.joinToken) { await doJoin(); await loadLists(); }
    render(); saveSnapshot();
  };
}


'use strict';
// ---------- main shell ----------
let lastRenderedHtml = '';
function render() {
  if (!state.me) return renderAuth('login');
  if (state.tab === 'admin' && !state.me.is_admin) state.tab = 'lists';
  setAuthMode(false);
  const chatOpen = !safeChatLocked() && (state.tab === 'dm' || (state.tab === 'list' && state.listTab === 'chat'));
  // Typing ke time full DOM replace = textarea focus/keyboard gayab (iOS).
  // Poll/sync render ko yahin roko; messages drawChatMessages se update hote hain.
  if (chatOpen && document.activeElement?.id === 'chat-input'
    && document.getElementById('chat-input')) { syncChatViewport(); return; }
  document.body.classList.toggle('chat-mode', chatOpen);
  if (!chatOpen) {
    chatComposerFocused = false;
    document.body.classList.remove('chat-keyboard');
  }
  syncChatViewport();
  let body = '';
  if (isChatSurface() && safeChatLocked()) body = viewSafeChatLock();
  else if (state.tab === 'lists') body = viewLists();
  else if (state.tab === 'list' && state.list) body = viewList();
  else if (state.tab === 'friends') body = viewFriends();
  else if (state.tab === 'dm') body = viewDm();
  else if (state.tab === 'payments') body = viewPayments();
  else if (state.tab === 'cashbook') body = viewCashbook();
  else if (state.tab === 'activity') body = viewActivity();
  else if (state.tab === 'admin' && state.me.is_admin) body = viewAdmin();
  else if (state.tab === 'account') body = viewAccount();
  const on = (t) => (state.tab === t || (t === 'lists' && state.tab === 'list') || (t === 'friends' && state.tab === 'dm') || (t === 'account' && (state.tab === 'admin' || state.tab === 'activity' || state.tab === 'payments')) ? 'on' : '');
  // ONE Add button only: the centre + is context-aware (see nav-plus below).
  // Inside a list, only the small scan button floats — no duplicate Add.
  const navIcon = (paths) => `<svg class="navsvg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
  const NAV_ICONS = {
    lists: navIcon('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>'),
    friends: navIcon('<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8.5 10.5h.01M12.5 10.5h.01M16.5 10.5h.01"/>'),
    cashbook: navIcon('<path d="M5 3h14v18H5z"/><path d="M8 7h8M8 11h8M8 15h5"/>'),
    account: navIcon('<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'),
    plus: navIcon('<path d="M12 5v14M5 12h14"/>'),
    camera: navIcon('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h1.2l1.5-2h7.6l1.5 2h1.2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.4"/>'),
  };
  const navItem = (tab, label, badge = 0, badgeLabel = 'pending request') => `
      <button class="navitem ${on(tab)}" data-nav="${tab}"${on(tab) ? ' aria-current="page"' : ''} aria-label="${label}${badge ? `, ${badge} ${badgeLabel}${badge === 1 ? '' : 's'}` : ''}">
        <span class="navicon">${NAV_ICONS[tab]}${badge ? `<span class="navbadge">${badge > 9 ? '9+' : badge}</span>` : ''}</span>
        <span class="navlabel">${label}</span>
      </button>`;
  const addBar = (state.tab === 'list' && state.list && state.listTab === 'entries') ? `
    <div class="addbar">
      <button class="scanbtn" id="scan-btn" aria-label="Scan bill" title="Scan bill">${NAV_ICONS.camera}</button>
    </div>` : '';
  const plusContext = (state.tab === 'list' && state.list)
    ? { label: 'Expense', title: 'Add expense to this list' }
    : state.tab === 'friends'
      ? { label: 'Friend', title: 'Add a friend by username' }
      : state.tab === 'cashbook'
        ? (state.cashbook ? { label: 'Entry', title: 'Add cash entry' } : { label: 'Book', title: 'Create a new cash book' })
        : { label: 'List', title: 'Create a new list' };
  const offlineBar = !isOnline()
    ? '<div class="offlinebar">📴 Offline — entries will sync when internet returns</div>' : '';
  const pendingBar = state.pending.length
    ? `<button class="pendingbar" id="pending-bar">⏳ ${state.pending.length} ${state.pending.length === 1 ? 'entry' : 'entries'} waiting to sync${state.pending.some((x) => x.status === 'error') ? ' · tap to see' : ' · Sync now'}</button>` : '';
  const updateBar = state.updateVersion
    ? `<div class="updatebar"><span>✨ New version available</span>${refreshButtonHtml('', 'update-refresh-btn')}</div>` : '';
  const html = `<div class="wrap">${offlineBar}${updateBar}${pendingBar}${body}</div>${addBar}
    <nav class="bottombar floating-nav" aria-label="Primary">${navItem('lists', 'Splits', chatUnreadTotal(), 'unread message')}${navItem('friends', 'Safe Chat', (state.friends?.incoming?.length || 0) + dmUnreadTotal(), 'unread message or request')}
      <button class="plus" id="nav-plus" aria-label="${plusContext.title}" title="${plusContext.title}">
        <span class="pluscircle">${NAV_ICONS.plus}</span><span class="pluslabel">${plusContext.label}</span>
      </button>${navItem('cashbook', 'Cashbook', cashbookUnread(), 'unread message')}${navItem('account', 'Settings')}
    </nav>`;
  // Wahi screen dobara render ho to poora DOM todna/focus khona band.
  if (html === lastRenderedHtml && $app.firstElementChild && !$app.querySelector('.auth-wrap')) { persistRouteOnRender(); return; }
  const previousScroll = appScrollY();
  lastRenderedHtml = html;
  $app.innerHTML = html;
  if (previousScroll > 0) scrollAppTo(previousScroll); // same-screen render par jagah na hile; navigation persistRouteOnRender top karega
  $app.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => {
    state.tab = b.dataset.nav; if (state.tab === 'account') state.accountView = '';
    if (state.tab !== 'friends') relockSafeChat();
    render(); // instant from cache, refresh behind it
    const refresh = state.tab === 'lists' ? (isGetCacheFresh('/api/lists') ? null : loadLists())
      : state.tab === 'friends' ? (safeChatLocked() || isGetCacheFresh('/api/friends') ? null : loadFriends())
      : state.tab === 'cashbook' ? (state.cashbooks ? null : loadCashbooks())
      : state.tab === 'activity' ? (isGetCacheFresh('/api/activity') ? null : loadActivity())
      : state.tab === 'payments' ? refreshAllLists()
      : state.tab === 'admin' && !state.admin ? loadAdminAccounts() : null;
    if (refresh) refresh.then(() => { if (state.tab === b.dataset.nav) render(); }).catch(() => {});
  });
  scheduleChatPolling();
  document.getElementById('nav-plus').onclick = () => {
    // Context-aware single + : in a list = add expense, Friends = add
    // friend (focus username search), everywhere else = new list.
    if (state.tab === 'cashbook') { if (state.cashbook) openCashEntrySheet('in'); else openNewCashbookSheet(); }
    else if (state.tab === 'list' && state.list) openEntrySheet();
    else if (state.tab === 'friends') {
      const q = document.getElementById('friend-q');
      if (q) { q.focus(); q.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      toast('Type your friend\'s exact username');
    } else createList();
  };
  const pb = document.getElementById('pending-bar');
  if (pb) pb.onclick = () => { if (isOnline() && !state.pending.some((x) => x.status === 'error')) syncPending(true); else openPendingSheet(); };
  $app.querySelectorAll('.refresh-app-btn, #update-refresh-btn').forEach((btn) => {
    btn.onclick = () => fullAppRefresh();
  });
  persistRouteOnRender();
  bindView();
}

async function createList() {
  if (!requireOnline('Creating a list')) return;
  // Proper in-app bottom sheet (browser wala bekar popup gaya).
  if (!state.friends) loadFriends().then(() => { if (document.getElementById('nl-name')) drawFriends(); }).catch(() => {});
  let icon = '🧾', color = '#2563eb';
  const chosen = new Set();
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">New list</div><span></span></div>
    <div class="nl-preview nl-preview-card"><span class="listbadge big" id="nl-badge">${icon}</span>
      <span class="nl-preview-main">
        <input id="nl-name" placeholder="List name — e.g. Manali Trip" maxlength="80"
          autocomplete="off" enterkeyhint="done" aria-label="List name">
        <small class="nl-preview-meta" id="nl-preview-meta">Only you for now · invite by link later</small>
      </span></div>
    <label>Icon</label>
    <div class="pickrow" id="nl-icons">
      ${LIST_ICONS.map((i) => `<button type="button" class="pick ${i === icon ? 'on' : ''}" data-icon="${i}" aria-label="Icon ${i}">${i}</button>`).join('')}
    </div>
    <label>Colour</label>
    <div class="pickrow" id="nl-colors">
      ${LIST_COLORS.map((c) => `<button type="button" class="pick swatch ${c === color ? 'on' : ''}" data-color="${c}"
        style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}
    </div>
    <label>Add friends (optional)</label>
    <div id="nl-friends"></div>
    <div style="height:12px"></div>
    <button class="btn" id="nl-create" style="width:100%" disabled>Create list</button>
    <div style="height:8px"></div>
    <button class="btn ghost" id="nl-cancel" style="width:100%">Cancel</button>`);
  const nameInput = document.getElementById('nl-name');
  const createBtn = document.getElementById('nl-create');
  const badge = document.getElementById('nl-badge');
  const syncBadge = () => {
    badge.textContent = icon;
    badge.style.background = color + '1f';
    badge.style.borderColor = color + '55';
  };
  syncBadge();
  const syncPreviewMeta = () => {
    const meta = document.getElementById('nl-preview-meta');
    if (!meta) return;
    meta.textContent = chosen.size
      ? `${chosen.size} friend${chosen.size > 1 ? 's' : ''} selected · they join at once`
      : 'Only you for now · invite by link later';
  };
  function drawFriends() {
    const box = document.getElementById('nl-friends');
    if (!box) return;
    const friends = state.friends?.friends || [];
    box.innerHTML = friends.length
      ? `<div class="friendchips nl-friendchips">${friends.map((u) => `
          <button type="button" class="friendchip nl-friendchip ${chosen.has(u.id) ? 'on' : ''}" data-friend="${u.id}" aria-pressed="${chosen.has(u.id)}">
            ${avatar(u.name)}<span class="nl-friend-name">${esc(u.name)}</span><span class="nl-friend-tick" aria-hidden="true">${chosen.has(u.id) ? '✓' : ''}</span></button>`).join('')}
        </div><p class="muted">Chosen friends join at once and see the list in their Lists. You can also invite by link later.</p>`
      : '<p class="muted">No friends yet — create the list and invite people with the link, or add friends from the Friends tab.</p>';
    box.querySelectorAll('[data-friend]').forEach((b) => b.onclick = () => {
      if (chosen.has(b.dataset.friend)) chosen.delete(b.dataset.friend);
      else chosen.add(b.dataset.friend);
      drawFriends();
    });
    syncPreviewMeta();
  }
  drawFriends();
  nameInput.oninput = () => { createBtn.disabled = nameInput.value.trim().length < 2; syncPreviewMeta(); };
  nameInput.onkeydown = (e) => { if (e.key === 'Enter' && !createBtn.disabled) createBtn.click(); };
  document.querySelectorAll('#nl-icons [data-icon]').forEach((b) => b.onclick = () => {
    icon = b.dataset.icon;
    document.querySelectorAll('#nl-icons .pick').forEach((x) => x.classList.toggle('on', x === b));
    syncBadge();
  });
  document.querySelectorAll('#nl-colors [data-color]').forEach((b) => b.onclick = () => {
    color = b.dataset.color;
    document.querySelectorAll('#nl-colors .pick').forEach((x) => x.classList.toggle('on', x === b));
    syncBadge();
  });
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('nl-cancel').onclick = closeSheet;
  createBtn.onclick = async () => {
    createBtn.disabled = true;
    createBtn.textContent = 'Creating…';
    try {
      const { list } = await api('/api/lists', {
        method: 'POST',
        body: { name: nameInput.value.trim(), icon, color, friend_ids: [...chosen] },
      });
      closeSheet();
      await loadLists().catch(() => {});
      await openList(list.id); render();
      toast(chosen.size ? `List created with ${chosen.size} friend${chosen.size > 1 ? 's' : ''} ✓`
        : 'List created. Invite people with the link.');
    } catch (e) {
      toast(e.message);
      createBtn.disabled = nameInput.value.trim().length < 2;
      createBtn.textContent = 'Create list';
    }
  };
  setTimeout(() => nameInput.focus(), 80);
}

async function refreshAllLists() {
  await loadLists();
  state.allDetails = await Promise.all(state.lists.map((l) => api(`/api/lists/${l.id}`)));
  for (const d of state.allDetails) state.listCache[d.list.id] = d;
  saveSnapshot();
}

function viewLists() {
  const lists = mergedLists();
  const totalNet = lists.reduce((sum, l) => sum + l.my_net_paise, 0);
  const totalSpent = lists.reduce((sum, l) => sum + (l.total_spent_paise || 0), 0);
  const summaryLabel = totalNet === 0 ? 'All settled ✓' : (totalNet > 0 ? 'You are owed' : 'You owe');
  return `
    <div class="stickyhead home-sticky"><div class="topline home-topline">
      <span class="avatar home-avatar" aria-hidden="true">${esc(nameInitials(state.me.name))}</span>
      <span class="hello ${greetingClass(state.me.name)}">Hello, ${esc(greetingName(state.me.name))}</span>
      ${refreshButtonHtml()}
    </div></div>
    <section class="home-summary ${totalNet < 0 ? 'owe' : totalNet > 0 ? 'owed' : 'settled'}" aria-label="Overall balance">
      <span class="home-summary-label">Overall balance</span>
      <strong>${summaryLabel}${totalNet === 0 ? '' : ' ' + rs(totalNet)}</strong>
      <span>${lists.length} ${lists.length === 1 ? 'list' : 'lists'} · Total spent ${rs(totalSpent)}</span>
    </section>
    ${lists.length ? lists.map((l) => `
      <div class="card listdetail home-list-card" data-open-list="${l.id}" role="button" tabindex="0" aria-label="Open ${esc(l.name)}">
        <div class="home-list-top">
          ${listBadge(l, 'home-list-badge')}
          <span class="home-list-main">
            <span class="name">${esc(l.name)}</span>
            <span class="home-members">
              <span class="avatars">${(l.member_names || []).slice(0, 4).map((n) => avatar(n)).join('')}${l.member_count > 4 ? `<span class="avatar more">+${l.member_count - 4}</span>` : ''}</span>
              <span>${l.member_count} ${l.member_count === 1 ? 'person' : 'people'}</span>
            </span>
          </span>
          ${l.my_net_paise === 0
            ? '<span class="settled-badge">Settled ✓</span>'
            : `<span class="home-list-balance ${balClass(l.my_net_paise)}"><small>${l.my_net_paise > 0 ? 'You are owed' : 'You owe'}</small><b>${rs(l.my_net_paise)}</b></span>`}
        </div>
        ${l.chat_last_message ? `<button type="button" class="home-chat-line" data-open-chat="${l.id}" aria-label="Open chat in ${esc(l.name)}${l.chat_unread_count ? `, ${l.chat_unread_count} unread` : ''}">
          <span class="home-chat-ic" aria-hidden="true">💬</span>
          <span class="home-chat-text">${safeChatLocked() ? '<b>🔒 Safe Chat locked</b>' : `<b>${esc(l.chat_last_message.sender_id === state.me.id ? 'You' : displayFirstName(l.chat_last_message.sender_name || 'Someone'))}:</b> ${esc(l.chat_last_message.body)}`}</span>
          <span class="home-chat-time">${esc(window.TKActivity ? window.TKActivity.relativeTime(l.chat_last_message.created_at) : '')}</span>
          ${chatBadgeHtml(l.chat_unread_count)}
        </button>` : ''}
        <div class="home-list-stats">
          <span>Total <b>${rs(l.total_spent_paise)}</b></span>
          <span>Spent by you <b>${rs(l.spent_by_me_paise || 0)}</b></span>
          <span>${l.entry_count || 0} entries${l.pending_count ? ` · ⏳ ${l.pending_count} waiting` : ''}</span>
        </div>
      </div>`).join('')
      : emptyState('🧾', 'No lists yet', 'Create your first list for a trip, home or friends, then invite people with a link.',
          '<button type="button" class="btn empty-state-cta" onclick="createList()">Create a list</button>')}
    ${lists.length ? `<button type="button" class="home-new-list" onclick="createList()">
      <span class="home-new-plus" aria-hidden="true">+</span>
      <span><b>New list</b><small>Trip, home or friends — start a shared list</small></span>
    </button>` : ''}`;
}

function memberName(id) {
  return state.list?.members.find((m) => m.id === id)?.name || '?';
}

function emptyState(icon, title, line, cta = '') {
  return `<div class="card empty-state"><div class="empty-state-ic" aria-hidden="true">${icon}</div>
    <b>${title}</b><p class="muted">${line}</p>${cta}</div>`;
}

function avatar(name) {
  const initials = nameInitials(name);
  return `<span class="avatar" title="${esc(name)}">${esc(initials)}</span>`;
}

function viewList() {
  const d = mergedListDetail(state.list);
  const myNet = d.balances.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const total = d.entries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount_paise, 0);
  const pendingMine = d.settlements.filter((s) => s.status === 'paid' && s.to_id === state.me.id);
  const sub = { balance: 'Settle up', insights: 'Insights', history: 'History', search: 'Search', chat: 'Chat' }[state.listTab];
  let inner = '';
  if (state.listTab === 'entries') inner = viewEntries(d, false);
  else if (state.listTab === 'search') inner = viewEntries(d, true);
  else if (state.listTab === 'balance') inner = viewBalance(d);
  else if (state.listTab === 'insights') inner = viewInsights(d);
  else if (state.listTab === 'history') inner = viewHistory(d);
  else if (state.listTab === 'chat') inner = viewChat(d);
  const menu = state.menuOpen ? `
    <div class="menu" id="overflow-menu">
      <button data-menu="invite">🔗 Invite link / QR</button>
      <button data-menu="insights">📊 Insights</button>
      <button data-menu="history">🕘 History</button>
      <button data-menu="pdf">📄 PDF report</button>
      <button data-menu="members">👥 Members · add friend (${d.members.length})</button>
      ${d.list.owner_id === state.me.id
        ? '<button data-menu="delete" class="danger-item">🗑️ Delete list</button>'
        : '<button data-menu="leave" class="danger-item">🚪 Leave list</button>'}
    </div>` : '';
  if (state.listTab === 'chat') {
    return `
    <div class="stickyhead list-sticky chat-sticky"><div class="topline settle-topline">
      <button class="iconcircle" id="back-entries" aria-label="Back to expenses">←</button>
      <span class="chat-title list-chat-title"><b>Chat</b><span class="chat-list-name">${esc(d.list.name)}</span></span>
      <span class="chat-member-count">${d.members.length} ${d.members.length === 1 ? 'member' : 'members'}</span>
    </div></div>
    ${inner}`;
  }
  if (state.listTab === 'balance') {
    return `
    <div class="stickyhead list-sticky settle-sticky"><div class="topline settle-topline">
      <button class="iconcircle" id="back-entries" aria-label="Back to expenses">←</button>
      <span class="settle-title"><b>Settle up</b><span aria-hidden="true">·</span><span class="settle-list-name">${esc(d.list.name)}</span></span>
      ${refreshButtonHtml()}
    </div></div>
    ${inner}`;
  }
  return `
    <div class="stickyhead list-sticky"><div class="topline listtop">
      <button class="iconcircle" id="back-lists" aria-label="Back to lists">←</button>
      ${listBadge(d.list)}<span class="hello grow">${esc(d.list.name)}</span>
      <span class="avatars">${d.members.slice(0, 4).map((m) => avatar(m.name)).join('')}${d.members.length > 4 ? `<span class="avatar more">+${d.members.length - 4}</span>` : ''}</span>
      <button class="iconcircle" id="menu-btn" aria-label="More options">⋯</button>
    </div>
    ${menu}
    ${state.listTab === 'search' ? `<div class="topline search-topline">
      <button class="iconcircle" id="back-entries" aria-label="Back to expenses">←</button>
      <span class="search-title"><b>Search</b><span aria-hidden="true">·</span><span class="search-list-name">${esc(d.list.name)}</span></span>
      ${refreshButtonHtml()}
    </div>` : sub ? `<div class="subhead"><button class="chipbtn ghost" id="back-entries">← Expenses</button><b>${sub}</b>${refreshButtonHtml('refresh-right')}</div>` : `
    <div class="balanceline">
      <span class="balanceline-text"><span class="${balClass(myNet)}">${myNet === 0 ? 'Settled up ✓' : (myNet > 0 ? 'You are owed ' + rs(myNet) : 'You owe ' + rs(myNet))}</span><span class="muted"> · total spent ${rs(total)}</span></span>
      ${refreshButtonHtml()}
    </div>
    ${pendingMine.length ? `<div class="note compact-note">💸 ${pendingMine.length} payment(s) waiting for your confirmation — tap <b>Settle up</b>.</div>` : ''}
    <div class="mainbtns mainbtns-4">
      <button class="btn secondary" id="search-btn">🔍 Search</button>
      <button class="btn" id="settle-btn">Settle up</button>
      <button class="btn secondary chat-open-btn" id="chat-btn">💬 Chat${chatBadgeHtml(chatSummaryForList(d.list.id).unread_count, 'inline')}</button>
      <button class="btn secondary category-filter-btn ${state.categoryFilter ? 'active' : ''}" id="category-filter-btn" aria-haspopup="dialog">${state.categoryFilter ? `${CAT_ICON[state.categoryFilter] || '🧾'} ${esc(CAT_LABEL[state.categoryFilter] || state.categoryFilter)}` : 'Category'} <span aria-hidden="true">▾</span></button>
    </div>
    ${state.categoryFilter ? (() => { const st = window.TKCategoryFilter?.categoryStats(d.entries).find((x) => x.category === state.categoryFilter); return `<div class="filter-chip-row"><button type="button" class="filter-chip" id="clear-category-filter">${CAT_ICON[state.categoryFilter] || '🧾'} ${esc(CAT_LABEL[state.categoryFilter] || state.categoryFilter)}${st ? ` · ${st.count} · ${rs(st.total_paise)}` : ''} <b>✕ Clear</b></button></div>`; })() : ''}
`}</div>
    ${inner}`;
}

function dateGroupLabel(dateStr) {
  const todayStr = today();
  const y = new Date(); y.setDate(y.getDate() - 1);
  const yStr = y.toISOString().slice(0, 10);
  if (dateStr === todayStr) return 'Today';
  if (dateStr === yStr) return 'Yesterday';
  return fmtDate(dateStr);
}

function entryRow(e) {
  const myShare = e.splits.find((s) => s.member_id === state.me.id)?.amount_paise || 0;
  const mine = e.payer_id === state.me.id
    ? (e.type === 'income' ? -(e.amount_paise - myShare) : e.amount_paise - myShare)
    : (e.type === 'income' ? myShare : -myShare);
  const who = e.payer_id === state.me.id ? 'You' : memberName(e.payer_id);
  const right = mine > 0 ? `<div class="mine pos">you lent</div><div class="pos">${rs(mine)}</div>`
    : mine < 0 ? `<div class="mine neg">you borrowed</div><div class="neg">${rs(mine)}</div>`
    : '<div class="zero">settled</div>';
  const photoIcon = (e.has_photo || e.photo_data_url)
    ? '<span class="entry-photo-icon" role="img" aria-label="Receipt photo attached" title="Receipt photo attached"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m5 17 4.5-4.5 3 3L16 12l3 3"/></svg></span>'
    : '';
  return `<div class="entry" data-entry="${e.id}">
    <div class="ic">${CAT_ICON[e.category] || '🧾'}</div>
    <div class="grow"><div class="descrow"><div class="desc">${esc(e.description)}</div>${photoIcon}</div>
    <div class="muted">${esc(who)} ${e.type === 'income' ? 'received' : 'paid'} ${rs(e.amount_paise)}${e.type !== 'expense' ? ' · ' + e.type : ''}${e.pending ? ' · <span class="pendingbadge">⏳ Waiting to sync</span>' : ''}</div></div>
    <div class="amt">${right}</div>
  </div>`;
}


function openCategoryFilterPicker() {
  if (!state.list) return;
  const d = mergedListDetail(state.list);
  const stats = window.TKCategoryFilter ? window.TKCategoryFilter.categoryStats(d.entries) : [];
  const allCount = d.entries.length;
  const allTotal = d.entries.reduce((sum, e) => sum + Math.abs(e.amount_paise || 0), 0);
  document.getElementById('category-filter-picker')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'category-filter-picker';
  wrap.className = 'category-picker';
  const filterRow = (value, icon, label, count, total, tone) => {
    const selected = state.categoryFilter === value;
    return `<button type="button" class="category-filter-row ${selected ? 'selected' : ''}" data-filter-category="${esc(value)}" aria-pressed="${selected}">
        <span class="cat-filter-ic" style="background:${tone}22" aria-hidden="true">${icon}</span>
        <span class="cat-filter-main"><b>${esc(label)}</b><small>${count} ${count === 1 ? 'entry' : 'entries'}</small></span>
        <span class="cat-filter-amt">${rs(total)}</span>
        <span class="cat-filter-tick" aria-hidden="true">${selected ? '✓' : ''}</span></button>`;
  };
  wrap.innerHTML = `<div class="category-picker-panel category-filter-panel" role="dialog" aria-modal="true" aria-label="Filter by category">
    <div class="category-picker-head"><span class="cat-filter-head-main"><b>Filter by category</b><small class="muted">Only that category's entries will show</small></span>
      <button type="button" class="round" id="category-filter-x" aria-label="Close category filter">✕</button></div>
    <div class="category-filter-list">
      ${filterRow('', '🧾', 'All categories', allCount, allTotal, CAT_TONE.other)}
      ${stats.map((st) => filterRow(st.category, CAT_ICON[st.category] || '🧾',
        CAT_LABEL[st.category] || st.category, st.count, st.total_paise,
        CAT_TONE[st.category] || CAT_TONE.other)).join('')}
    </div></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('#category-filter-x').onclick = close;
  wrap.querySelectorAll('[data-filter-category]').forEach((btn) => {
    btn.onclick = () => {
      state.categoryFilter = btn.dataset.filterCategory || '';
      state.searchCat = state.categoryFilter;
      close(); render();
    };
  });
}

function viewEntries(d, showSearch) {
  const q = showSearch ? (state.searchQ || '').toLowerCase() : '';
  const cat = state.categoryFilter || (showSearch ? (state.searchCat || '') : '');
  const entries = [...d.entries]
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at || 0) - (a.created_at || 0) || String(b.id).localeCompare(String(a.id)))
    .filter((e) => (!q || e.description.toLowerCase().includes(q)) && (!cat || (e.category || 'other') === cat));
  const groups = [];
  for (const e of entries) {
    const label = dateGroupLabel(e.entry_date);
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(e);
  }
  const presentCats = [...new Set(d.entries.map((e) => e.category || 'other'))]
    .filter((k) => CAT_LABEL[k]);
  if (cat && CAT_LABEL[cat] && !presentCats.includes(cat)) presentCats.unshift(cat);
  const resultTotal = entries.filter((e) => e.type === 'expense')
    .reduce((sum, e) => sum + e.amount_paise, 0);
  const searchHead = showSearch ? `
    <div class="search-box">
      <span class="search-box-ic" aria-hidden="true">🔍</span>
      <input id="search" placeholder="Search expenses…" value="${esc(state.searchQ || '')}" aria-label="Search expenses">
      ${state.searchQ ? '<button type="button" class="search-clear" id="search-clear" aria-label="Clear search">✕</button>' : ''}
    </div>
    <div class="search-chips" id="search-cat" role="group" aria-label="Filter by category">
      <button type="button" class="search-chip ${!cat ? 'on' : ''}" data-search-cat="" aria-pressed="${!cat}">All</button>
      ${presentCats.map((k) => `<button type="button" class="search-chip ${cat === k ? 'on' : ''}" data-search-cat="${k}" aria-pressed="${cat === k}">${CAT_ICON[k] || '🧾'} ${esc(CAT_LABEL[k])}</button>`).join('')}
    </div>
    <div class="search-result-line"><span><b>${entries.length}</b> ${entries.length === 1 ? 'result' : 'results'}</span><span>Total <b>${rs(resultTotal)}</b></span></div>` : '';
  const empty = (showSearch || cat)
    ? emptyState('🔍', 'No expenses match', 'Try a different word or category.',
        '<button type="button" class="btn empty-state-cta" data-clear-search-filter>Clear search &amp; filter</button>')
    : emptyState('🧾', 'No expenses yet', 'Add your first expense, or scan a bill with the camera below.',
        '<button type="button" class="btn empty-state-cta" id="empty-add-expense">Add expense</button>');
  return `
    ${searchHead}
    ${entries.length ? groups.map((g) => `
      <div class="datehead day-head"><span>${g.label}</span><span class="day-total">${rs(g.items.filter((e) => e.type === 'expense').reduce((sum, e) => sum + e.amount_paise, 0))}</span></div>
      <div class="card entriescard">${g.items.map(entryRow).join('')}</div>`).join('')
      : empty}`;
}

// ---------- Balances / Settle (v1.10.3) ----------
// Hero summary, avatar settlement cards, sahi UPI button context, member
// balance bars. Amount hamesha nowrap + tabular — beech se kabhi nahi
// tutta. Settle/UPI QR/part-payment/confirm logic bilkul purani hi hai,
// sirf presentation aur button conditions nayi hain. Helpers
// public/balances.js me hain (tests wahi chalate hain).
function balPerson(d, id) {
  const m = d.members.find((x) => x.id === id);
  const name = m?.name || '?';
  const isYou = id === state.me.id;
  return `<span class="bal-person" title="${esc(name)}">${avatar(name)}<span class="bal-person-text"><b>${isYou ? 'You' : esc(name)}</b></span></span>`;
}
function balAmount(paise, cls = '') {
  const size = window.TKBalances.amountSizeClass(paise);
  return `<span class="bal-amt ${cls} ${size}">${rs(paise)}</span>`;
}

const DONUT_COLORS = ['#1769c2','#f97316','#16a34a','#9333ea','#dc2626','#0891b2','#ca8a04','#db2777','#4f46e5','#65a30d','#0d9488','#b45309','#7c3aed','#be123c','#0369a1','#a16207'];
function donutChart({ title, centerLabel, centerValue, items, emptyText }) {
  const B = window.TKBalances;
  const segs = B.donutSegments(items.map((x) => x.value));
  const total = items.reduce((sum, x) => sum + Math.max(0, x.value), 0);
  const circles = total ? items.map((item, i) => {
    const seg = segs[i];
    if (!seg.percent) return '';
    const visible = items.filter((x) => x.value > 0).length > 1 ? Math.max(0, seg.percent - 0.8) : seg.percent;
    return `<circle class="donut-seg" cx="21" cy="21" r="15.9155" fill="none" stroke="${item.color}" stroke-width="5.2" stroke-dasharray="${visible} ${100 - visible}" stroke-dashoffset="${25 - seg.start}"><title>${esc(item.label)}: ${rs(item.value)} (${seg.percent.toFixed(1)}%)</title></circle>`;
  }).join('') : '<circle class="donut-seg donut-empty" cx="21" cy="21" r="15.9155" fill="none" stroke-width="5.2"></circle>';
  const legend = items.length ? items.map((item, i) => {
    const inner = `<span class="donut-dot" style="background:${item.color}"></span>
      <span class="donut-legend-main"><b>${esc(item.label)}</b>${item.sub ? `<span class="${item.tone || 'muted'}">${esc(item.sub)}</span>` : ''}</span>
      <span class="donut-legend-amt"><b>${rs(item.value)}</b><span>${segs[i].percent.toFixed(1)}%</span></span>`;
    return item.category
      ? `<button type="button" class="donut-legend-row donut-legend-btn" data-category-donut="${esc(item.category)}" aria-label="Show ${esc(item.label)} expenses, ${rs(item.value)}, ${segs[i].percent.toFixed(1)} percent">${inner}</button>`
      : `<div class="donut-legend-row">${inner}</div>`;
  }).join('') : `<p class="muted donut-empty-text">${esc(emptyText)}</p>`;
  const aria = items.length
    ? `${title}: ` + items.map((item, i) => `${item.label} ${item.sub || ''} ${rs(item.value)}, ${segs[i].percent.toFixed(1)} percent`).join('; ')
    : `${title}: ${emptyText}`;
  return `<div class="card donut-card">
    <div class="donut-wrap">
      <div class="donut-chart" role="img" aria-label="${esc(aria)}">
        <svg viewBox="0 0 42 42" aria-hidden="true"><circle class="donut-track" cx="21" cy="21" r="15.9155" fill="none" stroke-width="5.2"></circle>${circles}</svg>
        <div class="donut-center"><span>${esc(centerLabel)}</span><b>${esc(centerValue)}</b></div>
      </div>
      <div class="donut-legend">${legend}</div>
    </div>
  </div>`;
}

function paymentUpiStatus(d, p) {
  const receiver = d.members.find((m) => m.id === p.to_id);
  const receiverName = p.to_id === state.me.id ? 'Your' : `${displayFirstName(receiver?.name || 'Receiver')}'s`;
  const upiId = p.to_id === state.me.id ? state.me.upi_id : receiver?.upi_id;
  return window.TKBalances.validUpiId(upiId)
    ? `UPI ID added · ${upiId}`
    : `${receiverName} UPI ID not added yet`;
}
function settlementPaymentCard(d, p, pendingPaise = 0, { showList = false } = {}) {
  const B = window.TKBalances;
  const toM = d.members.find((m) => m.id === p.to_id);
  const action = B.settlementAction({
    payment: p, meId: state.me.id,
    receiverUpiId: toM?.upi_id, viewerUpiId: state.me.upi_id, pendingPaise,
  });
  const mineCls = p.from_id === state.me.id ? 'neg' : p.to_id === state.me.id ? 'pos' : 'zero';
  const word = p.from_id === state.me.id ? 'you pay' : p.to_id === state.me.id ? 'you receive' : 'between them';
  const firstName = esc(displayFirstName(toM?.name || 'They'));
  const fromM = d.members.find((m) => m.id === p.from_id);
  const receiverMobile = window.TKBalances.normalizeMobileNumber(toM?.mobile_number);
  const payerMobile = window.TKBalances.normalizeMobileNumber(fromM?.mobile_number);
  const key = `${d.list.id}|${p.from_id}|${p.to_id}|${p.amount_paise}`;
  let actionHtml = '';
  if (action.kind === 'pay-upi') {
    actionHtml = `<span class="bal-note muted">Scan QR or open your UPI app — amount stays exact.</span>
      <span class="bal-btns"><button class="btn bal-btn pay-cta" data-pay="${key}">Pay by UPI</button>
      <button class="btn ghost bal-btn" data-copy-amount="${p.amount_paise}">Copy amount</button>
      <button class="btn ghost bal-btn" data-pay="${key}">Mark paid another way</button></span>`;
  } else if (action.kind === 'ask-upi') {
    actionHtml = `<span class="bal-note muted"><b>${firstName}</b> ${action.message}, so no QR can be made yet.</span>
      <span class="bal-btns">
        <button class="btn secondary bal-btn" data-remind-upi="${key}">${receiverMobile ? 'Ask on WhatsApp' : 'Remind / Ask UPI'}</button>
        <button class="btn ghost bal-btn" data-copy-amount="${p.amount_paise}">Copy amount</button>
        <button class="btn ghost bal-btn" data-pay="${key}">Mark paid another way</button>
      </span>`;
  } else if (action.kind === 'show-qr') {
    actionHtml = `<span class="bal-note muted">Show your QR — they scan and pay the exact amount.</span>
      <span class="bal-btns"><button class="btn bal-btn pay-cta" data-show-qr="${key}">Show QR</button>
      ${payerMobile ? `<button class="btn secondary bal-btn" data-whatsapp-remind="${key}">WhatsApp reminder</button>` : ''}
      <button class="btn ghost bal-btn" data-copy-amount="${p.amount_paise}">Copy amount</button></span>`;
  } else if (action.kind === 'add-upi') {
    actionHtml = `<span class="bal-note muted">${action.message}</span>
      <span class="bal-btns"><button class="btn bal-btn pay-cta" data-add-upi="1">Add your UPI ID</button>
      ${payerMobile ? `<button class="btn secondary bal-btn" data-whatsapp-remind="${key}">WhatsApp reminder</button>` : ''}
      <button class="btn ghost bal-btn" data-copy-amount="${p.amount_paise}">Copy amount</button></span>`;
  } else if (action.kind === 'waiting') {
    actionHtml = `<span class="bal-note muted">${action.message}</span>
      <span class="bal-btns"><button class="btn secondary bal-btn" disabled>${action.label}</button>
      ${p.from_id === state.me.id && receiverMobile ? `<button class="btn secondary bal-btn" data-whatsapp-remind="${key}">WhatsApp reminder</button>` : ''}
      <button class="btn ghost bal-btn" data-copy-amount="${p.amount_paise}">Copy amount</button></span>`;
  }
  const meta = showList
    ? `<div class="pay-meta"><span>List: <b>${esc(d.list.name)}</b></span><span aria-hidden="true">·</span><span>${esc(paymentUpiStatus(d, p))}</span></div>`
    : '';
  return `<div class="card bal-card payment-full-card${action.thirdParty ? ' third' : ''}">
    <div class="bal-flow bal-flow-compact"><div class="bal-people">${balPerson(d, p.from_id)}<span class="bal-arrow">→</span>${balPerson(d, p.to_id)}</div>
      <div class="bal-amt-wrap">${balAmount(p.amount_paise, mineCls)}<span class="bal-word">${word}</span></div></div>
    ${meta}
    ${pendingPaise ? `<div class="bal-status"><span class="bal-pill wait">⏳ ${rs(pendingPaise)} pending confirmation</span></div>` : ''}
    ${actionHtml ? `<div class="bal-actions">${actionHtml}</div>` : ''}
  </div>`;
}
function pendingSettlementCard(d, s, { showList = false } = {}) {
  const mine = s.to_id === state.me.id ? 'pos' : s.from_id === state.me.id ? 'neg' : '';
  const word = s.to_id === state.me.id ? 'you receive' : s.from_id === state.me.id ? 'you paid' : 'between them';
  const receiver = d.members.find((m) => m.id === s.to_id);
  const marked = s.created_at ? `Marked paid ${fmtDateTime(s.created_at)}` : 'Marked paid';
  const meta = showList
    ? `<div class="pay-meta"><span>List: <b>${esc(d.list.name)}</b></span><span aria-hidden="true">·</span><span>${esc(marked)}</span><span aria-hidden="true">·</span><span>${esc(paymentUpiStatus(d, s))}</span></div>`
    : '';
  return `<div class="card bal-card pending payment-full-card${s.to_id === state.me.id ? ' confirm-card' : ''}">
    <div class="bal-flow bal-flow-compact"><div class="bal-people">${balPerson(d, s.from_id)}<span class="bal-arrow">→</span>${balPerson(d, s.to_id)}</div>
      <div class="bal-amt-wrap">${balAmount(s.amount_paise, mine)}<span class="bal-word">${word}</span></div></div>
    ${meta}
    <div class="bal-actions">
      <span class="bal-pill wait">⏳ Pending confirmation</span>
      ${s.to_id === state.me.id ? `<span class="bal-btns">
        <button class="btn bal-btn" data-confirm="${d.list.id}|${s.id}">Received ✓</button>
        <button class="btn danger bal-btn" data-reject="${d.list.id}|${s.id}">Not received</button>
        <button class="btn ghost bal-btn" data-copy-amount="${s.amount_paise}">Copy amount</button></span>`
        : `<span class="muted bal-note">${s.from_id === state.me.id
          ? `Waiting for ${esc(displayFirstName(receiver?.name || 'the receiver'))} to confirm receipt.`
          : 'Waiting for the receiver to confirm.'}</span>
          <span class="bal-btns">${s.from_id === state.me.id && window.TKBalances.normalizeMobileNumber(receiver?.mobile_number) ? `<button class="btn secondary bal-btn" data-whatsapp-remind="${d.list.id}|${s.from_id}|${s.to_id}|${s.amount_paise}">WhatsApp reminder</button>` : ''}<button class="btn ghost bal-btn" data-copy-amount="${s.amount_paise}">Copy amount</button></span>`}
    </div>
  </div>`;
}
function viewBalance(d) {
  const B = window.TKBalances;
  const myNet = d.balances.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const hero = B.heroState(myNet);
  const totalSpent = d.summary?.total_spent_paise
    ?? d.entries.filter((e) => e.type === 'expense').reduce((sum, e) => sum + e.amount_paise, 0);
  const pending = d.settlements.filter((s) => s.status === 'paid')
    .sort((a, b) => (b.to_id === state.me.id) - (a.to_id === state.me.id)
      || (b.from_id === state.me.id) - (a.from_id === state.me.id)
      || (b.created_at || 0) - (a.created_at || 0));
  const pendingFor = (p) => pending
    .filter((s) => s.from_id === p.from_id && s.to_id === p.to_id)
    .reduce((sum, s) => sum + s.amount_paise, 0);
  const payments = B.sortPayments(d.payments, state.me.id);
  const memberRows = B.sortMemberBalances(d.balances);
  const maxAbs = Math.max(0, ...d.balances.map((b) => Math.abs(b.net_paise)));
  const allSettled = !payments.length && !pending.length;

  const spentByMe = d.summary?.spent_by_me_paise
    ?? d.entries.filter((e) => e.type === 'expense' && e.payer_id === state.me.id)
      .reduce((sum, e) => sum + e.amount_paise, 0);
  const entryCount = d.summary?.entry_count ?? d.entries.length;
  // List page wala summary card yahi shift hua hai — ek hi jagah, duplicate
  // nahi: Your balance = hero amount, member chips = Member balances section.
  const heroHtml = `<section class="settle-summary ${hero.tone}" aria-label="Settle up summary">
      <span class="settle-summary-label">${hero.kind === 'settled' ? '🎉 ' : ''}${hero.label}</span>
      ${hero.amountPaise ? `<strong class="settle-summary-amt ${B.amountSizeClass(hero.amountPaise)}">${rs(hero.amountPaise)}</strong>` : ''}
      ${pending.length ? `<span class="settle-summary-pending">⏳ ${pending.length} payment${pending.length === 1 ? '' : 's'} pending confirmation</span>` : ''}
      <span class="settle-summary-meta"><span>Total spent <b>${rs(totalSpent)}</b></span><span aria-hidden="true">·</span><span>Spent by you <b>${rs(spentByMe)}</b></span><span aria-hidden="true">·</span><span><b>${entryCount}</b> Entries</span><span aria-hidden="true">·</span><span><b>${d.members.length}</b> People</span></span>
    </section>`;

  const pendingHtml = pending.length ? `
    <div class="datehead">⏳ Waiting for confirmation</div>
    ${pending.map((s) => pendingSettlementCard(d, s)).join('')}` : '';
  const paymentHtml = payments.length ? payments.map((p) => settlementPaymentCard(d, p, pendingFor(p))).join('')
    : `<div class="card bal-settled"><div class="bal-settled-ic">🎉</div>
        <b>All settled ✓</b><p class="muted">Nobody owes anything in this list.</p></div>`;
  const memberItems = memberRows.map((b, i) => {
    const m = d.members.find((x) => x.id === b.member_id);
    const name = b.member_id === state.me.id ? 'You' : (m?.name || '?');
    return {
      label: name,
      sub: b.net_paise === 0 ? 'Settled ✓' : b.net_paise > 0 ? 'gets' : 'owes',
      tone: balClass(b.net_paise),
      value: Math.abs(b.net_paise),
      color: b.net_paise === 0 ? '#94a3b8' : DONUT_COLORS[i % DONUT_COLORS.length],
    };
  });
  const memberTotal = memberItems.reduce((sum, x) => sum + x.value, 0);
  const memberDonut = donutChart({
    title: 'Member balances', centerLabel: memberTotal ? 'To settle' : 'All settled',
    centerValue: memberTotal ? rs(memberTotal / 2) : '✓', items: memberItems,
    emptyText: 'No members yet.',
  });

  const categoryRows = (window.TKCategoryFilter
    ? window.TKCategoryFilter.categoryStats(d.entries.filter((e) => e.type === 'expense'))
    : []);
  const categoryItems = categoryRows.map((row, i) => ({
    label: `${CAT_ICON[row.category] || '🧾'} ${CAT_LABEL[row.category] || row.category}`,
    sub: `${row.count} ${row.count === 1 ? 'entry' : 'entries'}`,
    value: row.total_paise,
    color: DONUT_COLORS[i % DONUT_COLORS.length],
    category: row.category,
  }));
  const categoryTotal = categoryItems.reduce((sum, x) => sum + x.value, 0);
  const categoryDonut = donutChart({
    title: 'Category balance', centerLabel: 'Total spent',
    centerValue: rs(categoryTotal), items: categoryItems,
    emptyText: 'No expenses yet — category balance will appear here.',
  });

  return `${heroHtml}
    ${pendingHtml}
    <div class="datehead">Who pays whom${payments.length ? ` · ${payments.length} ${payments.length === 1 ? 'payment' : 'payments'}` : ''}</div>
    ${paymentHtml}
    <div class="datehead">Member balances</div>
    ${memberDonut}
    <div class="datehead">Category balance</div>
    ${categoryDonut}
    ${allSettled ? '' : '<p class="muted bal-foot">Payments are minimised — fewest transfers to settle everyone. Money moves bank-to-bank by UPI; the app only keeps the accounts.</p>'}`;
}

function viewInsights(d) {
  const cats = Object.entries(d.insights.by_category).sort((a, b) => b[1] - a[1]);
  const totalRaw = cats.reduce((s, [, v]) => s + v, 0);
  const total = totalRaw || 1;
  const mems = Object.entries(d.insights.by_member).sort((a, b) => b[1] - a[1]);
  const maxMember = Math.max(1, ...mems.map(([, v]) => v));
  const topCat = cats[0];
  return `<section class="insights-summary" aria-label="Insights summary">
      <span class="insights-summary-label">Total spent</span>
      <strong>${rs(totalRaw)}</strong>
      <span>${topCat ? `Top category: ${CAT_ICON[topCat[0]] || '🧾'} ${esc(CAT_LABEL[topCat[0]] || topCat[0])} · ${rs(topCat[1])}` : 'Add an expense to see insights here.'}</span>
    </section>
    <div class="card insights-card"><h2>By category</h2>
    ${cats.length ? cats.map(([k, v]) => {
      const pct = Math.round(v / total * 100);
      return `<div class="insights-row">
        <span class="insights-cat-ic" style="background:${CAT_TONE[k] || '#1769c2'}22" aria-hidden="true">${CAT_ICON[k] || '🧾'}</span>
        <span class="insights-row-main"><span class="insights-row-top"><b>${esc(CAT_LABEL[k] || k)}</b><b>${rs(v)} · ${pct}%</b></span>
        <span class="bar insights-bar" role="img" aria-label="${esc(CAT_LABEL[k] || k)} ${rs(v)}, ${pct} percent"><i style="width:${pct}%;background:${CAT_TONE[k] || 'var(--brand)'}"></i></span></span>
      </div>`;
    }).join('')
      : '<p class="muted">No expenses yet.</p>'}</div>
    <div class="card insights-card"><h2>Who spent how much</h2>
    ${mems.length ? mems.map(([id, v]) => `<div class="insights-member">
        ${avatar(memberName(id))}
        <span class="insights-row-main"><span class="insights-row-top"><b>${esc(memberName(id))}${id === state.me.id ? ' (you)' : ''}</b><b>${rs(v)}</b></span>
        <span class="bar insights-bar" role="img" aria-label="${esc(memberName(id))} spent ${rs(v)}"><i style="width:${Math.round(v / maxMember * 100)}%"></i></span></span>
      </div>`).join('')
      : '<p class="muted">No expenses yet.</p>'}</div>`;
}


'use strict';
// ---------- Activity timeline (v1.10.2) ----------
// Din-wise groups, rang wala icon, actor avatar, chhota title, amount
// hamesha ek line me (kabhi "24 / De / c" nahi tutta). Parsing
// public/activity.js me hai — purani Hinglish rows bhi sundar dikhti hain.
function activityRowHtml(h, d, showList) {
  const A = window.TKActivity;
  const r = A.activityRow(h, { members: d.members, meId: state.me.id, meName: state.me.name, entries: d.entries });
  const chips = [
    showList ? `<span class="act-chip list">${listIcon(d.list)} ${esc(d.list.name)}</span>` : '',
    r.category ? `<span class="act-chip">${CAT_ICON[r.category] || '🧾'} ${esc(CAT_LABEL[r.category] || '')}</span>` : '',
    r.status ? `<span class="act-pill act-pill-settle ${r.status === 'confirmed' ? 'ok' : r.status === 'pending' ? 'wait' : 'bad'}">${r.status === 'confirmed' ? '✓ Confirmed' : r.status === 'pending' ? '⏳ To confirm' : '✕ Not received'}</span>` : '',
  ].join('');
  const sub = [chips, r.sub ? `<span class="act-subtext">${esc(r.sub)}</span>` : ''].filter(Boolean).join('');
  return `<button type="button" class="actrow" data-activity-list="${d.list.id}" data-activity-entry="${r.entryId || ''}">
    <span class="act-ic ${r.tone}">${r.icon}<span class="act-avatar">${esc(r.avatarInitials)}</span></span>
    <span class="act-main">
      <span class="act-title">${esc(r.title)}</span>
      ${sub ? `<span class="act-sub">${sub}</span>` : ''}
    </span>
    <span class="act-right">
      ${r.amountPaise != null ? `<span class="act-amt${r.deleted ? ' deleted' : ''}">${rs(r.amountPaise)}</span>` : ''}
      <span class="act-time">${esc(A.relativeTime(h.created_at))}</span>
    </span>
  </button>`;
}

function activityTimeline(rows, showList) {
  if (!rows.length) return emptyState('🕘', 'Nothing here yet',
    'Add an expense or settle up — every change will show here, newest first.',
    '<button type="button" class="btn empty-state-cta" id="empty-goto-lists">Go to Lists</button>');
  return window.TKActivity.groupByDay(rows).map((g) => `
    <div class="act-dayhead">${esc(g.label)}</div>
    <div class="card act-card">${g.items.map((h) => activityRowHtml(h, h._detail, showList)).join('')}</div>`).join('');
}

function viewHistory(d) {
  const rows = [...d.history].sort((a, b) => b.created_at - a.created_at)
    .map((h) => ({ ...h, _detail: d }));
  return `<div class="history-summary" aria-label="History summary">
      <span class="history-summary-ic" aria-hidden="true">🕘</span>
      <span><b>History</b><small>${rows.length ? `${rows.length} ${rows.length === 1 ? 'change' : 'changes'} · newest first · tap a row to open it` : 'Every change in this list will show here, newest first.'}</small></span>
    </div>
    <div class="history-timeline">${activityTimeline(rows, false)}</div>`;
}

async function loadFriends() {
  state.friends = await api('/api/friends');
  saveSnapshot();
  return state.friends;
}

function openDmMenu() {
  const f = state.dmFriend;
  if (!f) return;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">${esc(f.name)}</div><span></span></div>
    <p class="sub">@${esc(f.username || '')}</p>
    <button class="btn secondary" id="dm-add-list" style="width:100%">Add to a list</button>
    <div style="height:8px"></div>
    <button class="btn danger" id="dm-block" style="width:100%">Block and remove friend</button>
    <p class="muted">A blocked person cannot message you or send you a friend request.</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('dm-add-list').onclick = async () => {
    closeSheet(); await loadLists().catch(() => {}); openAddFriendToListSheet(f.id, f.name);
  };
  document.getElementById('dm-block').onclick = async (e) => {
    if (!await confirmDialog({ title: `Block ${f.name}?`,
      body: 'They will be removed as your friend, this conversation will be deleted, and they cannot message you or send a friend request.',
      confirmLabel: 'Block', danger: true })) return;
    const restore = setButtonBusy(e.currentTarget, 'Blocking…');
    if (!restore) return;
    try {
      await api(`/api/friends/${f.id}/block`, { method: 'POST', body: {} });
      closeSheet(); state.dmFriend = null; state.tab = 'friends';
      await loadFriends().catch(() => {}); render(); toast('Blocked and removed');
    } catch (err) { restore(); toast(err.message); }
  };
}
function viewFriends() {
  const f = state.friends || { friends: [], incoming: [], outgoing: [] };
  const r = state.friendSearch;
  const balRight = (net) => net === 0
    ? '<span class="settled-badge friend-settled">Settled ✓</span>'
    : `<span class="friend-balance ${balClass(net)}"><small>${net > 0 ? 'owes you' : 'you owe'}</small><b>${rs(net)}</b></span>`;
  const personMain = (u) => `${avatar(u.name)}<span class="persontext friend-main"><b>${esc(u.name)}</b>
    <span class="muted">@${esc(u.username)}</span></span>`;
  return `
    <div class="stickyhead friends-sticky">
      <div class="topline friends-topline"><span class="hello grow">Safe Chat</span></div>
      <div class="friend-search-box">
        <span class="search-box-ic" aria-hidden="true">🔍</span>
        <input id="friend-q" placeholder="Search exact username…" autocapitalize="none" value="${esc(state.friendQ || '')}" aria-label="Search exact username">
        <button class="btn friend-search-btn" id="friend-search-btn">Search</button>
      </div>
    </div>
    ${r ? `<div class="card friend-search-note">
      ${r.error ? `<p class="muted">${esc(r.error)}</p>` : `
        <div class="payrow personrow"><div class="personinfo">${personMain(r.user)}</div>
          ${r.relation === 'none' ? `<button class="btn" data-friend-req="${esc(r.user.username)}">Add friend</button>`
            : r.relation === 'friend' ? '<span class="pos nowrap">Friends ✓</span>'
            : r.relation === 'pending_out' ? '<span class="muted nowrap">Request sent</span>'
            : r.relation === 'pending_in' ? `<button class="btn" data-friend-accept="${r.user.id}">Accept</button>`
            : r.relation === 'blocked' ? '<span class="muted nowrap">Unavailable</span>'
            : '<span class="muted nowrap">This is you</span>'}
        </div>`}
    </div>` : ''}
    ${f.incoming.length ? `<div class="datehead">Friend requests</div>
      ${f.incoming.map((u) => `<div class="card friend-card"><div class="personinfo">${personMain(u)}</div>
        <div class="personactions"><button class="btn" data-friend-accept="${u.id}">Accept</button>
        <button class="btn danger" data-friend-reject="${u.id}">Reject</button></div></div>`).join('')}` : ''}
    <div class="datehead">Your friends (${f.friends.length})</div>
    ${f.friends.length ? f.friends.map((u) => `
      <div class="card friend-card friend-dm-card" data-friend-dm="${u.id}" role="button" tabindex="0"
        aria-label="Message ${esc(u.name)}${u.dm_unread_count ? `, ${u.dm_unread_count} unread` : ''}">
        <div class="personinfo">${personMain(u)}</div>
        ${balRight(u.net_paise)}
        ${chatBadgeHtml(u.dm_unread_count || 0)}
        <span class="friend-menu-wrap">
          <button type="button" class="iconcircle friend-menu-btn" data-friend-menu="${u.id}" aria-haspopup="menu" aria-expanded="false" aria-label="More options for ${esc(u.name)}">⋯</button>
          <span class="friend-menu" data-friend-menu-panel="${u.id}" role="menu" hidden>
            <button type="button" data-friend-addlist="${u.id}" data-friend-name="${esc(u.name)}">Add to list</button>
            <button type="button" class="danger-item" data-friend-remove="${u.id}">Remove friend</button>
            <button type="button" class="danger-item" data-friend-block="${u.id}" data-friend-name="${esc(u.name)}">Block and remove friend</button>
          </span>
        </span>
        ${u.dm_last_message ? `<div class="friend-dm-line">
          <span>💬 <b>${esc(u.dm_last_message.sender_id === state.me.id ? 'You' : displayFirstName(u.dm_last_message.sender_name || u.name))}:</b> ${esc(u.dm_last_message.body)}</span>
          <small>${esc(window.TKActivity ? window.TKActivity.relativeTime(u.dm_last_message.created_at) : '')}</small>
        </div>` : ''}
      </div>`).join('')
      : emptyState('👥', 'No friends yet', 'Search a username above, or share a list invite link — people who join become your friends automatically.',
          '<button type="button" class="btn empty-state-cta" id="empty-friend-search">Search username</button>')}
    ${f.outgoing.length ? `<div class="datehead">Requests sent</div>
      ${f.outgoing.map((u) => `<div class="card friend-card"><div class="personinfo">${personMain(u)}</div>
        <span class="muted nowrap">waiting…</span></div>`).join('')}` : ''}
    <div class="card invite-card">
      <div class="empty-state-ic invite-ic" aria-hidden="true">🎁</div>
      <div class="invite-main"><b>Invite friends</b>
        <p class="muted">Share SabkaSplit — split bills, not friendships. They can add you by your username.</p></div>
      <button type="button" class="btn invite-btn" id="invite-friends-btn">Invite</button>
    </div>`;
}

function openAddFriendToListSheet(friendId, friendName) {
  const lists = state.lists || [];
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x">✕</button>
      <div class="title">Add ${esc(friendName)} to a list</div><span></span></div>
    ${lists.length ? lists.map((l) => `<button class="btn secondary" style="width:100%;margin:4px 0"
      data-add-to-list="${l.id}">${esc(l.name)}</button>`).join('')
      : '<p class="muted">Create a list first from the Lists tab.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-add-to-list]').forEach((b) => b.onclick = async () => {
    const restore = setButtonBusy(b, 'Adding…');
    if (!restore) return;
    try {
      await api(`/api/lists/${b.dataset.addToList}/members`, { method: 'POST', body: { user_id: friendId } });
      closeSheet(); toast(`${friendName} added — the list now shows in their Lists`);
      await loadLists(); render();
    } catch (e) { restore(); toast(e.message); }
  });
}

function openListMembersSheet() {
  const d = state.list;
  const memberIds = new Set(d.members.map((m) => m.id));
  const addable = (state.friends?.friends || []).filter((u) => !memberIds.has(u.id));
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x">✕</button>
      <div class="title">Members</div><span></span></div>
    <div class="card">${d.members.map((m) => `<div class="payrow personrow"><div class="personinfo">${avatar(m.name)}<span class="persontext"><b class="truncate">${esc(m.name)}</b>
      <span class="muted truncate">@${esc(m.username || '')}${m.id === state.me.id ? ' (you)' : ''}</span></span></div>
      <span class="muted nowrap">${m.role}</span></div>`).join('')}</div>
    <div class="datehead">Add a friend</div>
    ${addable.length ? addable.map((u) => `<div class="payrow personrow"><div class="personinfo">${avatar(u.name)}<span class="persontext"><b class="truncate">${esc(u.name)}</b>
      <span class="muted truncate">@${esc(u.username)}</span></span></div>
      <button class="btn nowrap" data-add-member="${u.id}">Add</button></div>`).join('')
      : '<p class="muted">All your friends are already in this list.</p>'}
    <div class="datehead">Or add by username</div>
    <div class="searchrow" style="grid-template-columns:1fr 92px">
      <input id="add-member-q" placeholder="Exact username…" autocapitalize="none">
      <button class="btn" id="add-member-btn">Add</button>
    </div>
    <p class="muted">Added people see this list immediately in their Lists — no link needed.</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const add = async (body, btn) => {
    const restore = setButtonBusy(btn, 'Adding…');
    if (!restore) return;
    const others = [...document.querySelectorAll('[data-add-member], #add-member-btn')].filter((x) => x !== btn);
    const input = document.getElementById('add-member-q');
    others.forEach((x) => { x.disabled = true; });
    if (input) input.disabled = true;
    try {
      const { member } = await api(`/api/lists/${d.list.id}/members`, { method: 'POST', body });
      closeSheet(); toast(`${member.name} added to ${d.list.name}`);
      await openList(d.list.id); render();
    } catch (e) {
      restore();
      others.forEach((x) => { x.disabled = false; });
      if (input) input.disabled = false;
      toast(e.message);
    }
  };
  document.querySelectorAll('[data-add-member]').forEach((b) => b.onclick = () => add({ user_id: b.dataset.addMember }, b));
  document.getElementById('add-member-btn').onclick = (e) => {
    const q = document.getElementById('add-member-q').value.trim();
    if (q) add({ username: q }, e.currentTarget);
  };
}

function otherSettlementInfoHtml(d, p, pendingPaise = 0, pendingOnly = false) {
  const from = d.members.find((m) => m.id === p.from_id);
  const to = d.members.find((m) => m.id === p.to_id);
  const status = pendingOnly
    ? 'Marked paid · waiting for confirmation'
    : pendingPaise ? `${rs(pendingPaise)} marked paid · waiting for confirmation` : 'To settle';
  return `<div class="other-settlement-row">
    <span class="other-settlement-main"><b>${esc(from?.name || 'Member')}</b> → <b>${esc(to?.name || 'Member')}</b></span>
    <strong>${rs(p.amount_paise)}</strong>
    <span class="other-settlement-meta">${esc(d.list.name)} · ${esc(status)}</span>
  </div>`;
}

function viewPayments() {
  const details = state.allDetails || [];
  const confirmRows = [], toPayRows = [], toReceiveRows = [], pendingRows = [], otherRows = [];
  for (const d of details) {
    const pending = d.settlements.filter((x) => x.status === 'paid');
    const pendingFor = (p) => pending
      .filter((x) => x.from_id === p.from_id && x.to_id === p.to_id)
      .reduce((sum, x) => sum + x.amount_paise, 0);
    for (const s of pending) {
      if (s.to_id === state.me.id) confirmRows.push({ d, s });
      else if (s.from_id === state.me.id) {
        if (!d.payments.some((p) => p.from_id === s.from_id && p.to_id === s.to_id)) {
          pendingRows.push({ d, s });
        }
      } else if (!d.payments.some((p) => p.from_id === s.from_id && p.to_id === s.to_id)) {
        otherRows.push({ d, p: s, pendingOnly: true });
      }
    }
    for (const p of d.payments) {
      const row = { d, p, pendingPaise: pendingFor(p) };
      if (p.from_id === state.me.id) toPayRows.push(row);
      else if (p.to_id === state.me.id) toReceiveRows.push(row);
      else otherRows.push(row);
    }
  }
  const byAmount = (a, b) => (b.p?.amount_paise || b.s?.amount_paise || 0)
    - (a.p?.amount_paise || a.s?.amount_paise || 0);
  confirmRows.sort(byAmount); toPayRows.sort(byAmount);
  toReceiveRows.sort(byAmount); pendingRows.sort(byAmount); otherRows.sort(byAmount);
  const totalToPay = toPayRows.reduce((sum, r) => sum + r.p.amount_paise, 0);
  const totalToReceive = toReceiveRows.reduce((sum, r) => sum + r.p.amount_paise, 0);
  const nothing = !confirmRows.length && !toPayRows.length
    && !toReceiveRows.length && !pendingRows.length && !otherRows.length;
  return `
    <div class="stickyhead payments-sticky"><div class="topline payments-topline">
      <span class="hello grow">Payments</span>
      ${refreshButtonHtml()}
    </div></div>
    <section class="payments-summary" aria-label="Payments summary">
      <span class="payments-summary-label">Total to pay</span>
      <strong>${rs(totalToPay)}</strong>
      <span>${toPayRows.length} to pay · ${toReceiveRows.length} to receive${totalToReceive ? ` (${rs(totalToReceive)})` : ''} · ${confirmRows.length} to confirm</span>
    </section>
    ${nothing ? emptyState('✅', 'Nothing to pay', 'Nothing to pay, nothing to confirm ✓') : ''}
    ${confirmRows.length ? `<div class="datehead confirm-head">⏳ To confirm (${confirmRows.length})</div>
      ${confirmRows.map((r) => pendingSettlementCard(r.d, r.s, { showList: true })).join('')}` : ''}
    ${toPayRows.length ? `<div class="datehead">To pay (${toPayRows.length})</div>
      ${toPayRows.map((r) => settlementPaymentCard(r.d, r.p, r.pendingPaise, { showList: true })).join('')}` : ''}
    ${toReceiveRows.length ? `<div class="datehead">To receive (${toReceiveRows.length})</div>
      ${toReceiveRows.map((r) => settlementPaymentCard(r.d, r.p, r.pendingPaise, { showList: true })).join('')}` : ''}
    ${pendingRows.length ? `<div class="datehead">Pending confirmation (${pendingRows.length})</div>
      ${pendingRows.map((r) => pendingSettlementCard(r.d, r.s, { showList: true })).join('')}` : ''}
    ${otherRows.length ? `<div class="datehead">Other members' settlements (${otherRows.length})</div>
      <section class="card other-settlements" aria-label="Other members' settlements, information only">
        <p class="other-settlements-note">Information only — these payments are between other members.</p>
        ${otherRows.map((r) => otherSettlementInfoHtml(r.d, r.p, r.pendingPaise || 0, !!r.pendingOnly)).join('')}
      </section>` : ''}
    ${nothing ? '' : '<p class="muted bal-foot">Full payment options are shown here — no need to open the list. Money moves bank-to-bank by UPI; the app only keeps the accounts.</p>'}`;
}

async function loadActivity() {
  state.activity = await api('/api/activity');
  saveSnapshot();
  return state.activity;
}

function viewActivity() {
  // Ek /api/activity call ka data; purane snapshot par allDetails fallback.
  let rows;
  if (state.activity?.rows) {
    const membersByList = new Map(), entriesByList = new Map();
    for (const m of state.activity.members || []) {
      if (!membersByList.has(m.list_id)) membersByList.set(m.list_id, []);
      membersByList.get(m.list_id).push(m);
    }
    for (const e of state.activity.entries || []) {
      if (!entriesByList.has(e.list_id)) entriesByList.set(e.list_id, []);
      entriesByList.get(e.list_id).push(e);
    }
    rows = state.activity.rows.map((h) => ({ ...h, _detail: {
      list: { id: h.list_id, name: h.list_name, icon: h.list_icon, color: h.list_color },
      members: membersByList.get(h.list_id) || [],
      entries: entriesByList.get(h.list_id) || [],
    } }));
  } else {
    rows = (state.allDetails || []).flatMap((d) => d.history.map((h) => ({ ...h, _detail: d })))
      .sort((a, b) => b.created_at - a.created_at).slice(0, 80);
  }
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const todayCount = rows.filter((h) => Number(h.created_at) >= startToday.getTime()).length;
  return `<div class="stickyhead activity-sticky">
      <div class="topline activity-topline"><span class="hello grow">Activity</span>
        ${refreshButtonHtml()}</div>
      <div class="activity-today-line"><span class="activity-today-dot" aria-hidden="true"></span>
        <span>${todayCount ? `Today · <b>${todayCount}</b> ${todayCount === 1 ? 'change' : 'changes'}` : 'Today · no changes yet'}</span>
        <span class="muted">· recent changes, newest first</span></div>
    </div>
    ${activityTimeline(rows, true)}`;
}


function viewAdminSection() {
  if (!state.me?.is_admin) return '';
  const a = state.admin;
  const stat = (label, value, tone = '') => `<span class="admin-stat ${tone}"><b>${value}</b><small>${label}</small></span>`;
  const rows = a?.accounts?.length ? a.accounts.map((u) => {
    const isSelf = u.email.toLowerCase() === state.me.email.toLowerCase();
    const searchText = `${u.name || ''} ${u.username || ''} ${u.email || ''}`.toLowerCase();
    return `
    <div class="admin-account" data-admin-row data-admin-search="${esc(searchText)}">
      <span class="avatar admin-avatar" aria-hidden="true">${esc(nameInitials(u.name))}</span>
      <div class="admin-account-main"><b>${esc(u.name)}</b>
        <span class="muted">@${esc(u.username || '—')} · ${esc(u.email)}${u.google ? ' · Google' : ''}</span>
        <span class="admin-account-meta muted">Joined ${fmtDateTime(u.created_at)} · Last active ${u.last_active_at ? fmtDateTime(u.last_active_at) : '—'} · ${u.lists_count} lists · ${u.entries_count} entries</span></div>
      ${isSelf ? '<span class="admin-you">You (admin)</span>'
        : `<span class="admin-menu-wrap">
            <button type="button" class="iconcircle admin-menu-btn" data-admin-menu="${esc(u.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More options for ${esc(u.name)}">⋯</button>
            <span class="admin-menu" data-admin-menu-panel="${esc(u.id)}" role="menu" hidden>
              <button type="button" class="danger-item admin-delete" data-admin-delete="${esc(u.id)}">Delete account</button>
            </span>
          </span>`}
    </div>`;
  }).join('') : '';
  const accountCount = a?.accounts?.length || 0;
  return `<div class="datehead">Admin</div>
    <div class="card admin-card">
      <div class="payrow admin-head"><div><b>Accounts</b><div class="muted">Only you can see this. Passwords, UPI IDs and balances are never shown.</div></div>
        <button type="button" class="btn secondary admin-open" id="admin-accounts" ${state.adminLoading ? 'disabled aria-busy="true"' : ''}>${state.adminLoading ? 'Loading…' : (a ? 'Refresh' : 'View accounts')}</button></div>
      ${state.adminError ? `<p class="admin-error">${esc(state.adminError)}</p>` : ''}
      ${a ? `<div class="admin-stats">${stat('Total accounts', a.stats.total_accounts, 'admin-stat-main')}${stat('New today', a.stats.new_today)}${stat('New in 7 days', a.stats.new_7_days)}${stat('Active in 30 days', a.stats.active_30_days)}</div>
        <div class="admin-search-box">
          <span class="search-box-ic" aria-hidden="true">🔍</span>
          <input id="admin-search" type="search" placeholder="Search name, username or email" aria-label="Search accounts" autocomplete="off">
        </div>
        <p class="muted admin-search-count" id="admin-search-count" aria-live="polite">${accountCount} ${accountCount === 1 ? 'account' : 'accounts'}</p>
        <div class="admin-list" id="admin-list">${rows || '<p class="muted">No accounts yet.</p>'}
          <p class="muted admin-no-results" id="admin-no-results" hidden>No accounts match this search.</p>
        </div>` : ''}
    </div>`;
}

function viewAdmin() {
  return `<div class="stickyhead account-sticky"><div class="topline"><img src="/icon-192.png" alt="" class="minilogo">
      <span class="hello">Admin</span>${refreshButtonHtml('refresh-right')}</div></div>
    ${viewAdminSection()}`;
}

function viewAccount() {
  const pref = themePref();
  // Line icons (emoji ki jagah) — sirf Account menu/subpages ke liye.
  const lineIcon = (paths) => `<svg class="account-line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    profile: lineIcon('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'),
    login: lineIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/>'),
    prefs: lineIcon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>'),
    install: lineIcon('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M12 8v6M9.5 11.5 12 14l2.5-2.5"/>'),
    export: lineIcon('<path d="M12 4v10M7.5 10.5 12 15l4.5-4.5"/><path d="M4 19h16"/>'),
    info: lineIcon('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".6" fill="currentColor"/>'),
    chat: lineIcon('<path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z"/><path d="M8.5 11h7M8.5 14h4"/>'),
    payments: lineIcon('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),
    chatlock: lineIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/>'),
    bell: lineIcon('<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15Z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>'),
    mail: lineIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  };
  const themeCard = (v, label, note) => `<button type="button" class="theme-card ${pref === v ? 'selected' : ''}" data-theme-pref="${v}" aria-pressed="${pref === v}">
      <span class="theme-preview theme-preview-${v}" aria-hidden="true"><i></i><i></i><i></i></span>
      <b>${label}</b><small>${note}</small>
      <span class="theme-tick" aria-hidden="true">${pref === v ? '✓' : ''}</span></button>`;
  const sub = state.accountView || '';
  const titles = { profile: 'Your profile', login: 'Login details', chatlock: 'Safe Chat lock', prefs: 'Preferences', install: 'Install app', export: 'Export data', info: 'Info' };
  const head = sub
    ? `<div class="stickyhead account-sticky"><div class="topline account-topline"><button type="button" class="iconcircle account-back" id="account-back" aria-label="Back to Settings">←</button><span class="hello grow">${titles[sub] || 'Settings'}</span></div></div>`
    : `<div class="stickyhead account-sticky"><div class="topline account-topline"><img src="/icon-192.png" alt="" class="minilogo"><span class="hello grow">Settings</span>${state.me.is_admin ? '<button type="button" class="admin-link" id="admin-link">Admin</button>' : ''}</div></div>`;
  if (!sub) {
    const row = (view, icon, label, note = '') => `<button type="button" class="account-row" data-account-view="${view}"><span class="account-row-icon" aria-hidden="true">${icon}</span><span class="account-row-main"><b>${label}</b>${note ? `<small>${note}</small>` : ''}</span><span class="account-chevron" aria-hidden="true">›</span></button>`;
    return `${head}
    <button type="button" class="account-profile-card" data-account-view="profile">
      <span class="account-avatar">${esc(nameInitials(state.me.name))}</span>
      <span class="account-profile-main"><b>${esc(state.me.name)}</b><small>${esc(state.me.email)}</small><small>@${esc(state.me.username || '')}</small></span>
      <span class="account-chevron" aria-hidden="true">›</span>
    </button>
    <div class="card account-menu">
      ${row('profile', ICONS.profile, 'Your profile', 'Name, username, mobile and UPI ID')}
      <button type="button" class="account-row" id="goto-payments"><span class="account-row-icon" aria-hidden="true">${ICONS.payments}</span><span class="account-row-main"><b>Payments</b><small>Amounts to pay, receive and confirm</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      ${row('payments', ICONS.payments, 'Payments', 'Pay, receive and confirm settlements')}
      <button type="button" class="account-row" id="goto-activity"><span class="account-row-icon" aria-hidden="true">🕘</span><span class="account-row-main"><b>Activity</b><small>Recent changes across your split lists</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      ${row('login', ICONS.login, 'Login details', 'Email, password and close account')}
      ${row('chatlock', ICONS.chatlock, 'Safe Chat lock', state.me.safe_chat_lock ? 'On · 4-digit PIN' : 'Off · set a 4-digit PIN')}
      ${row('prefs', ICONS.prefs, 'Preferences', 'Default home and theme')}
      ${row('install', ICONS.install, 'Install app', 'Phone shortcut and Android app')}
      ${row('export', ICONS.export, 'Export data', 'Download all your data as JSON')}
      ${row('info', ICONS.info, 'Info', 'Version, privacy and terms')}
      <button type="button" class="account-row" id="tell-friend"><span class="account-row-icon" aria-hidden="true">${ICONS.chat}</span><span class="account-row-main"><b>Tell a friend</b><small>Share the free SabkaSplit link</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
    </div>
    <button class="btn danger account-logout" id="logout">Log out</button>
    <p class="muted account-free-note">Free, no ads, no premium. Money moves bank-to-bank by UPI outside the app; the app only keeps the accounts.</p>`;
  }
  if (sub === 'profile') return `${head}
    <div class="card account-sub-hero">
      <span class="account-avatar">${esc(nameInitials(state.me.name))}</span>
      <span class="account-profile-main"><b>${esc(state.me.name)}</b><small>@${esc(state.me.username || '')}</small><small>${esc(state.me.email)}</small></span>
      ${state.profileEdit ? '' : '<button type="button" class="chipbtn primary profile-edit-btn" id="profile-edit">✎ Edit</button>'}
    </div>
    <form id="account-form" class="card account-sub-card${state.profileEdit ? ' editing' : ' viewing'}">
      <label>Name</label><input name="name" value="${esc(state.me.name)}" required ${state.profileEdit ? '' : 'readonly'}>
      <label>Username (friends find you by this)</label>
      <div class="searchrow" style="grid-template-columns:1fr 92px"><input name="username" value="${esc(state.me.username || '')}" pattern="[a-z0-9_]{3,20}" autocapitalize="none" required ${state.profileEdit ? '' : 'readonly'}><button type="button" class="btn secondary" id="copy-username">Copy</button></div>
      <label>UPI ID (settlement QR is made for this)</label><input name="upi_id" value="${esc(state.me.upi_id || '')}" placeholder="name@okaxis" ${state.profileEdit ? '' : 'readonly'}>
      <label>Mobile number for WhatsApp reminders (optional)</label><input name="mobile_number" type="tel" inputmode="tel" autocomplete="tel" value="${esc(state.me.mobile_number || '')}" placeholder="+91 98765 43210" ${state.profileEdit ? '' : 'readonly'}>
      <p class="muted profile-locknote">Only members of lists you share can use this number for settlement reminders on WhatsApp. It is not shown in friend search.</p>
      ${state.profileEdit ? '<div class="profile-actions"><button type="button" class="btn secondary" id="profile-cancel">Cancel</button><button class="btn" id="profile-save">Save profile</button></div>' : ''}
    </form>`;
  if (sub === 'login') return `${head}
    <div class="card account-sub-card">
      <div class="account-info-row"><span class="account-row-icon" aria-hidden="true">${ICONS.mail}</span>
        <span class="account-row-main"><b>Email</b><small>Your login ID</small></span>
        <span class="account-pill">Locked</span></div>
      <label class="account-sr-label" for="account-email">Email (your login ID)</label>
      <input id="account-email" class="account-email-input" value="${esc(state.me.email)}" readonly>
      <p class="muted profile-locknote">Email is your login ID, so it stays locked here.</p>
      <div class="account-info-row account-info-row-last"><span class="account-row-icon account-g-icon" aria-hidden="true">G</span>
        <span class="account-row-main"><b>Google login</b><small>Sign in with your Google account</small></span>
        <span class="account-pill">${state.googleLogin ? 'On' : 'Coming soon'}</span></div>
    </div>
    <div class="datehead">Change password</div><div class="card account-sub-card">${state.me.google ? '<p class="muted">This account signs in with Google, so there is no SabkaSplit password to change.</p>' : `<form id="password-form">${pwField('current_password', 'Current password', 'current-password')}${pwField('new_password', 'New password (at least 8 characters)', 'new-password')}<div style="height:12px"></div><button class="btn secondary" style="width:100%">Change password</button><p class="muted">Changing it signs you out on other devices.</p></form>`}</div>
    <div class="datehead">Close account</div><div class="card account-sub-card account-danger-card"><button class="btn danger" id="delete-account" style="width:100%">Delete my account</button><p class="muted">Your name, email, username, mobile number and UPI ID are erased. Shared lists keep a "Deleted user" placeholder so friends' balances do not change; lists only you are in are deleted.</p></div>`;

  if (sub === 'chatlock') {
    const lockOn = Boolean(state.me.safe_chat_lock);
    const pinInput = (name, label) => `<label>${label}</label><input name="${name}" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required placeholder="••••" aria-label="${label}">`;
    return `${head}
    <div class="card account-sub-card">
      <div class="account-info-row account-info-row-last"><span class="account-row-icon" aria-hidden="true">${ICONS.chatlock}</span>
        <span class="account-row-main"><b>Safe Chat lock</b><small>${lockOn ? 'A 4-digit PIN is asked every time you open Safe Chat, a direct chat or a list chat.' : 'Set a 4-digit PIN. It will be asked every time you open Safe Chat, a direct chat or a list chat.'}</small></span>
        <span class="account-pill">${lockOn ? 'On 🔒' : 'Off'}</span></div>
      <p class="muted">Leaving Safe Chat or putting the app in the background locks it again. The PIN is stored only as a secure hash on the server. Five wrong tries lock PIN entry for 15 minutes.</p>
    </div>
    ${lockOn ? `
    <div class="datehead">Change PIN</div>
    <div class="card account-sub-card"><form id="pin-change-form">
      ${pinInput('current_pin', 'Current PIN')}
      ${pinInput('pin', 'New 4-digit PIN')}
      ${pinInput('pin_confirm', 'Repeat new PIN')}
      <div style="height:12px"></div>
      <button class="btn secondary" style="width:100%">Change PIN</button>
    </form></div>
    <div class="datehead">Remove PIN</div>
    <div class="card account-sub-card"><form id="pin-remove-form">
      ${pinInput('current_pin', 'Current PIN')}
      <div style="height:12px"></div>
      <button class="btn danger" style="width:100%">Remove PIN lock</button>
    </form></div>
    <div class="datehead">Forgot PIN?</div>
    <div class="card account-sub-card"><form id="pin-reset-form">
      ${state.me.google
        ? '<p class="muted">This account signs in with Google. For safety, log out, sign in with Google again, then reset the PIN here within 10 minutes.</p>'
        : `${pwField('password', 'Account password', 'current-password')}
      <label>Or recovery code</label><input name="recovery_code" autocomplete="off" autocapitalize="characters" placeholder="TK-XXXX-XXXX-XXXX">`}
      <div style="height:12px"></div>
      <button class="btn secondary" style="width:100%">Reset PIN</button>
      <p class="muted">Resetting removes the PIN. You can set a new one after that.</p>
    </form></div>`
    : `
    <div class="datehead">Set PIN</div>
    <div class="card account-sub-card"><form id="pin-set-form">
      ${pinInput('pin', '4-digit PIN')}
      ${pinInput('pin_confirm', 'Repeat PIN')}
      <div style="height:12px"></div>
      <button class="btn" style="width:100%">Set PIN lock</button>
      <p class="muted">Forgot it later? Your account password or recovery code can reset it from this page.</p>
    </form></div>`}`;
  }
  if (sub === 'prefs') return `${head}
    <div class="datehead">Default home</div>
    <div class="card account-sub-card">
      <p class="muted">Choose what opens first when you open the app on this device.</p>
      <div class="seg default-home-seg" role="group" aria-label="Default home">
        <button type="button" data-default-home="lists" class="${defaultHome() === 'lists' ? 'on' : ''}" aria-pressed="${defaultHome() === 'lists'}">🧾 Splits</button>
        <button type="button" data-default-home="cashbook" class="${defaultHome() === 'cashbook' ? 'on' : ''}" aria-pressed="${defaultHome() === 'cashbook'}">📒 Cashbook</button>
      </div>
    </div>
    <div class="datehead">Appearance</div>
    <div class="card account-sub-card">
      <div class="theme-cards">${themeCard('light', 'Light', 'Bright, blue-white')}${themeCard('dark', 'Dark', 'Graphite, easy at night')}${themeCard('system', 'System', "Follows your phone")}</div>
      <p class="muted">System follows your phone's dark/light setting.</p>
      <div class="account-info-row account-info-row-last"><span class="account-row-icon" aria-hidden="true">${ICONS.bell}</span>
        <span class="account-row-main"><b>Payment reminders</b><small>A gentle nudge before you forget</small></span>
        <span class="account-pill">Coming soon</span></div>
    </div>
    ${pushSettingsHtml()}`;
  if (sub === 'install') return `${head}${installPageHtml()}`;
  if (sub === 'export') return `${head}
    <div class="card account-sub-card">
      <div class="account-info-row"><span class="account-row-icon" aria-hidden="true">${ICONS.export}</span>
        <span class="account-row-main"><b>Export data</b><small>All your lists, entries, settlements and history in one file.</small></span></div>
      <a class="btn account-export-btn" href="/api/me/export.json">${ICONS.export} Export my data (JSON)</a>
      <p class="muted">A single list can also be opened as a PDF report from its ⋯ menu.</p>
    </div>`;
  return `${head}
    <div class="card account-info-hero">
      <img src="/icon-192.png" alt="" class="account-info-logo-lg">
      <b>SabkaSplit</b>
      <span class="muted">Split bills, not friendships.</span><span class="muted">Splits + Cashbook, one free app.</span>
      <span class="account-pill account-free-pill">Free · No ads</span>
    </div>
    <div class="card account-menu account-sub-menu">
      <div class="account-info-row"><span class="account-row-icon" aria-hidden="true">${ICONS.info}</span>
        <span class="account-row-main"><b>Version</b><small>${VERSION}</small></span>
        <span class="version-refresh">${refreshButtonHtml()}</span></div>
      <a class="account-row account-link-row" href="/privacy.html" target="_blank" rel="noopener"><span class="account-row-icon" aria-hidden="true">${ICONS.login}</span><span class="account-row-main"><b>Privacy policy</b><small>How your data is handled</small></span><span class="account-chevron" aria-hidden="true">›</span></a>
      <a class="account-row account-link-row" href="/terms.html" target="_blank" rel="noopener"><span class="account-row-icon" aria-hidden="true">${ICONS.info}</span><span class="account-row-main"><b>Terms of use</b><small>The simple rules of the app</small></span><span class="account-chevron" aria-hidden="true">›</span></a>
    </div>`;
}

async function adminDeleteAccount(id) {
  const u = state.admin?.accounts?.find((x) => String(x.id) === String(id));
  if (!u) return;
  const warn1 = await confirmDialog({
    title: `Delete ${u.name}'s account?`,
    body: `${u.email} · ${u.lists_count} lists · ${u.entries_count} entries. Their name, email, username, UPI ID and login will be erased forever. Shared lists keep a "Deleted user" placeholder so balances do not change; lists only they are in will be deleted. This cannot be undone.`,
    confirmLabel: 'Continue', danger: true,
  });
  if (!warn1) return;
  const typed = await promptSheet({
    title: 'Final warning',
    body: `Type the exact email to delete this account forever: ${u.email}`,
    placeholder: u.email, confirmLabel: 'Delete forever', danger: true,
  });
  if (!typed || typed.trim().toLowerCase() !== u.email.toLowerCase()) {
    if (typed) toast('Email did not match — account not deleted');
    return;
  }
  try {
    await api(`/api/admin/accounts/${encodeURIComponent(u.id)}`, { method: 'DELETE', body: { confirm_email: typed.trim() } });
    toast('Account deleted');
    state.admin = null;
    await loadAdminAccounts();
  } catch (err) { toast(err.message || 'Delete failed'); }
}

async function loadAdminAccounts() {
  if (state.adminLoading || !state.me?.is_admin) return;
  state.adminLoading = true; state.adminError = ''; render();
  try { state.admin = await api('/api/admin/accounts'); }
  catch (err) { state.adminError = err.message || 'Admin accounts could not be loaded'; }
  finally { state.adminLoading = false; render(); }
}


'use strict';
// ---------- view bindings ----------
function bindView() {
  bindEyeToggles();
  bindCashbook();
  bindSafeChatLock();
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  $app.querySelectorAll('[data-open-list]').forEach((el) => el.onclick = async () => {
    const id = el.dataset.openList;
    const cached = state.listCache[id] || (state.list?.list.id === id ? state.list : null);
    if (cached) {
      // Turant kholo cache se, fresh data peeche se aayega.
      state.list = cached; state.tab = 'list'; state.listTab = 'entries'; state.menuOpen = false; state.categoryFilter = ''; state.searchCat = '';
      render();
      if (!isGetCacheFresh(`/api/lists/${id}`)) {
        openList(id).then(() => { if (state.tab === 'list' && state.list?.list.id === id) render(); }).catch(() => {});
      }
      return;
    }
    state.tab = 'list'; state.listTab = 'entries';
    $app.innerHTML = '<div class="wrap"><p class="boot">Loading list…</p></div>';
    lastRenderedHtml = '';
    try { await openList(id); render(); }
    catch { state.tab = 'lists'; render(); toast('Offline — this list was not loaded on this phone yet'); }
  });
  on('back-lists', () => { relockSafeChat(); state.tab = 'lists'; state.list = null; render(); scheduleChatPolling(); loadLists().then(render).catch(() => {}); });
  on('scan-btn', () => chooseScanSource((file) => openEntrySheet(null, file)));
  on('search-btn', () => { state.listTab = 'search'; render(); document.getElementById('search')?.focus(); });
  on('chat-btn', () => openChat(state.list.list.id).catch((e) => toast(e.message)));
  $app.querySelectorAll('[data-open-chat]').forEach((el) => el.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    try { await openChat(el.dataset.openChat); }
    catch { toast('Offline — this list was not loaded on this phone yet'); }
  });
  if ((state.tab === 'list' && state.listTab === 'chat') || state.tab === 'dm') bindChatComposer();
  on('back-friends', () => { state.tab = 'friends'; render(); scheduleChatPolling(); loadFriends().then(render).catch(() => {}); });
  on('dm-menu-btn', () => openDmMenu());
  on('settle-btn', () => { state.listTab = 'balance'; render(); });
  on('category-filter-btn', openCategoryFilterPicker);
  on('clear-category-filter', () => { state.categoryFilter = ''; state.searchCat = ''; render(); });
  $app.querySelectorAll('[data-category-donut]').forEach((b) => b.onclick = () => {
    state.categoryFilter = b.dataset.categoryDonut || '';
    state.searchCat = state.categoryFilter;
    state.listTab = 'entries';
    render();
  });
  on('back-entries', () => { relockSafeChat(); state.menuOpen = false;
    if (state.list?.list?.kind === 'cashbook') { state.tab = 'cashbook'; state.listTab = 'entries'; render(); scheduleChatPolling(); loadCashbooks(true).then(() => { if (state.tab === 'cashbook') render(); }).catch(() => {}); return; }
    state.listTab = 'entries'; render(); scheduleChatPolling(); });
  on('menu-btn', () => { state.menuOpen = !state.menuOpen; render(); });
  $app.querySelectorAll('[data-menu]').forEach((b) => b.onclick = () => {
    const k = b.dataset.menu; state.menuOpen = false;
    if (k === 'invite') { render(); openInviteSheet(); }
    else if (k === 'pdf') { render(); openPdfReport(); }
    else if (k === 'members') { render(); loadFriends().catch(() => {}).finally(() => openListMembersSheet()); }
    else if (k === 'delete') { render(); openDeleteListWarnings(); }
    else if (k === 'leave') { render(); openLeaveListConfirm(); }
    else { state.listTab = k; render(); if (k === 'search') document.getElementById('search')?.focus(); }
  });
  const search = document.getElementById('search');
  if (search) search.oninput = () => {
    state.searchQ = search.value;
    const pos = search.selectionStart;
    render();
    const again = document.getElementById('search');
    again.focus(); again.setSelectionRange(pos, pos);
  };
  $app.querySelectorAll('[data-search-cat]').forEach((b) => b.onclick = () => {
    state.searchCat = b.dataset.searchCat || ''; state.categoryFilter = state.searchCat; render();
  });
  on('search-clear', () => { state.searchQ = ''; render(); document.getElementById('search')?.focus(); });
  $app.querySelectorAll('[data-clear-search-filter]').forEach((b) => b.onclick = () => {
    state.searchQ = ''; state.searchCat = ''; state.categoryFilter = ''; render();
    if (state.listTab === 'search') document.getElementById('search')?.focus();
  });
  on('empty-add-expense', () => openEntrySheet());
  on('empty-goto-lists', () => { state.tab = 'lists'; render(); });
  const detailForList = (id) => (state.allDetails || []).find((d) => d.list.id === id)
    || state.listCache[id] || (state.list?.list.id === id ? state.list : null);
  const activateListContext = (id) => {
    const detail = detailForList(id);
    if (detail) state.list = detail;
    return detail;
  };
  const parsePaymentKey = (value) => {
    const parts = String(value || '').split('|');
    return parts.length === 4
      ? { listId: parts[0], from: parts[1], to: parts[2], amt: Number(parts[3]) }
      : { listId: state.list?.list.id, from: parts[0], to: parts[1], amt: Number(parts[2]) };
  };
  $app.querySelectorAll('[data-open-list-settle]').forEach((el) => el.onclick = async () => {
    const id = el.dataset.openListSettle;
    const cached = state.listCache[id] || (state.list?.list.id === id ? state.list : null);
    if (cached) {
      state.list = cached; state.tab = 'list'; state.listTab = 'balance'; state.menuOpen = false; state.categoryFilter = ''; state.searchCat = '';
      render();
      if (!isGetCacheFresh(`/api/lists/${id}`)) {
        openList(id, { listTab: 'balance' }).then(() => { if (state.tab === 'list' && state.list?.list.id === id) render(); }).catch(() => {});
      }
      return;
    }
    $app.innerHTML = '<div class="wrap"><p class="boot">Loading list…</p></div>';
    lastRenderedHtml = '';
    try { await openList(id, { listTab: 'balance' }); render(); }
    catch { state.tab = 'payments'; render(); toast('Offline — this list was not loaded on this phone yet'); }
  });
  $app.querySelectorAll('[data-entry]').forEach((el) => el.onclick = () => {
    const entry = mergedListDetail(state.list).entries.find((e) => e.id === el.dataset.entry);
    if (entry) openEntryDetail(entry);
  });
  $app.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => {
    const { listId, from, to, amt } = parsePaymentKey(b.dataset.pay);
    activateListContext(listId);
    openPaySheet(from, to, amt, { returnTab: state.tab === 'payments' ? 'payments' : null });
  });
  $app.querySelectorAll('[data-copy-amount]').forEach((b) => b.onclick = async () => {
    const paise = Number(b.dataset.copyAmount);
    try { await navigator.clipboard.writeText((paise / 100).toFixed(2)); toast('Amount copied: ' + rs(paise)); }
    catch { toast('Amount: ' + rs(paise)); }
  });
  $app.querySelectorAll('[data-remind-upi]').forEach((b) => b.onclick = async () => {
    const { listId, to, amt } = parsePaymentKey(b.dataset.remindUpi);
    activateListContext(listId);
    const toName = memberName(to);
    const receiver = state.list.members.find((m) => m.id === to);
    const text = `Hi ${displayFirstName(toName)}, please add your UPI ID in SabkaSplit (Account → Your profile) so I can pay you ${rs(amt)} for our list "${state.list.list.name}". Thank you!`;
    const wa = window.TKBalances.whatsappLink(receiver?.mobile_number, text);
    if (wa) {
      const opened = window.open(wa, '_blank', 'noopener');
      if (!opened) window.location.href = wa;
      return;
    }
    try { await navigator.clipboard.writeText(text); toast('Reminder copied — paste it to ' + displayFirstName(toName)); }
    catch { toast(text); }
  });
  $app.querySelectorAll('[data-whatsapp-remind]').forEach((b) => b.onclick = () => {
    const { listId, from, to, amt } = parsePaymentKey(b.dataset.whatsappRemind);
    activateListContext(listId);
    const fromMember = state.list.members.find((m) => m.id === from);
    const toMember = state.list.members.find((m) => m.id === to);
    let target = null, text = '';
    if (from === state.me.id) {
      target = toMember;
      text = `Hi ${displayFirstName(toMember?.name || 'there')}, I have marked ${rs(amt)} as paid for our SabkaSplit list "${state.list.list.name}". Please confirm in the app when you receive it. Thank you!`;
    } else if (to === state.me.id) {
      target = fromMember;
      const upiLine = state.me.upi_id ? ` You can pay to my UPI ID: ${state.me.upi_id}.` : ' Please let me know if you need my UPI ID.';
      text = `Hi ${displayFirstName(fromMember?.name || 'there')}, gentle reminder: ${rs(amt)} is pending for our SabkaSplit list "${state.list.list.name}".${upiLine} Thank you!`;
    }
    const wa = window.TKBalances.whatsappLink(target?.mobile_number, text);
    if (!wa) return toast('No mobile number saved for this member');
    const opened = window.open(wa, '_blank', 'noopener');
    if (!opened) window.location.href = wa;
  });
  $app.querySelectorAll('[data-show-qr]').forEach((b) => b.onclick = () => {
    const { listId, from, to, amt } = parsePaymentKey(b.dataset.showQr);
    activateListContext(listId);
    openReceiveQrSheet(from, to, amt);
  });
  $app.querySelectorAll('[data-add-upi]').forEach((b) => b.onclick = () => {
    state.tab = 'account'; state.accountView = 'profile'; state.profileEdit = true; render();
    const input = document.querySelector('#account-form input[name="upi_id"]');
    input?.focus(); input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('Add your UPI ID, then Save profile');
  });
  const parseSettlementKey = (value) => {
    const parts = String(value || '').split('|');
    return parts.length === 2
      ? { listId: parts[0], id: parts[1] }
      : { listId: state.list?.list.id, id: parts[0] };
  };
  $app.querySelectorAll('[data-confirm]').forEach((b) => b.onclick = () => {
    const { listId, id } = parseSettlementKey(b.dataset.confirm);
    settleAction(id, 'confirm', listId);
  });
  $app.querySelectorAll('[data-reject]').forEach((b) => b.onclick = () => {
    const { listId, id } = parseSettlementKey(b.dataset.reject);
    settleAction(id, 'reject', listId);
  });
  on('install-app', doInstall);
  on('copy-username', async () => {
    try { await navigator.clipboard.writeText('@' + (state.me.username || '')); toast('Username copied: @' + state.me.username); }
    catch { toast('Your username: @' + state.me.username); }
  });
  on('push-enable', (e) => enablePushNotifications(e.currentTarget));
  on('push-test', (e) => sendTestPush(e.currentTarget));
  on('push-disable', (e) => disablePushNotifications(e.currentTarget));
  on('goto-payments', () => { state.tab = 'payments'; render(); refreshAllLists().then(render).catch(() => {}); });
  $app.querySelectorAll('[data-friend-dm]').forEach((card) => {
    const open = () => {
      const friend = (state.friends?.friends || []).find((u) => u.id === card.dataset.friendDm);
      if (friend) openDm(friend).catch((e) => toast(e.message));
    };
    card.onclick = (e) => {
      if (e.target.closest('[data-friend-menu], .friend-menu')) return;
      open();
    };
    card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  });
  $app.querySelectorAll('[data-friend-menu]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const panel = $app.querySelector(`[data-friend-menu-panel="${b.dataset.friendMenu}"]`);
    const willOpen = panel && panel.hidden;
    closeOpenMenus();
    if (willOpen) { panel.hidden = false; b.setAttribute('aria-expanded', 'true'); positionMenuPanel(panel, b); }
  });
  on('empty-friend-search', () => {
    const q = document.getElementById('friend-q');
    if (q) { q.focus(); q.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  on('invite-friends-btn', async () => {
    const url = 'https://travel-khata.wingames.workers.dev';
    const text = 'SabkaSplit — split bills, not friendships. Track group expenses, scan bills and settle by UPI. Completely free: ' + url;
    try { if (navigator.share) await navigator.share({ title: 'SabkaSplit', text, url }); else { await navigator.clipboard.writeText(text); toast('App link copied — paste it to your friend'); } }
    catch { /* share sheet band karna error nahi */ }
  });
  const friendSearch = async () => {
    const q = document.getElementById('friend-q')?.value.trim();
    if (!q) return;
    const btn = document.getElementById('friend-search-btn');
    const restore = setButtonBusy(btn, 'Searching…');
    if (btn && !restore) return;
    state.friendQ = q;
    try { state.friendSearch = await api('/api/friends/search?username=' + encodeURIComponent(q)); }
    catch (e) { state.friendSearch = { error: e.message }; }
    render();
  };
  on('friend-search-btn', friendSearch);
  const fq = document.getElementById('friend-q');
  if (fq) fq.onkeydown = (e) => { if (e.key === 'Enter') friendSearch(); };
  const friendAction = async (fn, msg, btn, busyLabel) => {
    const restore = btn ? setButtonBusy(btn, busyLabel || 'Working…') : null;
    if (btn && !restore) return;
    // Saath wale Accept/Reject bhi band, taaki do action ek saath na chalein.
    const siblings = btn ? [...btn.closest('.personactions, .friend-search-note')?.querySelectorAll('button') || []].filter((x) => x !== btn) : [];
    siblings.forEach((x) => { x.disabled = true; });
    try { await fn(); await loadFriends(); render(); if (msg) toast(msg); }
    catch (e) { if (restore) restore(); siblings.forEach((x) => { x.disabled = false; }); toast(e.message); }
  };
  $app.querySelectorAll('[data-friend-req]').forEach((b) => b.onclick = () =>
    friendAction(async () => {
      const r = await api('/api/friends/request', { method: 'POST', body: { username: b.dataset.friendReq } });
      state.friendSearch = { user: r.user, relation: r.status === 'accepted' ? 'friend' : 'pending_out' };
    }, 'Friend request sent', b, 'Sending…'));
  $app.querySelectorAll('[data-friend-accept]').forEach((b) => b.onclick = () =>
    friendAction(async () => {
      await api(`/api/friends/${b.dataset.friendAccept}/accept`, { method: 'POST', body: {} });
      state.friendSearch = null;
    }, 'Friend added ✓', b, 'Accepting…'));
  $app.querySelectorAll('[data-friend-reject]').forEach((b) => b.onclick = () =>
    friendAction(() => api(`/api/friends/${b.dataset.friendReject}/reject`, { method: 'POST', body: {} }), 'Request rejected', b, 'Rejecting…'));
  $app.querySelectorAll('[data-friend-remove]').forEach((b) => b.onclick = async () => {
    closeOpenMenus();
    if (!await confirmDialog({ title: 'Remove this friend?',
      body: 'Your direct messages with them will be deleted. List memberships and history will stay.', confirmLabel: 'Remove', danger: true })) return;
    friendAction(() => api(`/api/friends/${b.dataset.friendRemove}`, { method: 'DELETE' }), 'Friend removed');
  });
  $app.querySelectorAll('[data-friend-addlist]').forEach((b) => b.onclick = async () => {
    closeOpenMenus();
    await loadLists().catch(() => {});
    openAddFriendToListSheet(b.dataset.friendAddlist, b.dataset.friendName);
  });
  $app.querySelectorAll('[data-friend-block]').forEach((b) => b.onclick = async () => {
    closeOpenMenus();
    if (!await confirmDialog({ title: `Block ${b.dataset.friendName}?`,
      body: 'They will be removed as your friend, your direct messages will be deleted, and they cannot message you or send a friend request.',
      confirmLabel: 'Block', danger: true })) return;
    friendAction(() => api(`/api/friends/${b.dataset.friendBlock}/block`, { method: 'POST', body: {} }), 'Blocked and removed');
  });
  $app.querySelectorAll('[data-activity-list]').forEach((el) => el.onclick = async () => {
    const listId = el.dataset.activityList, entryId = el.dataset.activityEntry;
    try { await openList(listId); } catch { toast('Offline — this list was not loaded on this phone yet'); return; }
    state.tab = 'list'; state.listTab = 'entries'; render();
    if (entryId) {
      const entry = mergedListDetail(state.list).entries.find((e) => e.id === entryId);
      if (entry) openEntryDetail(entry);
    }
  });
  on('profile-edit', () => {
    state.profileEdit = true; render();
    document.querySelector('#account-form input[name="name"]')?.focus();
  });
  on('profile-cancel', () => { state.profileEdit = false; render(); });
  $app.querySelectorAll('[data-account-view]').forEach((b) => b.onclick = () => { state.accountView = b.dataset.accountView; render(); scrollAppTo(0); });
  on('account-back', () => { state.accountView = ''; state.profileEdit = false; render(); scrollAppTo(0); });
  on('tell-friend', async () => {
    const url = 'https://travel-khata.wingames.workers.dev';
    const text = 'SabkaSplit — split bills, not friendships. Track group expenses, scan bills and settle by UPI. Completely free: ' + url;
    try { if (navigator.share) await navigator.share({ title: 'SabkaSplit', text, url }); else { await navigator.clipboard.writeText(text); toast('App link copied — paste it to your friend'); } }
    catch { /* share sheet band karna error nahi */ }
  });
  on('admin-link', () => { if (!state.me?.is_admin) return; state.tab = 'admin'; render(); if (!state.admin) loadAdminAccounts(); });
  on('admin-accounts', () => loadAdminAccounts());
  $app.querySelectorAll('[data-admin-menu]').forEach((b) => b.onclick = () => {
    const panel = $app.querySelector(`[data-admin-menu-panel="${b.dataset.adminMenu}"]`);
    const willOpen = panel && panel.hidden;
    closeOpenMenus();
    if (willOpen) { panel.hidden = false; b.setAttribute('aria-expanded', 'true'); positionMenuPanel(panel, b); }
  });
  const adminSearch = document.getElementById('admin-search');
  if (adminSearch) adminSearch.oninput = () => {
    closeOpenMenus();
    const q = adminSearch.value.trim().toLowerCase();
    const rows = [...$app.querySelectorAll('[data-admin-row]')];
    let shown = 0;
    rows.forEach((row) => {
      const match = !q || (row.dataset.adminSearch || '').includes(q);
      row.hidden = !match;
      if (match) shown++;
    });
    const count = document.getElementById('admin-search-count');
    if (count) count.textContent = q
      ? `${shown} of ${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`
      : `${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`;
    const none = document.getElementById('admin-no-results');
    if (none) none.hidden = shown !== 0;
  };
  $app.querySelectorAll('[data-admin-delete]').forEach((btn) => btn.onclick = () => {
    closeOpenMenus();
    adminDeleteAccount(btn.dataset.adminDelete);
  });
  const acct = document.getElementById('account-form');
  if (acct) acct.onsubmit = async (e) => {
    e.preventDefault();
    if (!state.profileEdit) return;
    const body = Object.fromEntries(new FormData(acct));
    body.name = String(body.name || '').trim();
    body.username = String(body.username || '').trim().toLowerCase().replace(/^@/, '');
    body.upi_id = String(body.upi_id || '').trim();
    const rawMobile = String(body.mobile_number || '').trim();
    body.mobile_number = rawMobile ? window.TKBalances.normalizeMobileNumber(rawMobile) : '';
    if (body.name.length < 2) return toast('Enter your name');
    if (!/^[a-z0-9_]{3,20}$/.test(body.username)) return toast('Username must be 3-20 characters: small letters, numbers or _');
    if (body.upi_id && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/.test(body.upi_id)) return toast('That UPI ID does not look right (e.g. name@okaxis)');
    if (rawMobile && !body.mobile_number) return toast('That mobile number does not look right (e.g. 98765 43210 or +91 98765 43210)');
    const saveBtn = document.getElementById('profile-save');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; }
    try {
      const { user } = await api('/api/me', { method: 'PATCH', body });
      state.me = user; state.profileEdit = false; saveSnapshot();
      toast('Profile saved ✓'); render();
    } catch (err) {
      toast(err.message);
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save profile'; }
    }
  };
  on('logout', async () => {
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    state.me = null; state.list = null; state.lists = []; state.tab = 'lists'; state.listTab = 'entries'; state.listCache = {}; state.friends = null; state.activity = null; state.allDetails = []; state.menuOpen = false; state.profileEdit = false; state.accountView = ''; state.safeChatUnlocked = false; state.chatLockPending = null; state.admin = null; state.adminError = ''; state.chat = { listId: null, messages: [], loading: false, error: '', hasMore: false, seenUpTo: 0 }; clearTimeout(chatPollTimer); clearTimeout(chatBadgeTimer); document.getElementById('chat-banner')?.remove(); lastRenderedHtml = ''; clearSnapshot(); clearRoute();
    renderAuth('login');
  });
  $app.querySelectorAll('[data-theme-pref]').forEach((b) => b.onclick = () => {
    applyTheme(b.dataset.themePref); render();
  });

  // Safe Chat PIN lock settings forms.
  const pinForm = (id, fn) => {
    const form = document.getElementById(id);
    if (!form) return;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"], button:not([type])');
      const restore = btn ? setButtonBusy(btn, 'Please wait…') : null;
      if (btn && !restore) return;
      try { await fn(Object.fromEntries(new FormData(form))); }
      catch (err) { toast(err.message); if (restore) restore(); }
    };
  };
  const checkPinPair = (d) => {
    if (!/^\d{4}$/.test(String(d.pin || ''))) throw new Error('PIN must be exactly 4 digits');
    if (d.pin !== d.pin_confirm) throw new Error('PINs do not match — type the same PIN twice');
  };
  pinForm('pin-set-form', async (d) => {
    checkPinPair(d);
    await api('/api/me/safe-chat-pin', { method: 'POST', body: { pin: d.pin } });
    state.me.safe_chat_lock = true; relockSafeChat(); saveSnapshot();
    toast('Safe Chat lock is on 🔒'); render();
  });
  pinForm('pin-change-form', async (d) => {
    checkPinPair(d);
    await api('/api/me/safe-chat-pin', { method: 'POST', body: { pin: d.pin, current_pin: d.current_pin } });
    relockSafeChat(); toast('PIN changed ✓'); render();
  });
  pinForm('pin-remove-form', async (d) => {
    await api('/api/me/safe-chat-pin', { method: 'DELETE', body: { current_pin: d.current_pin } });
    state.me.safe_chat_lock = false; state.safeChatUnlocked = false; saveSnapshot();
    toast('Safe Chat lock removed'); render();
  });
  pinForm('pin-reset-form', async (d) => {
    await api('/api/me/safe-chat-pin/reset', { method: 'POST',
      body: { password: d.password || '', recovery_code: d.recovery_code || '' } });
    state.me.safe_chat_lock = false; state.safeChatUnlocked = false; saveSnapshot();
    toast('PIN reset — set a new PIN below'); render();
  });
  const pwForm = document.getElementById('password-form');
  if (pwForm) pwForm.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/me/password', { method: 'POST', body: Object.fromEntries(new FormData(pwForm)) });
      toast('Password changed ✓'); render();
    } catch (err) { toast(err.message); }
  };
  on('delete-account', () => {
    sheet(`
      <div class="sheethead"><button class="round" id="sheet-x">✕</button>
        <div class="title">Delete account</div><span></span></div>
      <p class="sub">This cannot be undone. Your profile is erased; shared lists keep a
      "Deleted user" placeholder so friends' balances stay correct.</p>
      <form id="delete-form">
        ${state.me.google
          ? '<label>Type your account email to confirm</label><input name="confirm_email" type="email" required placeholder="you@email.com">'
          : pwField('password', 'Your password', 'current-password')}
        <label>Type DELETE to confirm</label>
        <input name="confirm" required autocapitalize="characters" placeholder="DELETE">
        <div style="height:12px"></div>
        <button class="btn danger" style="width:100%">Delete my account permanently</button>
      </form>`);
    bindEyeToggles();
    document.getElementById('sheet-x').onclick = closeSheet;
    document.getElementById('delete-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/me', { method: 'DELETE', body: Object.fromEntries(new FormData(e.target)) });
        closeSheet();
        state.me = null; state.list = null; state.lists = []; state.tab = 'lists'; state.listTab = 'entries'; state.listCache = {}; state.friends = null; state.activity = null; state.allDetails = []; state.menuOpen = false; state.profileEdit = false; state.accountView = ''; state.safeChatUnlocked = false; state.chatLockPending = null; state.admin = null; state.adminError = ''; state.chat = { listId: null, messages: [], loading: false, error: '', hasMore: false, seenUpTo: 0 }; clearTimeout(chatPollTimer); clearTimeout(chatBadgeTimer); document.getElementById('chat-banner')?.remove(); lastRenderedHtml = ''; clearSnapshot(); clearRoute();
        renderAuth('login', 'Your account has been deleted.');
      } catch (err) { toast(err.message); }
    };
  });
}

async function settleAction(id, action, listId = state.list?.list.id) {
  if (!requireOnline('Settling up')) return;
  const returnToPayments = state.tab === 'payments';
  try {
    await api(`/api/lists/${listId}/settlements/${id}/${action}`, { method: 'POST', body: {} });
    if (returnToPayments) {
      await refreshAllLists();
      state.tab = 'payments';
      render();
    } else {
      await openList(listId);
      state.listTab = 'balance';
      render();
    }
    toast(action === 'confirm' ? 'Confirmed ✓' : 'Marked as not received');
  } catch (e) { toast(e.message); }
}

function sheet(html) {
  closeSheet();
  const div = document.createElement('div');
  div.className = 'sheet'; div.id = 'sheet';
  div.innerHTML = `<div class="panel">${html}</div>`;
  div.onclick = (e) => { if (e.target === div) closeSheet(); };
  document.body.appendChild(div);
  return div;
}
function closeSheet() { document.getElementById('sheet')?.remove(); }

// In-app confirm dialog — browser popup kabhi nahi.
function confirmDialog({ title, body = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    document.getElementById('confirmwrap')?.remove();
    const div = document.createElement('div');
    div.className = 'sheet confirmwrap'; div.id = 'confirmwrap';
    div.innerHTML = `<div class="panel confirm-panel" role="alertdialog" aria-label="${esc(title)}">
      <div class="confirm-title">${esc(title)}</div>
      ${body ? `<p class="sub">${esc(body)}</p>` : ''}
      <div class="confirm-btns">
        <button class="btn secondary" id="confirm-no">${esc(cancelLabel)}</button>
        <button class="btn ${danger ? 'danger-solid' : ''}" id="confirm-yes">${esc(confirmLabel)}</button>
      </div></div>`;
    const done = (v) => { div.remove(); resolve(v); };
    div.onclick = (e) => { if (e.target === div) done(false); };
    div.querySelector('#confirm-no').onclick = () => done(false);
    div.querySelector('#confirm-yes').onclick = () => done(true);
    document.body.appendChild(div);
    div.querySelector('#confirm-yes').focus();
  });
}


function promptSheet({ title, body = '', placeholder = '', confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    document.getElementById('confirmwrap')?.remove();
    const div = document.createElement('div');
    div.className = 'sheet confirmwrap'; div.id = 'confirmwrap';
    div.innerHTML = `<div class="panel confirm-panel" role="alertdialog" aria-label="${esc(title)}">
      <div class="confirm-title">${esc(title)}</div>
      ${body ? `<p class="sub">${esc(body)}</p>` : ''}
      <input id="prompt-input" placeholder="${esc(placeholder)}" autocapitalize="none" autocomplete="off" style="width:100%">
      <div class="confirm-btns">
        <button class="btn secondary" id="confirm-no">Cancel</button>
        <button class="btn ${danger ? 'danger-solid' : ''}" id="confirm-yes" disabled>${esc(confirmLabel)}</button>
      </div></div>`;
    const input = div.querySelector('#prompt-input');
    const yes = div.querySelector('#confirm-yes');
    input.oninput = () => { yes.disabled = input.value.trim().toLowerCase() !== placeholder.toLowerCase(); };
    const done = (v) => { div.remove(); resolve(v); };
    div.onclick = (e) => { if (e.target === div) done(null); };
    div.querySelector('#confirm-no').onclick = () => done(null);
    yes.onclick = () => done(input.value);
    document.body.appendChild(div);
    input.focus();
  });
}


'use strict';
// ---------- ENTRY DETAIL (v1.10.10, LOCAL ONLY) ----------
// Purani entry par click = saved sab kuch read-only, reference jaisa:
// category, title, bada amount, Paid by + date, participants avatar +
// naam + YOU badge + share + ₹. ⋯ menu me Edit / Duplicate / Delete.
const rsExact = (paise) => '₹' + (Math.abs(paise) / 100)
  .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDateTime = (ts) => new Date(ts).toLocaleString('en-IN',
  { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function openEntryDetail(entry) {
  const d = state.list;
  if (!d || !entry) return;
  const ED = window.TKEntryDetail;
  const payerName = entry.payer_id === state.me.id ? 'You' : memberName(entry.payer_id);
  const payerVerb = entry.type === 'income' ? 'Received by' : 'Paid by';
  const viewer = ED.viewerLabel(entry, state.me.id);
  const people = ED.participants(entry, d.members, state.me.id);
  const audit = ED.auditLines(entry).map((line) => {
    const who = line.actor_id
      ? (line.actor_id === state.me.id ? 'You' : memberName(line.actor_id)) : null;
    return line.kind === 'created'
      ? `Added${who ? ' by ' + esc(who) : ''} · ${fmtDateTime(line.at)}`
      : `Last edited · ${fmtDateTime(line.at)}`;
  });
  sheet(`
    <div class="sheethead">
      <button class="round" id="detail-x" aria-label="Close">✕</button>
      <div class="title">${ED.typeLabel(entry.type)} details</div>
      <button class="round" id="detail-menu-btn" aria-label="Entry options" aria-haspopup="menu">⋯</button>
    </div>
    <div class="detail-menu-wrap">
      <div class="detail-menu" id="detail-menu" role="menu" hidden>
        <button data-detail-action="edit" role="menuitem">✎ Edit</button>
        <button data-detail-action="duplicate" role="menuitem">⧉ Duplicate</button>
        <button data-detail-action="share-chat" role="menuitem">💬 Share in chat</button>
        <button data-detail-action="delete" class="danger-item" role="menuitem">🗑 Delete</button>
      </div>
    </div>
    <div class="detail-card detail-hero">
      <div class="detail-cat"><span class="detail-cat-icon">${CAT_ICON[entry.category] || '🧾'}</span>
        <span>${esc(CAT_LABEL[entry.category] || 'Other')}</span>
        <span class="muted">· ${ED.typeLabel(entry.type)} · ${esc(d.list.name)}</span>
        ${entry.pending ? '<span class="pendingbadge">⏳ Waiting to sync</span>' : ''}
      </div>
      <h2 class="detail-title">${esc(entry.description)}</h2>
      <div class="detail-amount">${rsExact(entry.amount_paise)}</div>
      <p class="detail-paid">${payerVerb} <b>${esc(payerName)}</b> on ${fmtDate(entry.entry_date)}</p>
      <div class="detail-viewer ${viewer.tone}">${viewer.label}${viewer.amount_paise ? ' ' + rsExact(viewer.amount_paise) : ''}</div>
      ${entry.has_photo || entry.photo_data_url ? `<button type="button" class="detail-photo" onclick="openPhotoViewer('${entry.photo_data_url || `/api/lists/${d.list.id}/entries/${entry.id}/photo`}')"><img src="${entry.photo_data_url || `/api/lists/${d.list.id}/entries/${entry.id}/photo`}" alt="Receipt photo" loading="lazy"><span class="detail-photo-cap">Receipt photo · tap to open</span></button>` : ''}
    </div>
    <div class="detail-split-head">
      <b>Participants (${people.length})</b>
      <span class="muted">${ED.splitTypeLabel(entry.split_type)}</span>
    </div>
    <div class="detail-people">
      ${people.map((p) => `
      <div class="detail-person">
        ${avatar(p.name)}
        <div class="grow">
          <div class="detail-person-name">${esc(p.name)}
            ${p.is_you ? '<span class="you-badge">YOU</span>' : ''}
            ${p.is_payer ? `<span class="payer-badge">${entry.type === 'income' ? 'RECEIVED' : 'PAID'}</span>` : ''}
          </div>
          <div class="muted">${esc(p.share_label)}</div>
        </div>
        <b class="detail-person-amt">${rsExact(p.amount_paise)}</b>
      </div>`).join('')}
    </div>
    ${audit.length ? `<p class="muted detail-audit">${audit.join('<br>')}</p>` : ''}
    ${entry.pending ? '<p class="muted detail-audit">Saved on this phone — it will sync when internet returns.</p>' : ''}
  `);
  document.getElementById('detail-x').onclick = closeSheet;
  const menu = document.getElementById('detail-menu');
  document.getElementById('detail-menu-btn').onclick = (e) => { menu.hidden = !menu.hidden; if (!menu.hidden) positionMenuPanel(menu, e.currentTarget); };
  menu.querySelectorAll('[data-detail-action]').forEach((btn) => {
    btn.onclick = async () => {
      const action = btn.dataset.detailAction;
      menu.hidden = true;
      if (action === 'edit') { openEntrySheet(entry); return; }
      if (action === 'share-chat') {
        if (entry.pending) { toast('Wait for this entry to sync first'); return; }
        await openChat(d.list.id);
        await sendChatCard({ kind: 'expense', entry_id: entry.id, list_id: d.list.id });
        return;
      }
      if (action === 'duplicate') {
        openEntrySheet(entry, null, { duplicate: true });
        toast('Duplicate ready — date is today, check and tap Save');
        return;
      }
      if (action === 'delete') {
        if (!await confirmDialog({ title: 'Delete this entry?',
          body: 'It will stay in History.', confirmLabel: 'Delete', danger: true })) return;
        if (entry.pending) {
          await queueDelete(entry.client_uuid);
          closeSheet(); render();
          toast('Offline entry removed');
          return;
        }
        if (!requireOnline('Deleting a synced entry')) return;
        try {
          await api(`/api/lists/${d.list.id}/entries/${entry.id}`, { method: 'DELETE' });
          closeSheet();
          await openList(d.list.id); render();
          toast('Entry deleted');
        } catch (e) { toast(e.message); }
      }
    };
  });
}

// Delete list — DO warning. Pehli me poora nuksan saaf, dusri me exact
// list name type karna padega tabhi laal button chalega. Browser popup nahi.
function openDeleteListWarnings() {
  const d = state.list;
  if (!d) return;
  const entryCount = d.summary?.entry_count ?? d.entries.length;
  const unsettled = (d.payments || []).reduce((sum, x) => sum + x.amount_paise, 0);
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Delete this list?</div><span></span></div>
    <p class="sub">You are about to delete <b>${esc(d.list.name)}</b>.</p>
    <div class="warnstats">
      <div><span>Entries</span><b>${entryCount}</b></div>
      <div><span>Members</span><b>${d.members.length}</b></div>
      <div><span>Still unsettled</span><b class="${unsettled ? 'neg' : 'zero'}">${unsettled ? rs(unsettled) : 'Nothing — all settled ✓'}</b></div>
    </div>
    <p class="sub">${unsettled ? `<b class="neg">${rs(unsettled)} is still unsettled in this list.</b> ` : ''}All entries, settlements and history will be deleted for everyone. All ${d.members.length} member(s) will lose access to this list. <b>This cannot be undone.</b></p>
    <div class="confirm-btns">
      <button class="btn secondary" id="delete-cancel">Cancel</button>
      <button class="btn danger-solid" id="delete-continue">Continue</button>
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('delete-cancel').onclick = closeSheet;
  document.getElementById('delete-continue').onclick = () => openDeleteListFinal(d);
}

function openDeleteListFinal(d) {
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Last warning</div><span></span></div>
    <p class="sub">This will permanently delete <b>${esc(d.list.name)}</b> for everyone. There is no undo and no backup in the app.</p>
    <label>Type the list name to confirm: <b>${esc(d.list.name)}</b></label>
    <input id="delete-confirm-name" autocomplete="off" autocapitalize="off" spellcheck="false"
      placeholder="${esc(d.list.name)}">
    <div class="confirm-btns">
      <button class="btn secondary" id="delete-cancel">Cancel</button>
      <button class="btn danger-solid" id="delete-forever" disabled>Delete forever</button>
    </div>`);
  const input = document.getElementById('delete-confirm-name');
  const btn = document.getElementById('delete-forever');
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('delete-cancel').onclick = closeSheet;
  input.oninput = () => { btn.disabled = input.value.trim() !== d.list.name; };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !btn.disabled) btn.click(); };
  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      await api(`/api/lists/${d.list.id}`, { method: 'DELETE', body: { confirm_name: input.value.trim() } });
      closeSheet();
      state.lists = state.lists.filter((l) => l.id !== d.list.id);
      if (state.allDetails) state.allDetails = state.allDetails.filter((x) => x.list.id !== d.list.id);
      state.list = null; state.tab = 'lists'; state.menuOpen = false;
      saveSnapshot(); render();
      toast('List deleted');
      loadLists().then(render).catch(() => {});
    } catch (e) {
      toast(e.message);
      btn.disabled = input.value.trim() !== d.list.name;
      btn.textContent = 'Delete forever';
    }
  };
  setTimeout(() => input.focus(), 80);
}

// Leave list (non-owner): ek saaf confirm. Hisaab baki ho to server rokega.
async function openLeaveListConfirm() {
  const d = state.list;
  if (!d) return;
  const myNet = d.balances.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const balanceLine = myNet === 0
    ? 'Your balance in this list is settled.'
    : `Your balance is ${rs(myNet)} ${myNet > 0 ? 'to receive' : 'to pay'} — settle up first, then leave.`;
  if (!await confirmDialog({ title: `Leave "${d.list.name}"?`,
    body: `${balanceLine} You will lose access to this list and its entries. The list and other members stay as they are.`,
    confirmLabel: 'Leave list', danger: true })) return;
  try {
    await api(`/api/lists/${d.list.id}/leave`, { method: 'POST', body: {} });
    state.lists = state.lists.filter((l) => l.id !== d.list.id);
    if (state.allDetails) state.allDetails = state.allDetails.filter((x) => x.list.id !== d.list.id);
    state.list = null; state.tab = 'lists'; state.menuOpen = false;
    saveSnapshot(); render();
    toast(`You left "${d.list.name}"`);
    loadLists().then(render).catch(() => {});
  } catch (e) { toast(e.message); }
}

function qrSvg(text) {
  if (typeof window.qrcode !== 'function') {
    loadQr().then(() => {
      document.querySelectorAll('.qrbox[data-qr]').forEach((box) => { box.innerHTML = qrSvg(box.dataset.qr); });
    }).catch(() => {});
    return '<p class="muted">Making QR…</p>';
  }
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 8, scalable: true });
  } catch { return '<p class="muted">QR could not be made — copy and send the link instead.</p>'; }
}

async function openPdfReport() {
  const d = mergedListDetail(state.list);
  if (!d) return;
  // PDF seedha naye tab/viewer me khulega — share sheet nahi.
  // Popup blocker se bachne ke liye khaali tab tap ke saath hi (async kaam se
  // pehle) khol lo, PDF bante hi use usi tab me bhej do.
  const win = window.open('', '_blank');
  if (win) {
    try {
      win.document.write('<!doctype html><title>SabkaSplit PDF report</title>' +
        '<p style="font-family:system-ui;padding:24px">Making PDF report…</p>');
      win.document.close();
    } catch { /* kuch browser blob tab me likhne nahi dete — koi baat nahi */ }
  }
  toast('Making PDF report…');
  try {
    await loadPdf();
    const bytes = window.TKPDF.buildListPdfBytes({
      list: d.list, me: state.me, members: d.members, balances: d.balances,
      payments: d.payments, entries: d.entries, summary: d.summary,
      categoryLabels: CAT_LABEL, generatedAt: new Date(),
    });
    const filename = window.TKPDF.pdfFilename(d.list.name, new Date());
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    if (win && !win.closed) {
      win.location.href = url;
    } else {
      // Tab block ho gaya to link-click se naye tab me kholo; wo bhi na ho to
      // usi tab me kholo taaki PDF kam se kam dikhe to sahi.
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
    }
    // Viewer ko PDF padhne ka waqt do, phir blob URL saaf karo.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('PDF report opened ✓');
  } catch (e) {
    if (win && !win.closed) win.close();
    toast('PDF could not be made — check your internet and try again');
  }
}

function openInviteSheet() {
  const d = state.list;
  const link = `${location.origin}/join/${d.list.invite_token}`;
  const myNet = mergedListDetail(d).balances?.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const balanceText = myNet === 0 ? 'My balance in this list is settled.'
    : myNet > 0 ? `My balance in this list: I am owed ${rs(myNet)}.`
      : `My balance in this list: I owe ${rs(myNet)}.`;
  const shareText = `Join "${d.list.name}" on SabkaSplit. ${balanceText} Invite link: ${link}`;
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x">✕</button>
      <div class="title">Invite people</div><span></span></div>
    <div class="invite-hero">${listBadge(d.list, 'invite-list-badge')}
      <span class="invite-hero-main"><b>${esc(d.list.name)}</b>
      <small>Anyone with this link or QR can create an account and join this list.</small></span></div>
    <div class="qrbox invite-qr" data-qr="${esc(link)}">${qrSvg(link)}</div>
    <div class="invite-link-strip">
      <svg class="invite-link-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5.9"/><path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1L13 18.1"/></svg>
      <input readonly value="${esc(link)}" id="invite-link" aria-label="Invite link">
    </div>
    <div class="invite-actions">
      <button class="btn invite-copy-btn" id="copy-invite">Copy link</button>
      <a class="btn secondary invite-whatsapp-btn" target="_blank" rel="noopener"
         href="https://wa.me/?text=${encodeURIComponent(shareText)}">WhatsApp</a>
    </div>
    <p class="muted invite-note">Share it only with your people.</p>
    ${d.list.owner_id === state.me.id ? '<button type="button" class="invite-rotate" id="rotate-invite">Disable old link, make a new one</button>' : ''}
  `);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('copy-invite').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied'); }
    catch { document.getElementById('invite-link').select(); toast('Link selected — copy it'); }
  };
  const rot = document.getElementById('rotate-invite');
  if (rot) rot.onclick = async () => {
    if (!await confirmDialog({ title: 'Make a new invite link?',
      body: 'The old invite link will stop working.', confirmLabel: 'New link', danger: true })) return;
    try {
      const { invite_token } = await api(`/api/lists/${d.list.id}/invite/rotate`, { method: 'POST', body: {} });
      state.list.list.invite_token = invite_token;
      openInviteSheet(); toast('New link created');
    } catch (e) { toast(e.message); }
  };
}

// UPI link with exact remaining amount prefilled (mirrors src/money.js).
function upiPayLink(upiId, name, amountPaise, note) {
  if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/.test(String(upiId || '').trim())) return null;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return null;
  const params = new URLSearchParams({
    pa: String(upiId).trim(), pn: String(name || '').trim() || 'SabkaSplit',
    am: (amountPaise / 100).toFixed(2), cu: 'INR',
    tn: String(note || 'SabkaSplit settlement').slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}

function openPaySheet(fromId, toId, remainingPaise, { returnTab = null } = {}) {
  const d = state.list;
  const to = d.members.find((m) => m.id === toId);
  let payPaise = remainingPaise;
  const renderSheet = () => {
    const upiLink = upiPayLink(to?.upi_id, to?.name, payPaise, `SabkaSplit: ${d.list.name} settlement`);
    const partOpen = payPaise !== remainingPaise;
    const receiverMobile = window.TKBalances.normalizeMobileNumber(to?.mobile_number);
    sheet(`
    <div class="settle-sheet">
    <div class="sheethead settle-sheet-head"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="settle-sheet-title"><div class="title">Settle up</div><small>${esc(d.list.name)}</small></div><span></span></div>
    <section class="upi-hero" aria-label="Payment summary">
      <span class="upi-hero-label">Remaining to pay</span>
      <div class="upi-hero-amt">${rs(remainingPaise)}</div>
      <div class="upi-hero-to">${avatar(to?.name || '?')}<span>Pay to <b>${esc(to?.name || '')}</b></span></div>
      <small>Payment goes directly to their bank by UPI. SabkaSplit never holds your money.</small>
    </section>
    ${upiLink ? `
      <section class="upi-qr-section" aria-label="UPI QR code">
        <div class="upi-qr-heading"><b>Scan with any UPI app</b><span>Exact amount prefilled</span></div>
        <div class="qrbox upi-qr-card" data-qr="${esc(upiLink)}">${qrSvg(upiLink)}</div>
        <div class="upi-id-row"><span><small>UPI ID</small><b>${esc(to.upi_id)}</b></span>
          <button type="button" class="btn ghost upi-copy-id" id="copy-pay-upi-id">Copy</button></div>
        <p class="upi-pin-line">
          <svg class="upi-lock-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
          <span>Please verify <b>${rs(payPaise)}</b> and the receiver’s name in your UPI app before entering your PIN.</span></p>
        <p class="upi-scan-instruction">Scan to Pay (100% Safe)</p>
        <p class="muted upi-after-note upi-safety-note">This amount goes directly from one UPI account to the other. SabkaSplit is not involved in the payment, which is why it is 100% safe.</p>
      </section>`
      : `<section class="upi-missing-card" aria-label="UPI ID missing">
         <div class="upi-missing-icon" aria-hidden="true">!</div>
         <div><b>${esc(to?.name || 'They')} has not added a UPI ID yet</b>
         <p>A QR code cannot be created until they add it in Account → Your profile.</p></div>
         <div class="upi-missing-actions">
           <button class="btn secondary" id="ask-upi-sheet">${receiverMobile ? 'Ask on WhatsApp' : 'Copy reminder'}</button>
           <button class="btn ghost" id="copy-amount">Copy amount ${rs(payPaise)}</button>
         </div>
       </section>`}
    <section class="upi-part">
      <button type="button" class="upi-part-toggle" id="pay-amount-toggle" aria-expanded="${partOpen}" aria-controls="pay-amount-wrap">
        <span class="upi-part-main"><b>Change amount for part payment</b><small>Pay less than the full remaining amount</small></span>
        <span class="upi-part-chevron" aria-hidden="true">${partOpen ? '▴' : '▾'}</span></button>
      <div id="pay-amount-wrap" ${partOpen ? '' : 'hidden'}>
        <label for="pay-amount">Amount to pay now</label>
        <input id="pay-amount" type="number" inputmode="decimal" min="1" step="0.01"
          max="${(remainingPaise / 100).toFixed(2)}" value="${(payPaise / 100).toFixed(2)}">
        <small class="upi-part-help">The QR code will update automatically.</small>
      </div>
    </section>
    <div class="upi-mark-head"><span>Already paid?</span></div>
    <button class="btn secondary upi-mark-paid" id="mark-paid">✓ I have paid ${rs(payPaise)} — mark as paid</button>
    <p class="muted upi-after-note">${esc(to?.name || 'The receiver')} will be asked to confirm receipt.
      Any remaining amount will stay here with a new QR code.</p>
    </div>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const partToggle = document.getElementById('pay-amount-toggle');
    const partWrap = document.getElementById('pay-amount-wrap');
    partToggle.onclick = () => {
      const open = partWrap.hidden;
      partWrap.hidden = !open;
      partToggle.setAttribute('aria-expanded', String(open));
      partToggle.querySelector('.upi-part-chevron').textContent = open ? '▴' : '▾';
      if (open) document.getElementById('pay-amount')?.focus();
    };
    const amt = document.getElementById('pay-amount');
    amt.onchange = () => {
      const v = Math.round(Number(amt.value) * 100);
      if (!Number.isInteger(v) || v <= 0) { toast('Enter a valid amount'); return; }
      if (v > remainingPaise) { toast(`Remaining is only ${rs(remainingPaise)}`); return; }
      payPaise = v; renderSheet();
    };
    const copyBtn = document.getElementById('copy-amount');
    if (copyBtn) copyBtn.onclick = async () => {
      try { await navigator.clipboard.writeText((payPaise / 100).toFixed(2)); toast('Amount copied'); }
      catch { toast('Amount: ' + rs(payPaise)); }
    };
    const copyUpiBtn = document.getElementById('copy-pay-upi-id');
    if (copyUpiBtn) copyUpiBtn.onclick = async () => {
      try { await navigator.clipboard.writeText(to.upi_id); toast('UPI ID copied'); }
      catch { toast('UPI ID: ' + to.upi_id); }
    };
    const askUpiBtn = document.getElementById('ask-upi-sheet');
    if (askUpiBtn) askUpiBtn.onclick = async () => {
      const text = `Hi ${displayFirstName(to?.name || 'there')}, please add your UPI ID in SabkaSplit (Account → Your profile) so I can pay you ${rs(payPaise)} for our list "${d.list.name}". Thank you!`;
      const wa = window.TKBalances.whatsappLink(to?.mobile_number, text);
      if (wa) {
        const opened = window.open(wa, '_blank', 'noopener');
        if (!opened) window.location.href = wa;
        return;
      }
      try { await navigator.clipboard.writeText(text); toast('Reminder copied — paste it to ' + displayFirstName(to?.name || 'them')); }
      catch { toast(text); }
    };
    document.getElementById('mark-paid').onclick = async (event) => {
      if (!requireOnline('Marking a payment')) return;
      const markBtn = event.currentTarget;
      if (markBtn.disabled) return;
      const receiverName = to?.name || 'the receiver';
      const warning1 = await confirmDialog({
        title: 'Mark this payment as paid?',
        body: `You are marking ${rs(payPaise)} paid to ${receiverName} in ${d.list.name}. Only continue if you have actually paid this amount.`,
        confirmLabel: 'Yes, I paid',
        cancelLabel: 'Cancel',
      });
      if (!warning1) return;
      const warning2 = await confirmDialog({
        title: 'Final confirmation',
        body: `Mark ${rs(payPaise)} to ${receiverName} (${d.list.name}) as paid? ${receiverName} will be asked to confirm receipt.`,
        confirmLabel: 'Mark paid',
        cancelLabel: 'Cancel',
      });
      if (!warning2) return;
      markBtn.disabled = true;
      try {
        await api(`/api/lists/${d.list.id}/settlements`, {
          method: 'POST', body: { from_id: fromId, to_id: toId, amount_paise: payPaise },
        });
        closeSheet();
        if (returnTab === 'payments') {
          await refreshAllLists();
          state.tab = 'payments';
          render();
        } else {
          await openList(d.list.id); state.listTab = 'balance'; render();
        }
        toast('Marked as paid. Waiting for their confirmation.');
      } catch (e) { markBtn.disabled = false; toast(e.message); }
    };
  };
  renderSheet();
}

// Receiver side: apna QR dikhao, payer scan karke exact amount deta hai.
// Mark-paid payer hi karega, phir receiver yahi Balances par confirm karega.
function openReceiveQrSheet(fromId, toId, amountPaise) {
  const d = state.list;
  const from = d.members.find((m) => m.id === fromId);
  const link = upiPayLink(state.me.upi_id, state.me.name, amountPaise,
    `SabkaSplit: ${d.list.name} settlement`);
  sheet(`
    <div class="settle-sheet">
    <div class="sheethead settle-sheet-head"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="settle-sheet-title"><div class="title">Receive by UPI</div><small>${esc(d.list.name)}</small></div><span></span></div>
    <section class="upi-hero" aria-label="Amount to receive">
      <span class="upi-hero-label">Amount to receive</span>
      <div class="upi-hero-amt">${rs(amountPaise)}</div>
      <div class="upi-hero-to">${avatar(from?.name || '?')}<span>From <b>${esc(from?.name || 'them')}</b></span></div>
      <small>Ask them to scan this QR code. The exact amount is prefilled.</small>
    </section>
    ${link ? `<section class="upi-qr-section" aria-label="Your UPI QR code">
      <div class="upi-qr-heading"><b>Your UPI QR code</b><span>Exact amount prefilled</span></div>
      <div class="qrbox upi-qr-card" data-qr="${esc(link)}">${qrSvg(link)}</div>
      <div class="upi-id-row"><span><small>Your UPI ID</small><b>${esc(state.me.upi_id)}</b></span>
        <button type="button" class="btn ghost upi-copy-id" id="copy-upi-id">Copy</button></div>
      <p class="upi-scan-instruction">Scan to Pay (100% Safe)</p>
        <p class="muted upi-after-note upi-safety-note">This amount goes directly from one UPI account to the other. SabkaSplit is not involved in the payment, which is why it is 100% safe.</p>
      <p class="muted upi-after-note">After they pay and mark it as paid, please confirm receipt on the Settle up screen.</p>
      <div class="btnrow upi-receive-actions">
        <button class="btn secondary" id="copy-recv-amount">Copy amount</button>
      </div></section>`
      : `<section class="upi-missing-card" aria-label="UPI ID missing">
         <div class="upi-missing-icon" aria-hidden="true">!</div>
         <div><b>Your UPI ID is missing or invalid</b>
         <p>Add a valid UPI ID in Account → Your profile to create your QR code.</p></div>
         <div class="upi-missing-actions"><button class="btn" id="recv-add-upi">Add your UPI ID</button></div>
       </section>`}
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const copy = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast(text); }
  };
  document.getElementById('copy-upi-id')?.addEventListener('click', () =>
    copy(state.me.upi_id, 'UPI ID copied'));
  document.getElementById('copy-recv-amount')?.addEventListener('click', () =>
    copy((amountPaise / 100).toFixed(2), 'Amount copied: ' + rs(amountPaise)));
  document.getElementById('recv-add-upi')?.addEventListener('click', () => {
    closeSheet();
    state.tab = 'account'; state.accountView = 'profile'; state.profileEdit = true; render();
    document.querySelector('#account-form input[name="upi_id"]')?.focus();
  });
}

// Scan source choice — Android Chrome/TWA shows only gallery for a plain
// file input, so offer camera explicitly: capture=environment opens the
// camera; the gallery input has NO capture attribute. Same on iPhone.
function chooseScanSource(onFile, title = 'Scan bill') {
  document.getElementById('scan-source')?.remove();
  const div = document.createElement('div');
  div.className = 'sheet scansource'; div.id = 'scan-source';
  div.innerHTML = `<div class="panel scan-source-panel" role="dialog" aria-label="${title}">
    <div class="sheethead"><span></span><div class="title">${title}</div>
      <button class="round" id="scan-src-x" aria-label="Close">✕</button></div>
    <p class="scan-source-sub">${title === 'Upload Bill'
      ? 'Crop the bill first — only the cropped photo is compressed and saved with the entry.'
      : 'Crop the bill first — items and total are then read on your phone.'}</p>
    <div class="scan-source-actions">
      <button class="btn scan-source-btn" id="scan-src-camera"><span class="scan-source-ic" aria-hidden="true">📷</span><span>Take photo</span></button>
      <button class="btn secondary scan-source-btn" id="scan-src-gallery"><span class="scan-source-ic" aria-hidden="true">🖼</span><span>Choose from gallery</span></button>
    </div>
    <input type="file" id="scan-src-camera-file" accept="image/*" capture="environment" hidden>
    <input type="file" id="scan-src-gallery-file" accept="image/*" hidden>
    <p class="muted scan-source-note">Photo is compressed on your phone and saved with the entry.</p>
  </div>`;
  const close = () => div.remove();
  div.onclick = (e) => { if (e.target === div) close(); };
  div.querySelector('#scan-src-x').onclick = close;
  const wire = (btnId, inputId) => {
    const input = div.querySelector(inputId);
    div.querySelector(btnId).onclick = () => input.click();
    input.onchange = () => { const f = input.files?.[0]; close(); if (f) onFile(f); };
  };
  wire('#scan-src-camera', '#scan-src-camera-file');
  wire('#scan-src-gallery', '#scan-src-gallery-file');
  document.body.appendChild(div);
}



'use strict';
// ---------- RECEIPT CROP (auto-detect corners, drag adjust, perspective warp) ----------
async function warpReceiptCrop(file, corners) {
  // Sirf crop quad wala canvas banta hai; yahi preview/compress/upload hota
  // hai. Quad ke bahar ki table is canvas me aa hi nahi sakti, aur warp
  // fail ho to poori photo fallback nahi bhejti.
  await loadAutoCrop();
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url;
    });
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = img.naturalWidth; srcCanvas.height = img.naturalHeight;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0);
    const srcData = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const warped = window.TKAutoCrop.warpQuadPixels(
      srcData.data, srcCanvas.width, srcCanvas.height, corners);
    if (!warped) throw new Error('crop failed');
    const out = document.createElement('canvas');
    out.width = warped.width; out.height = warped.height;
    out.getContext('2d').putImageData(
      new ImageData(warped.data, warped.width, warped.height), 0, 0);
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function openReceiptCrop(file, onDone, onCancel, opts = {}) {
  // safeUpload (photo attach): Auto me detected quad hi crop hota hai;
  // poori photo sirf user ke Full photo tap par. Margin bahut halka hai
  // taaki table sides upload me na aayen.
  const safeUpload = !!opts.safeUpload;
  document.getElementById('receipt-crop')?.remove();
  const url = URL.createObjectURL(file);
  let mode = 'auto';
  const INSET = [{x:.05,y:.03},{x:.95,y:.03},{x:.95,y:.97},{x:.05,y:.97}];
  let corners = INSET.map((c) => ({ ...c }));
  let detected = null;      // auto-detect ka result (cache)
  let userTouched = false;  // user ne drag/Full kiya to detection override na kare
  const div = document.createElement('div');
  div.className = 'cropwrap'; div.id = 'receipt-crop';
  div.innerHTML = `<div class="crop-panel crop-panel-polish" role="dialog" aria-label="Crop receipt">
    <div class="crop-head">
      <button class="round" id="crop-x" aria-label="Cancel crop">✕</button>
      <div class="crop-toggle" role="group" aria-label="Crop mode">
        <button id="crop-auto" class="on">Auto</button><button id="crop-full">Full photo</button>
      </div><span style="width:38px"></span>
    </div>
    <p class="crop-hint" id="crop-hint">Finding the receipt…</p>
    <div class="crop-stage-wrap">
      <div class="crop-stage" id="crop-stage">
        <img id="crop-img" alt="Receipt photo">
        <svg id="crop-svg" preserveAspectRatio="none"><polygon id="crop-poly"></polygon></svg>
        ${corners.map((_, i) => `<button class="crop-handle" data-corner="${i}" aria-label="Receipt corner ${i+1}"></button>`).join('')}
      </div>
    </div>
    <div class="crop-actions">
      <button class="btn crop-go" id="crop-go">Crop receipt</button>
      <button class="btn secondary crop-cancel" id="crop-cancel">Cancel</button>
    </div>
  </div>`;
  document.body.appendChild(div);
  const img = div.querySelector('#crop-img');
  const stage = div.querySelector('#crop-stage');
  const close = () => { URL.revokeObjectURL(url); div.remove(); };
  const paint = () => {
    div.querySelector('#crop-poly').setAttribute('points', corners.map((c) => `${c.x*100},${c.y*100}`).join(' '));
    div.querySelector('#crop-svg').setAttribute('viewBox', '0 0 100 100');
    div.querySelectorAll('.crop-handle').forEach((h, i) => {
      h.style.left = (corners[i].x * 100) + '%'; h.style.top = (corners[i].y * 100) + '%';
    });
    div.querySelector('#crop-auto').classList.toggle('on', mode === 'auto');
    div.querySelector('#crop-full').classList.toggle('on', mode === 'full');
  };
  const hint = div.querySelector('#crop-hint');
  // Auto-detect: photo ko ~400px par downscale karke kinare dhundho
  // (public/autocrop.js). Mile to kone bill par chipak jate hain; na mile
  // to purana inset hi rehta hai — kabhi worse nahi. User drag kar chuka
  // ho to der se aaya result uske kone nahi badalta.
  // Detected kono ko kendra se halka bahar dhakelo (margin) taaki
  // bill ka kinara/text crop me na kate.
  const withMargin = (pts) => {
    if (!safeUpload) return pts.map((c) => ({ ...c }));
    const cx = pts.reduce((s, c) => s + c.x, 0) / 4;
    const cy = pts.reduce((s, c) => s + c.y, 0) / 4;
    return pts.map((c) => ({
      x: Math.max(0, Math.min(1, cx + (c.x - cx) * 1.005)),
      y: Math.max(0, Math.min(1, cy + (c.y - cy) * 1.005)),
    }));
  };
  const runAuto = async () => {
    if (detected) {
      corners = withMargin(detected);
      hint.textContent = 'Receipt detected — drag the corners to adjust';
      paint(); return;
    }
    try {
      await loadAutoCrop();
      const scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
      const cw = Math.max(40, Math.round(img.naturalWidth * scale));
      const ch = Math.max(40, Math.round(img.naturalHeight * scale));
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const cx2 = cv.getContext('2d', { willReadFrequently: true });
      cx2.drawImage(img, 0, 0, cw, ch);
      const found = window.TKAutoCrop.detectReceiptCorners(
        cx2.getImageData(0, 0, cw, ch).data, cw, ch);
      // Detector ka apna threshold paar karne wala moderate-confidence
      // quad bhi Auto me lagega; Full sirf user khud chune to.
      if (found) detected = found.corners;
    } catch { /* detector na chale to inset/full fallback */ }
    if (userTouched || mode !== 'auto' || !div.isConnected) return;
    if (detected) {
      corners = withMargin(detected);
      hint.textContent = 'Receipt detected — drag the corners to adjust';
      paint();
    } else {
      corners = INSET.map((c) => ({ ...c }));
      hint.textContent = 'Drag the corners to fit the receipt';
      paint();
    }
  };
  img.onload = () => {
    stage.style.setProperty('--crop-ar', String(img.naturalWidth / img.naturalHeight));
    paint();
    runAuto();
  };
  img.src = url;
  div.querySelector('#crop-auto').onclick = () => { mode = 'auto'; userTouched = false; paint(); runAuto(); };
  div.querySelector('#crop-full').onclick = () => { mode = 'full'; userTouched = true; corners = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]; hint.textContent = 'Full photo — no crop'; paint(); };
  const cancel = () => { close(); if (onCancel) onCancel(); };
  div.querySelector('#crop-x').onclick = cancel;
  div.querySelector('#crop-cancel').onclick = cancel;
  div.querySelectorAll('.crop-handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault(); handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = stage.getBoundingClientRect();
        const i = Number(handle.dataset.corner);
        corners[i] = {
          x: Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)),
          y: Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)),
        };
        mode = 'auto'; userTouched = true; paint();
      };
      const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  });
  div.querySelector('#crop-go').onclick = async () => {
    const btn = div.querySelector('#crop-go');
    btn.disabled = true; btn.textContent = 'Cropping…';
    try {
      const cropped = mode === 'full'
        ? await warpReceiptCrop(file, [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}])
        : await warpReceiptCrop(file, corners);
      close(); onDone(cropped);
    } catch { btn.disabled = false; btn.textContent = 'Crop receipt'; toast('Could not crop this photo — try Full photo'); }
  };
  paint();
}

// ---------- SCAN RECEIPT (on-device OCR, photo never uploaded) ----------
// Tesseract.js is lazy-loaded from CDN only when the user taps Scan, so the
// app shell stays light. OCR runs in the browser; only the parsed text
// fields fill the entry form. The user always reviews and taps ✓ to save.
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let tesseractPromise = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TESSERACT_CDN;
      script.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('load')));
      script.onerror = () => { tesseractPromise = null; reject(new Error('load')); };
      document.head.appendChild(script);
    });
  }
  return tesseractPromise;
}

// Prepare a bill photo for OCR. Two things matter on real bills:
// 1) Size: upscale small photos / downscale huge ones to ~2200px wide —
//    at 1600px the total line of a long thermal bill turns to mush.
// 2) Flat-field shadow removal: divide by a heavily blurred copy of the
//    image. A hand/phone shadow across the bill bottom (which garbled
//    "Sub Total / Gross Amount" into noise) mostly disappears.
// cropBottom=true prepares only the lower half (totals zone) for pass 2.
async function prepareBillImage(file, { variant = 'flat', cropBottom = false } = {}) {
  const isCanvas = typeof HTMLCanvasElement !== 'undefined' && file instanceof HTMLCanvasElement;
  const url = isCanvas ? null : URL.createObjectURL(file);
  try {
    const img = isCanvas ? file : await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const srcW = isCanvas ? img.width : img.naturalWidth;
    const srcFullH = isCanvas ? img.height : img.naturalHeight;
    const srcY = cropBottom ? Math.floor(srcFullH * 0.48) : 0;
    const srcH = srcFullH - srcY;
    // Gray at near-original width reads thermal totals best in testing;
    // flat/threshold variants go a little larger. Huge phone photos are
    // downscaled, small ones gently upscaled.
    const targetW = variant === 'gray' ? 1400 : 1800;
    const scale = Math.max(0.5, Math.min(1.2, targetW / srcW));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(srcW * scale);
    canvas.height = Math.round(srcH * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.filter = 'grayscale(1)';
    ctx.drawImage(img, 0, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height);
    ctx.filter = 'none';
    if (variant === 'gray') return canvas;
    // Blurred background via tiny downscale + smooth upscale.
    const small = document.createElement('canvas');
    small.width = Math.max(8, canvas.width >> 5);
    small.height = Math.max(8, canvas.height >> 5);
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = canvas.width; bgCanvas.height = canvas.height;
    const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });
    bgCtx.imageSmoothingEnabled = true;
    bgCtx.drawImage(small, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bg = bgCtx.getImageData(0, 0, canvas.width, canvas.height).data;
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      let v = Math.max(0, Math.min(255, (px[i] / Math.max(bg[i], 1)) * 225));
      if (variant === 'thresh') v = v > 175 ? 255 : 0;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

// Runs OCR; onProgress(percent, statusText). Returns parsed receipt fields.
// Pass 1: whole bill. If the total does not reconcile with subtotal+tax
// (shadow-garbled totals), pass 2 reads the bottom totals zone enlarged
// and the better-reconciled parse wins.
// Throws {code:'cancelled'|'timeout'|'load'|'ocr'} — caller shows the message.
async function scanReceiptFile(file, onProgress, registerCancel) {
  let worker = null;
  let cancelled = false;
  registerCancel(() => { cancelled = true; if (worker) worker.terminate().catch(() => {}); });
  onProgress(2, 'Loading scanner…');
  const [Tesseract] = await Promise.all([
    loadTesseract().catch(() => { throw { code: 'load' }; }),
    loadReceipt().catch(() => { throw { code: 'load' }; }),
  ]);
  if (cancelled) throw { code: 'cancelled' };
  onProgress(8, 'Reading bill…');
  worker = await Tesseract.createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress(Math.min(92, 15 + Math.round(m.progress * 25)), 'Reading bill…');
      else if (m.status && m.status.includes('loading')) onProgress(10, 'Loading scanner…');
    },
  }).catch(() => { throw { code: 'load' }; });
  const recognize = async (image) => {
    const result = await Promise.race([
      worker.recognize(image),
      new Promise((_, reject) => setTimeout(() => reject({ code: 'timeout' }), 90000)),
    ]);
    if (cancelled) throw { code: 'cancelled' };
    return result?.data?.text || '';
  };
  try {
    // PSM 6 keeps receipt lines intact (default PSM 3 splits columns and
    // loses the totals column on long thermal bills).
    try { await worker.setParameters({ tessedit_pageseg_mode: '6' }); } catch {}
    // Multi-variant voting: same bill read 2-3 ways; arithmetic +
    // consensus decide. Stop early only on a reconciled, named parse.
    const variants = [
      { variant: 'gray', label: 'Reading bill…' },
      { variant: 'flat', label: 'Checking total…' },
      { variant: 'thresh', cropBottom: true, label: 'Checking total…' },
    ];
    const parses = [];
    for (let i = 0; i < variants.length; i++) {
      if (cancelled) throw { code: 'cancelled' };
      onProgress(15 + i * 28, variants[i].label);
      const image = await prepareBillImage(file, variants[i]).catch(() => (i === 0 ? file : null));
      if (!image) continue;
      const parsed = window.TKReceipt.parseReceiptText(await recognize(image));
      parses.push(parsed);
      if (parsed.reconciled && parsed.confidence === 'high' && parsed.description
        && parsed.items && parsed.items.length >= 2
        && Math.abs((parsed.computed_total_paise || 0) - parsed.amount_paise) <= 200) break;
      if (i === 1) {
        const combined = window.TKReceipt.combineReceiptParses(parses);
        if (combined.reconciled && combined.consensus >= 2 && combined.items && combined.items.length >= 2) break;
      }
    }
    if (!parses.length) throw { code: 'ocr' };
    return window.TKReceipt.combineReceiptParses(parses);
  } catch (err) {
    if (cancelled) throw { code: 'cancelled' };
    throw err && err.code ? err : { code: 'ocr' };
  } finally {
    if (worker) worker.terminate().catch(() => {});
  }
}

const SCAN_ERRORS = {
  load: 'Scanner could not load — check your internet and try again, or enter it manually.',
  timeout: 'Scanning took too long. Try a clearer, closer photo, or enter it manually.',
  ocr: 'Could not read this photo. Try a clearer photo in good light, or enter it manually.',
  cancelled: 'Scan cancelled.',
};


// ---------- Cashbook ----------
// Books list -> book home (cash in hand/today/entries) -> OUT/IN entry
// calculator ke saath -> reports/PDF. Members/invite/chat split list wala
// hi system hai (book ek list kind hai), split balances me book nahi aata.
const cashToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cashbookUnread = () => (state.cashbooks || []).reduce((a, b) => a + (b.chat_unread_count || 0), 0);
function cashSummaryLocal(entries, opening) {
  const t = cashToday();
  const sum = (fn) => entries.filter(fn).reduce((a, e) => a + Number(e.amount_paise || 0), 0);
  const totalIn = sum((e) => e.type === 'in'), totalOut = sum((e) => e.type === 'out');
  const cashIn = sum((e) => e.type === 'in' && e.mode === 'cash');
  const cashOut = sum((e) => e.type === 'out' && e.mode === 'cash');
  const todayIn = sum((e) => e.entry_date === t && e.type === 'in');
  const todayOut = sum((e) => e.entry_date === t && e.type === 'out');
  return {
    opening_balance_paise: Number(opening || 0), total_in_paise: totalIn, total_out_paise: totalOut,
    net_balance_paise: Number(opening || 0) + totalIn - totalOut,
    cash_in_hand_paise: Number(opening || 0) + cashIn - cashOut,
    online_balance_paise: (totalIn - cashIn) - (totalOut - cashOut),
    today_in_paise: todayIn, today_out_paise: todayOut, today_balance_paise: todayIn - todayOut,
    entry_count: entries.length,
  };
}
function mergeCashPending(detail) {
  if (!detail) return detail;
  const serverUuids = new Set(detail.entries.map((e) => e.client_uuid).filter(Boolean));
  const pending = state.pending.filter((x) => x.kind === 'cashbook'
    && x.list_id === detail.cashbook.id && !serverUuids.has(x.client_uuid));
  if (!pending.length) return detail;
  const entries = [...pending.map((x) => ({ ...x.entry, pending: true })), ...detail.entries]
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at || 0) - (a.created_at || 0));
  return { ...detail, entries, summary: cashSummaryLocal(entries, detail.cashbook.opening_balance_paise) };
}
async function loadCashbooks(fresh = false) {
  const { cashbooks } = await api(`/api/cashbooks?today=${cashToday()}`, { fresh });
  state.cashbooks = cashbooks; saveSnapshot();
  if (state.openCashbookId) {
    const id = state.openCashbookId; state.openCashbookId = null;
    await openCashbook(id);
  }
  return cashbooks;
}
async function openCashbook(id, { fresh = false } = {}) {
  const detail = await api(`/api/cashbooks/${id}?today=${cashToday()}`, { fresh });
  state.cashbook = detail; saveSnapshot();
  return detail;
}
const cashModeLabel = (m) => m === 'online' ? 'Online' : 'Cash';
function cashEntryRow(e) {
  const isIn = e.type === 'in';
  return `<button type="button" class="cash-entry" data-cash-entry="${esc(e.id)}">
    <span class="cash-entry-ic ${isIn ? 'in' : 'out'}" aria-hidden="true">${isIn ? '↓' : '↑'}</span>
    <span class="cash-entry-main"><b>${esc(e.note || (isIn ? 'Cash in' : 'Cash out'))}${e.has_photo || e.photo_data_url ? ' <span class="cash-photo-ic" aria-label="Bill photo attached">🖼</span>' : ''}</b>
      <small>${cashModeLabel(e.mode)} · ${esc(e.creator_name || '')}${e.pending ? ' · ⏳ Waiting to sync' : ''}</small></span>
    <span class="cash-entry-amt ${isIn ? 'pos' : 'neg'}">${isIn ? '+' : '−'}${rs(e.amount_paise)}</span>
  </button>`;
}
function viewCashbook() {
  if (!state.cashbook) {
    const books = state.cashbooks;
    return `<div class="stickyhead"><div class="topline"><span class="hello grow">📒 Cashbook</span>${refreshButtonHtml()}</div>
      <p class="muted cash-sub">Daily cash in and out — with members, chat and reports.</p></div>
      ${books === null ? '<p class="boot">Loading cash books…</p>' : books.length ? books.map((b) => `
        <button type="button" class="cash-book-card" data-open-cashbook="${esc(b.id)}">
          <span class="cash-book-top"><span class="listbadge">📒</span>
            <span class="cash-book-main"><b>${esc(b.name)}</b>
            <small>${b.member_count} ${b.member_count === 1 ? 'member' : 'members'} · ${b.entry_count} entries${b.chat_unread_count ? ` · 💬 ${b.chat_unread_count} new` : ''}</small></span>
            <span class="cash-book-bal"><small>Cash in hand</small><b class="${balClass(b.cash_in_hand_paise)}">${rsSigned(b.cash_in_hand_paise)}</b></span></span>
          <span class="cash-book-stats"><span>Today <b class="${balClass(b.today_balance_paise)}">${rsSigned(b.today_balance_paise)}</b></span>
            <span class="pos">IN ${rs(b.today_in_paise)}</span><span class="neg">OUT ${rs(b.today_out_paise)}</span></span>
        </button>`).join('')
        : `<div class="empty"><div class="empty-ic">📒</div><b>No cash book yet</b>
           <p>Make one for your shop, hospital counter or home cash.</p>
           <button class="btn" id="cash-new-book">New cash book</button></div>`}
      ${books?.length ? '<button class="btn secondary cash-new-btn" id="cash-new-book">+ New cash book</button>' : ''}`;
  }
  const d = mergeCashPending(state.cashbook);
  const b = d.cashbook, s = d.summary;
  const head = `<div class="stickyhead cash-sticky">
    <div class="topline"><button type="button" class="iconcircle" id="cash-back" aria-label="Back to cash books">←</button>
      <span class="hello grow cash-title">📒 ${esc(b.name)}</span>${refreshButtonHtml()}
      <button type="button" class="iconcircle" id="cash-menu-btn" aria-label="Cash book options" aria-haspopup="menu">⋯</button></div>
    <div class="cash-actions">
      <button type="button" class="chipbtn" id="cash-members">👥 Members (${d.members.length})</button>
      <button type="button" class="chipbtn" id="cash-invite">🔗 Invite</button>
      <button type="button" class="chipbtn" id="cash-chat">💬 Chat${d.chat?.unread_count ? ` (${d.chat.unread_count})` : ''}</button>
      <button type="button" class="chipbtn ${state.cashbookView === 'reports' ? 'primary' : ''}" id="cash-reports">📊 Reports</button>
    </div></div>`;
  if (state.cashbookView === 'reports') return head + viewCashReports(d);
  const q = state.cashSearch.trim().toLowerCase();
  const entries = q ? d.entries.filter((e) => (e.note || '').toLowerCase().includes(q)
    || String(e.amount_paise / 100).includes(q) || (e.creator_name || '').toLowerCase().includes(q)) : d.entries;
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.entry_date)) groups.set(e.entry_date, []);
    groups.get(e.entry_date).push(e);
  }
  const dayHtml = [...groups.entries()].map(([date, rows]) => {
    const net = rows.reduce((a, e) => a + (e.type === 'in' ? e.amount_paise : -e.amount_paise), 0);
    return `<div class="datehead cash-dayhead"><span>${date === cashToday() ? 'Today · ' : ''}${fmtDate(date)}</span>
      <b class="${balClass(net)}">${rsSigned(net)}</b></div>
      <div class="card cash-entries">${rows.map(cashEntryRow).join('')}</div>`;
  }).join('');
  return `${head}
    <div class="cash-hero">
      <small>Cash in hand</small><b>${rsSigned(s.cash_in_hand_paise)}</b>
      <span>Net balance ${rsSigned(s.net_balance_paise)} · Online ${rsSigned(s.online_balance_paise)}</span>
      <div class="cash-hero-stats">
        <span><small>Today's balance</small><b>${rsSigned(s.today_balance_paise)}</b></span>
        <span><small>Today IN</small><b class="cash-in-text">${rs(s.today_in_paise)}</b></span>
        <span><small>Today OUT</small><b class="cash-out-text">${rs(s.today_out_paise)}</b></span>
      </div>
    </div>
    <div class="cash-search"><span aria-hidden="true">🔍</span>
      <input id="cash-search" type="search" placeholder="Search note, amount or member" value="${esc(state.cashSearch)}" aria-label="Search cash entries">
      ${state.cashSearch ? '<button type="button" id="cash-search-clear" aria-label="Clear search">✕</button>' : ''}</div>
    ${entries.length ? dayHtml : `<div class="empty"><div class="empty-ic">📒</div>
      <b>${q ? 'No entries match' : 'No entries yet'}</b>
      <p>${q ? 'Try a different note or amount.' : 'Tap Cash IN or Cash OUT below to add the first entry.'}</p></div>`}
    <div class="cash-inout-bar">
      <button type="button" class="cash-out-btn" id="cash-add-out">↑ Cash OUT</button>
      <button type="button" class="cash-in-btn" id="cash-add-in">↓ Cash IN</button>
    </div>`;
}
function viewCashReports(d) {
  const to = state.cashTo || cashToday();
  const from = state.cashFrom || (to.slice(0, 8) + '01');
  const r = state.cashReport;
  return `<div class="card cash-report-card">
      <b>Report</b>
      <div class="cash-report-dates">
        <label>From<input type="date" id="cash-from" value="${from}"></label>
        <label>To<input type="date" id="cash-to" value="${to}"></label>
      </div>
      <div class="btnrow"><button class="btn secondary" id="cash-report-show">Show report</button>
      <button class="btn" id="cash-report-pdf">PDF report</button></div>
    </div>
    ${r ? `<div class="cash-hero cash-report-hero">
        <small>Net balance · ${fmtDate(r.from)} – ${fmtDate(r.to)}</small>
        <b>${rsSigned(r.net_balance_paise)}</b>
        <span>Total IN ${rs(r.total_in_paise)} − Total OUT ${rs(r.total_out_paise)}</span>
        <div class="cash-hero-stats">
          <span><small>Opening</small><b>${rsSigned(r.opening_balance_paise)}</b></span>
          <span><small>Closing</small><b>${rsSigned(r.closing_balance_paise)}</b></span>
          <span><small>Entries</small><b>${r.entry_count}</b></span>
        </div></div>
      ${r.days.length ? `<div class="datehead">Day by day</div><div class="card cash-entries">
        ${r.days.map((day) => `<div class="cash-day-row">
          <span class="cash-entry-main"><b>${fmtDate(day.date)}</b>
          <small>${day.entry_count} entries · Closing ${rsSigned(day.running_balance_paise)}</small></span>
          <span class="cash-day-amts"><b class="pos">+${rs(day.total_in_paise)}</b>
          <b class="neg">−${rs(day.total_out_paise)}</b></span></div>`).join('')}</div>`
        : '<div class="empty"><div class="empty-ic">📊</div><b>No entries in this range</b></div>'}`
      : '<p class="muted cash-report-hint">Choose dates and tap Show report. PDF uses the same dates.</p>'}
    <button class="btn ghost cash-back-home" id="cash-reports-back">← Back to entries</button>`;
}
async function loadCashReport() {
  const from = document.getElementById('cash-from')?.value || state.cashFrom;
  const to = document.getElementById('cash-to')?.value || state.cashTo;
  if (!from || !to || from > to) { toast('Choose a valid date range'); return null; }
  state.cashFrom = from; state.cashTo = to;
  const { report } = await api(`/api/cashbooks/${state.cashbook.cashbook.id}/report?from=${from}&to=${to}`);
  state.cashReport = report;
  return report;
}
async function openCashPdf() {
  const win = window.open('', '_blank');
  if (win) { try { win.document.write('<!doctype html><title>SabkaSplit Cashbook PDF</title><p style="font-family:system-ui;padding:24px">Making PDF report…</p>'); win.document.close(); } catch {} }
  try {
    const report = state.cashReport || await loadCashReport();
    if (!report) { if (win && !win.closed) win.close(); return; }
    await loadPdf();
    const bytes = window.TKPDF.buildCashbookPdfBytes({
      book: state.cashbook.cashbook, report, generatedAt: new Date(),
    });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    if (win && !win.closed) win.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      a.download = window.TKPDF.cashbookPdfFilename(state.cashbook.cashbook.name, new Date());
      document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('PDF report opened ✓');
  } catch (e) {
    if (win && !win.closed) win.close();
    toast(e.message || 'PDF could not be made — try again');
  }
}
function openNewCashbookSheet() {
  if (!requireOnline('Creating a cash book')) return;
  if (!state.friends) loadFriends().catch(() => {});
  const chosen = new Set();
  const drawFriends = () => {
    const box = document.getElementById('cb-friends');
    if (!box) return;
    const friends = state.friends?.friends || [];
    box.innerHTML = friends.length ? friends.map((u) => `
      <button type="button" class="friend-chip ${chosen.has(u.id) ? 'on' : ''}" data-cb-friend="${esc(u.id)}">
        ${avatar(u.name)}<span>${esc(u.name)}</span>${chosen.has(u.id) ? '<b>✓</b>' : ''}</button>`).join('')
      : '<p class="muted">No friends yet — invite by link after creating.</p>';
    box.querySelectorAll('[data-cb-friend]').forEach((b) => b.onclick = () => {
      chosen.has(b.dataset.cbFriend) ? chosen.delete(b.dataset.cbFriend) : chosen.add(b.dataset.cbFriend);
      drawFriends();
    });
  };
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">New cash book</div><span></span></div>
    <label>Cash book name</label>
    <input id="cb-name" placeholder="e.g. Hospital counter, Shop cash" maxlength="80" autocomplete="off">
    <label>Opening balance (₹)</label>
    <input id="cb-opening" inputmode="decimal" placeholder="0">
    <p class="muted">Cash already in hand when this book starts. Leave 0 for a fresh book.</p>
    <label>Add friends (optional)</label><div id="cb-friends" class="friend-chips"></div>
    <div style="height:14px"></div>
    <button class="btn" id="cb-create" style="width:100%">Create cash book</button>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  drawFriends();
  if (!state.friends) loadFriends().then(drawFriends).catch(() => {});
  document.getElementById('cb-create').onclick = async (e) => {
    const name = document.getElementById('cb-name').value.trim();
    if (name.length < 2) { toast('Enter a cash book name'); return; }
    const openingRaw = document.getElementById('cb-opening').value.trim();
    const opening = openingRaw ? calcPaise(openingRaw) : 0;
    const restore = setButtonBusy(e.currentTarget, 'Creating…');
    if (!restore) return;
    try {
      const { cashbook } = await api('/api/cashbooks', { method: 'POST',
        body: { name, opening_balance_paise: opening, friend_ids: [...chosen] } });
      closeSheet(); toast(`Cash book "${cashbook.name}" created ✓`);
      state.tab = 'cashbook'; state.cashbookView = 'home'; state.cashReport = null;
      await loadCashbooks(true); await openCashbook(cashbook.id, { fresh: true }); render();
    } catch (err) { restore(); toast(err.message); }
  };
}
function openCashEntrySheet(type = 'in', existing = null) {
  const book = state.cashbook?.cashbook;
  if (!book) return;
  let draft = existing ? {
    type: existing.type, amount: String(existing.amount_paise / 100),
    mode: existing.mode, note: existing.note || '', entry_date: existing.entry_date,
  } : { type, amount: '', mode: 'cash', note: '', entry_date: cashToday() };
  let photo = existing?.photo_data_url
    ? { data_url: existing.photo_data_url, mime: existing.photo_mime || 'image/jpeg' }
    : (existing?.has_photo ? 'existing' : null);
  let photoBusy = false;
  const clientUuid = existing?.client_uuid || newClientUuid();
  const draw = () => {
    const isIn = draft.type === 'in';
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">${existing ? 'Edit entry' : 'New entry'} · ${esc(book.name)}</div>
        <button class="savepill" id="cash-save">Save</button></div>
      <div class="seg cash-type-seg" role="group" aria-label="Entry type">
        <button type="button" data-cash-type="out" class="cash-type-out ${!isIn ? 'on' : ''}">↑ Cash OUT</button>
        <button type="button" data-cash-type="in" class="cash-type-in ${isIn ? 'on' : ''}">↓ Cash IN</button>
      </div>
      <label>Amount (₹)</label>
      <input id="cash-amount" class="cash-amount-input ${isIn ? 'in' : 'out'}" inputmode="decimal"
        placeholder="0" value="${esc(draft.amount)}" aria-label="Amount in rupees">
      <div class="cash-calc" aria-label="Calculator">
        ${['C','M+','M−','⌫','7','8','9','÷','4','5','6','×','1','2','3','−','%','0','.','+']
          .map((k) => `<button type="button" data-cash-key="${k}" class="${'C⌫÷×−+%'.includes(k) ? 'op' : ''}">${k}</button>`).join('')}
      </div>
      <div class="seg cash-mode-seg" role="group" aria-label="Payment mode">
        <button type="button" data-cash-mode="cash" class="${draft.mode === 'cash' ? 'on' : ''}">💵 Cash</button>
        <button type="button" data-cash-mode="online" class="${draft.mode === 'online' ? 'on' : ''}">📱 Online</button>
      </div>
      <label>Note</label>
      <input id="cash-note" placeholder="Item name, bill no., quantity…" maxlength="300" value="${esc(draft.note)}">
      <label>Date</label>
      <input id="cash-date" type="date" value="${draft.entry_date}">
      <label>Bill photo (optional)</label>
      <div id="cash-photo-row">${photoBusy ? '<p class="muted">Attaching photo…</p>'
        : photo && photo !== 'removed' ? `<div class="cash-photo-preview">
            ${photo === 'existing' ? `<img src="/api/cashbooks/${book.id}/entries/${existing.id}/photo" alt="Bill photo">`
              : `<img src="${photo.data_url}" alt="Bill photo">`}
            <span><button type="button" class="btn secondary" id="cash-photo-change">Change</button>
            <button type="button" class="btn danger" id="cash-photo-remove">Remove</button></span></div>`
        : '<button type="button" class="btn secondary" id="cash-photo-add" style="width:100%">🧾 Attach bill photo</button>'}</div>
      ${existing && !existing.pending ? `<div class="btnrow cash-entry-actions">
        <button type="button" class="btn secondary" id="cash-share-chat">💬 Share in chat</button>
        <button type="button" class="btn danger" id="cash-delete-entry">Delete entry</button></div>` : ''}
      ${existing?.pending ? '<p class="muted">⏳ This entry is waiting to sync. It will save online automatically.</p>' : ''}`);
    bind();
  };
  const readDraft = () => {
    draft.amount = document.getElementById('cash-amount')?.value ?? draft.amount;
    draft.note = document.getElementById('cash-note')?.value ?? draft.note;
    draft.entry_date = document.getElementById('cash-date')?.value || draft.entry_date;
  };
  async function attach(file) {
    if (!file || photoBusy) return;
    readDraft(); photoBusy = true; draw();
    try {
      const cropped = await new Promise((resolve) => {
        if (typeof openReceiptCrop === 'function') openReceiptCrop(file, resolve, () => resolve(null), { safeUpload: true });
        else resolve(file);
      });
      if (!cropped) return;
      photo = await window.TKPhoto.compressReceiptPhoto(cropped);
      toast('Bill photo attached ✓');
    } catch (e) { toast(e.message || 'Could not attach this photo'); }
    finally { photoBusy = false; if (document.getElementById('cash-photo-row')) draw(); }
  }
  function bind() {
    document.getElementById('sheet-x').onclick = closeSheet;
    document.querySelectorAll('[data-cash-type]').forEach((b) => b.onclick = () => { readDraft(); draft.type = b.dataset.cashType; draw(); });
    document.querySelectorAll('[data-cash-mode]').forEach((b) => b.onclick = () => { readDraft(); draft.mode = b.dataset.cashMode; draw(); });
    const amountEl = document.getElementById('cash-amount');
    amountEl.oninput = () => { draft.amount = amountEl.value; };
    document.querySelectorAll('[data-cash-key]').forEach((b) => b.onclick = () => {
      const k = b.dataset.cashKey;
      let v = amountEl.value;
      if (k === 'C') v = '';
      else if (k === '⌫') v = v.slice(0, -1);
      else if (k === 'M+' || k === 'M−') {
        const cur = calcPaise(v) / 100;
        const mem = Number(sessionStorage.getItem('cash-calc-memory') || 0);
        sessionStorage.setItem('cash-calc-memory', String(k === 'M+' ? mem + cur : mem - cur));
        toast(`Memory ${rs(Math.round((k === 'M+' ? mem + cur : mem - cur) * 100))}`);
        return;
      } else if (k === '%') { const n = calcPaise(v); v = n ? String(n / 10000) : v; }
      else v += k;
      amountEl.value = v; draft.amount = v; amountEl.focus();
    });
    const add = document.getElementById('cash-photo-add');
    if (add) add.onclick = () => { readDraft(); chooseScanSource(attach, 'Attach bill'); };
    const change = document.getElementById('cash-photo-change');
    if (change) change.onclick = () => { readDraft(); chooseScanSource(attach, 'Attach bill'); };
    const remove = document.getElementById('cash-photo-remove');
    if (remove) remove.onclick = () => { readDraft(); photo = existing ? 'removed' : null; draw(); };
    const share = document.getElementById('cash-share-chat');
    if (share) share.onclick = async () => {
      try {
        await api(`/api/cashbooks/${book.id}/entries/${existing.id}/share-chat`, { method: 'POST', body: {} });
        closeSheet(); toast('Shared in cash book chat ✓');
      } catch (e) { toast(e.message); }
    };
    const del = document.getElementById('cash-delete-entry');
    if (del) del.onclick = async () => {
      if (!await confirmDialog({ title: 'Delete this entry?',
        body: `${existing.type === 'in' ? 'Cash IN' : 'Cash OUT'} ${rs(existing.amount_paise)}${existing.note ? ' · ' + existing.note : ''} will be removed and balances will change.`,
        confirmLabel: 'Delete entry', danger: true })) return;
      try {
        await api(`/api/cashbooks/${book.id}/entries/${existing.id}`, { method: 'DELETE', body: {} });
        closeSheet(); toast('Entry deleted');
        await openCashbook(book.id, { fresh: true }); await loadCashbooks(true); render();
      } catch (e) { toast(e.message); }
    };
    document.getElementById('cash-save').onclick = async (e) => {
      readDraft();
      const amountPaise = calcPaise(draft.amount);
      if (!amountPaise || amountPaise <= 0) { toast('Enter a valid amount'); return; }
      if (!draft.entry_date) { toast('Choose a date'); return; }
      const payload = { type: draft.type, amount_paise: amountPaise, mode: draft.mode,
        note: draft.note.trim(), entry_date: draft.entry_date, client_uuid: clientUuid };
      if (photo === 'removed') payload.photo = { remove: true };
      else if (photo && photo !== 'existing') payload.photo = window.TKPhoto.photoPayload(photo);
      const restore = setButtonBusy(e.currentTarget, 'Saving…');
      if (!restore) return;
      try {
        if (existing && !existing.pending) {
          await api(`/api/cashbooks/${book.id}/entries/${existing.id}`, { method: 'PATCH', body: payload, timeoutMs: 60000 });
          toast('Entry saved ✓');
        } else if (!isOnline()) {
          const entry = { id: 'pending-' + clientUuid, list_id: book.id, ...payload,
            description: payload.note || (payload.type === 'in' ? 'Cash IN' : 'Cash OUT'),
            creator_name: state.me.name, created_by: state.me.id, created_at: Date.now(),
            has_photo: Boolean(payload.photo), photo_data_url: photo?.data_url || null, pending: true };
          await queuePut({ kind: 'cashbook', client_uuid: clientUuid, list_id: book.id,
            list_name: book.name, user_id: state.me.id, payload, entry, created_at: Date.now(), status: 'waiting' });
          toast('Saved on this phone — will sync when internet returns');
        } else {
          await api(`/api/cashbooks/${book.id}/entries`, { method: 'POST', body: payload, timeoutMs: 60000 });
          toast(draft.type === 'in' ? 'Cash IN saved ✓' : 'Cash OUT saved ✓');
        }
        closeSheet();
        if (isOnline()) { await openCashbook(book.id, { fresh: true }); await loadCashbooks(true); }
        render();
      } catch (err) { restore(); toast(err.message); }
    };
  }
  draw();
}
function openCashMembersSheet() {
  const d = state.cashbook;
  if (!d) return;
  const memberIds = new Set(d.members.map((m) => m.id));
  const addable = (state.friends?.friends || []).filter((u) => !memberIds.has(u.id));
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Members · ${esc(d.cashbook.name)}</div><span></span></div>
    <div class="card">${d.members.map((m) => `<div class="payrow personrow"><div class="personinfo">${avatar(m.name)}
      <span class="persontext"><b class="truncate">${esc(m.name)}</b>
      <span class="muted truncate">@${esc(m.username || '')}${m.id === state.me.id ? ' (you)' : ''}</span></span></div>
      <span class="muted nowrap">${m.role}</span></div>`).join('')}</div>
    <div class="datehead">Add a friend</div>
    ${addable.length ? addable.map((u) => `<div class="payrow personrow"><div class="personinfo">${avatar(u.name)}
      <span class="persontext"><b class="truncate">${esc(u.name)}</b>
      <span class="muted truncate">@${esc(u.username)}</span></span></div>
      <button class="btn nowrap" data-cash-add-member="${esc(u.id)}">Add</button></div>`).join('')
      : '<p class="muted">All your friends are already in this cash book.</p>'}
    <div class="datehead">Or add by username</div>
    <div class="searchrow" style="grid-template-columns:1fr 92px">
      <input id="cash-add-member-q" placeholder="Exact username…" autocapitalize="none">
      <button class="btn" id="cash-add-member-btn">Add</button></div>
    <p class="muted">Members can add entries and use this book's chat.</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const add = async (body, btn) => {
    const restore = setButtonBusy(btn, 'Adding…');
    if (!restore) return;
    try {
      const { member } = await api(`/api/lists/${d.cashbook.id}/members`, { method: 'POST', body });
      closeSheet(); toast(`${member.name} added to ${d.cashbook.name}`);
      await openCashbook(d.cashbook.id, { fresh: true }); render();
    } catch (e) { restore(); toast(e.message); }
  };
  document.querySelectorAll('[data-cash-add-member]').forEach((b) =>
    b.onclick = () => add({ user_id: b.dataset.cashAddMember }, b));
  document.getElementById('cash-add-member-btn').onclick = (e) => {
    const q = document.getElementById('cash-add-member-q').value.trim();
    if (q) add({ username: q }, e.currentTarget);
  };
}
function openCashInviteSheet() {
  const b = state.cashbook?.cashbook;
  if (!b) return;
  const link = `${location.origin}/join/${b.invite_token}`;
  const shareText = `Join the "${b.name}" cash book on SabkaSplit. Invite link: ${link}`;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Invite people</div><span></span></div>
    <div class="invite-hero"><span class="listbadge invite-list-badge">📒</span>
      <span class="invite-hero-main"><b>${esc(b.name)}</b>
      <small>Anyone with this link or QR can create an account and join this cash book.</small></span></div>
    <div class="qrbox invite-qr" data-qr="${esc(link)}">${qrSvg(link)}</div>
    <div class="invite-link-strip"><input readonly value="${esc(link)}" id="cash-invite-link" aria-label="Invite link"></div>
    <div class="invite-actions">
      <button class="btn invite-copy-btn" id="cash-copy-invite">Copy link</button>
      <a class="btn secondary invite-whatsapp-btn" target="_blank" rel="noopener"
        href="https://wa.me/?text=${encodeURIComponent(shareText)}">WhatsApp</a>
    </div>
    <p class="muted invite-note">Share it only with your people.</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('cash-copy-invite').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied'); }
    catch { document.getElementById('cash-invite-link').select(); toast('Link selected — copy it'); }
  };
}
function openCashBookMenu() {
  const d = state.cashbook;
  if (!d) return;
  const b = d.cashbook, isOwner = b.owner_id === state.me.id;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Cash book options</div><span></span></div>
    ${isOwner ? `<label>Cash book name</label><input id="cb-edit-name" value="${esc(b.name)}" maxlength="80">
    <label>Opening balance (₹)</label><input id="cb-edit-opening" inputmode="decimal" value="${b.opening_balance_paise / 100}">
    <div style="height:12px"></div><button class="btn" id="cb-save-settings" style="width:100%">Save settings</button>
    <div style="height:18px"></div>
    <button class="btn danger" id="cb-delete-book" style="width:100%">Delete cash book</button>
    <p class="muted">Deleting removes all entries, bill photos and chat in this book for every member.</p>`
    : '<p class="muted">Only the cash book creator can change book settings or delete the book.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const save = document.getElementById('cb-save-settings');
  if (save) save.onclick = async (e) => {
    const name = document.getElementById('cb-edit-name').value.trim();
    const opening = calcPaise(document.getElementById('cb-edit-opening').value);
    if (name.length < 2) { toast('Enter a cash book name'); return; }
    const restore = setButtonBusy(e.currentTarget, 'Saving…');
    if (!restore) return;
    try {
      await api(`/api/cashbooks/${b.id}`, { method: 'PATCH', body: { name, opening_balance_paise: opening } });
      closeSheet(); toast('Cash book settings saved ✓');
      await openCashbook(b.id, { fresh: true }); await loadCashbooks(true); render();
    } catch (err) { restore(); toast(err.message); }
  };
  const del = document.getElementById('cb-delete-book');
  if (del) del.onclick = async () => {
    if (!await confirmDialog({ title: `Delete "${b.name}"?`,
      body: 'All entries, bill photos and chat in this cash book will be deleted for every member. This cannot be undone.',
      confirmLabel: 'Continue', danger: true })) return;
    const typed = await promptSheet({ title: 'Final warning',
      body: `Type the exact cash book name to delete it forever: ${b.name}`,
      placeholder: b.name, confirmLabel: 'Delete forever', danger: true });
    if (!typed || typed.trim() !== b.name) { if (typed) toast('Name did not match — cash book not deleted'); return; }
    try {
      await api(`/api/cashbooks/${b.id}`, { method: 'DELETE', body: { confirm_name: typed.trim() } });
      closeSheet(); state.cashbook = null; state.cashReport = null;
      toast('Cash book deleted');
      await loadCashbooks(true); render();
    } catch (e) { toast(e.message); }
  };
}
function bindCashbook() {
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('goto-activity', async () => {
    state.tab = 'activity'; render();
    loadActivity().then(() => { if (state.tab === 'activity') render(); }).catch(() => {});
  });
  $app.querySelectorAll('[data-default-home]').forEach((b) => b.onclick = () => {
    setDefaultHome(b.dataset.defaultHome);
    toast(b.dataset.defaultHome === 'cashbook' ? 'Cashbook will open first ✓' : 'Splits will open first ✓');
    render();
  });
  if (state.tab !== 'cashbook') return;
  on('cash-new-book', openNewCashbookSheet);
  $app.querySelectorAll('[data-open-cashbook]').forEach((el) => el.onclick = async () => {
    state.cashbookView = 'home'; state.cashSearch = ''; state.cashReport = null;
    try { await openCashbook(el.dataset.openCashbook); render(); }
    catch (e) { toast(e.message); }
  });
  on('cash-back', async () => {
    state.cashbook = null; state.cashbookView = 'home'; state.cashReport = null; render();
    loadCashbooks(true).then(() => { if (state.tab === 'cashbook' && !state.cashbook) render(); }).catch(() => {});
  });
  on('cash-menu-btn', openCashBookMenu);
  on('cash-members', () => { loadFriends().catch(() => {}).finally(openCashMembersSheet); });
  on('cash-invite', openCashInviteSheet);
  on('cash-chat', async () => {
    // Book chat = list chat (members only, PIN lock same). Chat screen se
    // back aane par list context chahiye, isliye detail cache me rakho.
    const b = state.cashbook.cashbook;
    state.list = { list: { ...b }, members: state.cashbook.members, entries: [], settlements: [],
      balances: [], payments: [], summary: {}, chat: state.cashbook.chat };
    state.listCache[b.id] = state.list;
    try { await openChat(b.id); } catch (e) { toast(e.message); }
  });
  on('cash-reports', () => { state.cashbookView = 'reports'; render(); });
  on('cash-reports-back', () => { state.cashbookView = 'home'; render(); });
  on('cash-report-show', async (e) => {
    const restore = setButtonBusy(e.currentTarget, 'Loading…');
    try { await loadCashReport(); render(); }
    catch (err) { toast(err.message); }
    finally { if (restore) restore(); }
  });
  on('cash-report-pdf', openCashPdf);
  on('cash-add-in', () => openCashEntrySheet('in'));
  on('cash-add-out', () => openCashEntrySheet('out'));
  const search = document.getElementById('cash-search');
  if (search) search.oninput = () => {
    state.cashSearch = search.value;
    const pos = search.selectionStart;
    render();
    const again = document.getElementById('cash-search');
    if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  };
  on('cash-search-clear', () => { state.cashSearch = ''; render(); document.getElementById('cash-search')?.focus(); });
  $app.querySelectorAll('[data-cash-entry]').forEach((el) => el.onclick = () => {
    const entry = mergeCashPending(state.cashbook).entries.find((x) => x.id === el.dataset.cashEntry);
    if (entry) openCashEntrySheet(entry.type, entry);
  });
}


'use strict';
// ---------- ENTRY SHEET (locked Splitser one-screen layout) ----------
// X · New expense · big ✓ | Expense|Income|Transfer | Description+cat icon+camera
// ₹ amount + INR | Paid by + date | Split: Shares dropdown + people + Split equally
// member rows: name, shares box, ₹ box — sab ek screen par, kuch chhupa nahi.
function openEntrySheet(existing = null, scanFile = null, opts = {}) {
  // Duplicate: purani entry ka data, par nayi unsaved entry (date aaj ki).
  const editing = !!existing && !opts.duplicate;
  const d = state.list;
  const members = d.members;
  const draft = existing ? {
    type: existing.type, description: existing.description,
    amount: existing.amount_paise / 100, category: existing.category,
    payer_id: existing.payer_id, entry_date: opts.duplicate ? today() : existing.entry_date,
    split_type: existing.split_type,
    rows: members.map((m) => {
      const s = existing.splits.find((x) => x.member_id === m.id);
      return { member_id: m.id, included: !!s, shares: s?.shares ?? 1, exact: s ? s.amount_paise / 100 : 0, percent: s?.shares ?? 0 };
    }),
  } : {
    type: 'expense', description: opts.prefill?.description || '',
    amount: opts.prefill?.amount || '', category: 'other',
    payer_id: state.me.id, entry_date: today(), split_type: 'shares',
    rows: members.map((m) => ({ member_id: m.id, included: true, shares: 1, exact: 0, percent: 0 })),
  };
  let categoryTouched = !!existing || Boolean(opts.prefill?.description);
  let categorySelected = !!existing; // auto-suggest bhi selected mana jata hai
  let saveClientUuid = null; // ek sheet = ek id, retry/double-tap duplicate nahi
  const scan = { state: 'idle', progress: 0, message: '', cancel: null, candidates: [] };
  let receiptSplit = null; // itemised scan state (v1.10)
  let receiptEdit = false;
  let receiptExpanded = -1;
  let calcTarget = null; // jis amount field par calculator toolbar khula hai
  // Receipt photo (v1.12): compressed small on phone, preview + remove.
  // state: null | {data_url,mime,byte_size,width,height} | 'existing' | 'removed'
  let entryPhoto = existing?.photo_data_url
    ? { data_url: existing.photo_data_url, mime: existing.photo_mime || 'image/jpeg', byte_size: existing.photo_bytes || 0 }
    : (editing && existing?.has_photo ? 'existing' : null);
  let photoBusy = false;
  async function attachPhoto(file, opts = {}) {
    if (!file || photoBusy) return;
    photoBusy = true;
    if (document.getElementById('photo-row')) draw();
    try {
      // Upload se pehle scan wala auto-crop (safeUpload): kone drag,
      // Full photo sirf user tap kare to. Cancel par
      // purani photo/entry bilkul nahi badalti. Scan flow pehle hi
      // crop kar chuka hota hai (alreadyCropped) — dobara crop nahi.
      let source = file;
      if (!opts.alreadyCropped) {
        source = await new Promise((resolve) => {
          openReceiptCrop(file, resolve, () => resolve(null), { safeUpload: true });
        });
        if (!source) return; // cancel — kuch nahi badla
      }
      entryPhoto = await window.TKPhoto.compressReceiptPhoto(source);
      toast('Photo attached ✓');
    } catch (e) { toast(e.message || 'Could not attach this photo'); }
    finally {
      photoBusy = false;
      // Split-receipt screen khuli ho to use mat badlo; entry par wapas
      // aane par preview dikhega.
      if (document.getElementById('photo-row')) draw();
    }
  }

  function computePreview() {
    const amountPaise = calcPaise(draft.amount);
    const included = draft.rows.filter((r) => r.included);
    const out = new Map(members.map((m) => [m.id, 0]));
    if (!amountPaise || !included.length) return { amountPaise, out, error: null };
    try {
      let parts;
      if (draft.split_type === 'equal') parts = included.map((r) => ({ member_id: r.member_id, weight: 1 }));
      else if (draft.split_type === 'shares') parts = included.map((r) => ({ member_id: r.member_id, weight: Number(r.shares) || 0 }));
      else if (draft.split_type === 'percent') parts = included.map((r) => ({ member_id: r.member_id, weight: Number(r.percent) || 0 }));
      else parts = included.map((r) => ({ member_id: r.member_id, exact: calcPaise(r.exact) }));
      if (draft.split_type === 'exact') {
        const sum = parts.reduce((s, p) => s + p.exact, 0);
        for (const p of parts) out.set(p.member_id, p.exact);
        return { amountPaise, out, error: sum === amountPaise ? null : `Exact shares add up to ${rs(sum)}; the total must be ${rs(amountPaise)}` };
      }
      if (draft.split_type === 'percent') {
        const total = parts.reduce((s, p) => s + p.weight, 0);
        if (Math.abs(total - 100) > 0.01) return { amountPaise, out, error: `Percents add up to ${total}, must be 100` };
      }
      const active = parts.filter((p) => p.weight > 0);
      if (!active.length) return { amountPaise, out, error: 'Give at least one member a share' };
      const totalW = active.reduce((s, p) => s + p.weight, 0);
      const rows = active.map((p, i) => {
        const raw = amountPaise * p.weight / totalW;
        return { id: p.member_id, amt: Math.floor(raw), frac: raw - Math.floor(raw), i };
      });
      let leftover = amountPaise - rows.reduce((s, r) => s + r.amt, 0);
      [...rows].sort((a, b) => b.frac - a.frac || a.i - b.i).forEach((r) => { if (leftover > 0) { r.amt++; leftover--; } });
      for (const r of rows) out.set(r.id, r.amt);
      return { amountPaise, out, error: null };
    } catch (e) { return { amountPaise, out, error: e.message }; }
  }

  const initials = nameInitials;
  const includedCount = () => draft.rows.filter((r) => r.included
    && (draft.split_type !== 'shares' || Number(r.shares) > 0)).length;

  // ----- Calculator toolbar (Splitser jaisa: + − × ÷ = , Done upar) -----
  // Amount field me "150+155+160" likho, = dabao ya ✓ save karo — hisaab
  // hokar 465.00 ban jata hai. Expression kabhi save nahi hota.
  function calcHintText(input) {
    if (!input || !window.TKCalc || !window.TKCalc.isExpression(input.value)) return '';
    const r = window.TKCalc.evaluateExpression(input.value);
    return r.ok ? `= ${rs(r.paise)}` : '';
  }
  function updateCalcHint() {
    const hint = document.getElementById('calc-hint');
    const preview = document.getElementById('calc-preview');
    const text = calcTarget && calcTarget.id === 'f-amount' ? calcHintText(calcTarget) : '';
    if (hint) { hint.textContent = text; hint.hidden = !text; }
    if (preview) preview.textContent = calcTarget ? calcHintText(calcTarget) : '';
  }
  function positionCalcBar() {
    const bar = document.getElementById('calc-bar');
    if (!bar || bar.hidden) return;
    // Keyboard ke theek upar chipkao (iOS/Android dono par visualViewport).
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    bar.style.bottom = kb + 'px';
  }
  function showCalcBar(input) {
    calcTarget = input;
    const bar = document.getElementById('calc-bar');
    if (bar) bar.hidden = false;
    document.querySelector('#sheet .panel')?.classList.add('calc-open');
    positionCalcBar();
    updateCalcHint();
  }
  function hideCalcBar() {
    calcTarget = null;
    const bar = document.getElementById('calc-bar');
    if (bar) bar.hidden = true;
    document.querySelector('#sheet .panel')?.classList.remove('calc-open');
    updateCalcHint();
  }
  // Field ki value draft me bhejo (input event wala hi rasta).
  function syncCalcField(input) {
    input.dispatchEvent(new Event('input', { bubbles: true }));
    updateCalcHint();
  }
  // Expression ka hisaab karke field me final amount bharo.
  // Galat hisaab (÷0, negative…) par toast, field waisa hi rehta hai.
  function evaluateCalcField(input, { quiet = false } = {}) {
    if (!input || !window.TKCalc || !window.TKCalc.isExpression(input.value)) return true;
    const r = window.TKCalc.evaluateExpression(input.value);
    if (!r.ok) {
      if (!quiet) toast(r.message);
      return false;
    }
    input.value = (r.paise / 100).toFixed(2);
    syncCalcField(input);
    return true;
  }
  function pressCalcOp(op) {
    const input = calcTarget;
    if (!input) return;
    if (op === '=') { evaluateCalcField(input); input.focus(); return; }
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    let before = input.value.slice(0, start);
    let after = input.value.slice(end);
    if (/^[+\-−×÷*/]/.test(after)) after = after.slice(1); // cursor ke aage wala operator bhi badlo
    if (!before.trim() && op !== '−') return; // khali field par + × ÷ ka matlab nahi
    // Aakhiri operator badal do, do operator saath nahi (150+ phir × = 150×).
    if (/[+\-−×÷*/]\s*$/.test(before)) before = before.replace(/[+\-−×÷*/]\s*$/, '');
    input.value = before + op + after;
    const caret = before.length + op.length;
    input.focus();
    try { input.setSelectionRange(caret, caret); } catch {}
    syncCalcField(input);
  }
  function bindCalcBar() {
    const bar = document.getElementById('calc-bar');
    if (!bar) return;
    // pointerdown par preventDefault: button dabane se field ka focus/keyboard
    // na chute (iOS par blur hote hi keyboard band ho jata hai).
    bar.querySelectorAll('.calc-op').forEach((b) => {
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.onclick = () => pressCalcOp(b.dataset.op);
    });
    const done = document.getElementById('calc-done');
    done.addEventListener('pointerdown', (e) => e.preventDefault());
    done.onclick = () => {
      if (calcTarget && !evaluateCalcField(calcTarget)) return; // galat hisaab: yahi ruko, theek karo
      const input = calcTarget;
      hideCalcBar();
      input?.blur();
    };
    document.querySelectorAll('[data-calc]').forEach((input) => {
      input.addEventListener('focus', () => showCalcBar(input));
      input.addEventListener('blur', () => {
        // Blur par pending hisaab pakka kar do (galat ho to expression
        // rehta hai, save par saaf error milega).
        evaluateCalcField(input, { quiet: true });
        // Dusre amount field par gaye to toolbar wahi khulega; warna band.
        setTimeout(() => { if (calcTarget === input) hideCalcBar(); }, 120);
      });
    });
    if (window.visualViewport && !bindCalcBar._vv) {
      bindCalcBar._vv = true;
      window.visualViewport.addEventListener('resize', positionCalcBar);
      window.visualViewport.addEventListener('scroll', positionCalcBar);
    }
  }

  function draw() {
    calcTarget = null; // nayi sheet HTML me toolbar band hi khulta hai
    const { out, error } = computePreview();
    const payer = members.find((m) => m.id === draft.payer_id);
    sheet(`
    <div class="sheethead entry-head">
      <button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">${editing ? 'Edit entry' : 'New ' + draft.type}</div>
      <button class="save-pill" id="sheet-save" aria-label="Save entry">Save</button>
    </div>
    <div class="scanstatus ${scan.state !== 'idle' ? 'show' : ''} ${scan.state === 'error' ? 'error' : ''}" id="scan-status">
      ${scan.state === 'scanning'
        ? `<span class="scan-progress-head"><span class="scan-progress-dot" aria-hidden="true"></span><span id="scan-text">${esc(scan.message || 'Reading bill…')}</span></span>
           <div class="bar scan-progress"><i id="scan-bar" style="width:${scan.progress}%"></i><span class="scan-line" aria-hidden="true"></span></div>
           <button class="btn ghost scan-cancel-btn" id="scan-cancel">Cancel scan</button>`
        : esc(scan.message) + (scan.state === 'done' && scan.candidates.length > 1
          ? `<div class="candrow"><span>Other totals?</span>${scan.candidates
              .filter((c) => Math.abs(c.amount_paise - calcPaise(draft.amount)) > 100)
              .slice(0, 3)
              .map((c) => `<button type="button" class="candchip" data-cand="${c.amount_paise}">₹${(c.amount_paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}?</button>`).join('')}</div>`
          : '')}
    </div>
    <div class="segment">
      ${['expense', 'income', 'transfer'].map((t) =>
        `<button data-type="${t}" class="${draft.type === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
    </div>
    <div class="fieldrow descrow">
      <div class="descwrap">
        <input id="f-desc" placeholder="Description" value="${esc(draft.description)}" autocomplete="off">
        <span class="caticon" id="cat-icon" title="${CAT_LABEL[draft.category]}">${CAT_ICON[draft.category]}</span>
      </div>
    </div>
    <div class="fieldrow">
      <input id="f-amount" data-calc inputmode="decimal" autocomplete="off" placeholder="₹ 0.00" value="${draft.amount === '' ? '' : draft.amount}">
      <button class="iconbtn text" id="f-inr">INR</button>
    </div>
    <div class="calchint" id="calc-hint" hidden></div>
    <div class="photorow" id="photo-row">
      ${photoBusy ? '<span class="muted">Compressing photo…</span>'
        : entryPhoto && entryPhoto !== 'removed' ? `
          <img class="photothumb" src="${entryPhoto === 'existing' ? `/api/lists/${d.list.id}/entries/${existing.id}/photo` : entryPhoto.data_url}" alt="Receipt photo">
          <span class="grow muted">Receipt photo</span>
          <button type="button" class="btn ghost" id="f-photo-change">Change</button>
          <button type="button" class="btn ghost danger-text" id="f-photo-remove">Remove</button>
          <button type="button" class="btn secondary" id="f-scan-bill">📷 Scan Bill</button>`
        : '<button type="button" class="btn secondary" id="f-photo-add">🧾 Upload Bill</button><button type="button" class="btn secondary" id="f-scan-bill">📷 Scan Bill</button>'}
    </div>
    <label>${draft.type === 'income' ? 'Received by' : 'Paid by'}</label>
    <div class="fieldrow payerrow">
      <div class="payerwrap">
        <span class="avatar payeravatar" id="payer-avatar">${esc(initials(payer?.name || ''))}</span>
        <select id="f-payer">
          ${members.map((m) => `<option value="${m.id}" ${m.id === draft.payer_id ? 'selected' : ''}>${m.id === state.me.id ? 'You' : esc(m.name)}</option>`).join('')}
        </select>
      </div>
      <input id="f-date" type="date" value="${draft.entry_date}">
    </div>
    <label>Category</label>
    <select id="f-category" aria-label="Category">
      <option value="" ${categorySelected ? '' : 'selected'}>Select category</option>
      ${Object.keys(CAT_LABEL).map((k) => `<option value="${k}" ${categorySelected && k === draft.category ? 'selected' : ''}>${CAT_ICON[k]} ${CAT_LABEL[k]}</option>`).join('')}
    </select>
    <label id="split-label">Split (${includedCount()})</label>
    <div class="splithead">
      <select id="f-split-type">
        ${[['shares', 'Shares'], ['equal', 'Equal'], ['exact', 'Exact ₹'], ['percent', 'Percent %']]
          .map(([k, label]) => `<option value="${k}" ${k === draft.split_type ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <button class="iconbtn" id="f-people" title="Who is included">👥</button>
      <button class="iconbtn text" id="f-equal">${draft.split_type === 'shares' ? 'Clear' : 'Split equally'}</button>
    </div>
    <div id="member-rows">
      ${draft.rows.map((r, i) => {
        const m = members.find((x) => x.id === r.member_id);
        const leftVal = draft.split_type === 'percent' ? r.percent : r.shares;
        const off = !r.included || (draft.split_type === 'shares' && !(Number(r.shares) > 0));
        const leftBox = draft.split_type === 'shares'
          ? `<div class="stepper">
              <button type="button" class="stepbtn" data-step="-1" data-row="${i}" aria-label="One share less for ${esc(m.name)}">−</button>
              <input data-row="${i}" data-field="left" inputmode="decimal" value="${Number(r.shares) || 0}x" aria-label="shares for ${esc(m.name)}">
              <button type="button" class="stepbtn" data-step="1" data-row="${i}" aria-label="One share more for ${esc(m.name)}">+</button>
            </div>`
          : `<input data-row="${i}" data-field="left" inputmode="decimal" ${r.included ? '' : 'disabled'}
              value="${draft.split_type === 'equal' ? 1 : leftVal}" aria-label="shares">`;
        return `<div class="memberrow ${draft.split_type === 'shares' ? 'shares' : ''} ${off ? 'off' : ''}" data-member-row="${i}">
          <div class="mname">${esc(m.name)}${m.id === state.me.id ? ' (you)' : ''}</div>
          ${leftBox}
          <div class="amtbox"><span>₹</span><input data-row="${i}" data-field="exact" data-calc inputmode="decimal" autocomplete="off" ${off ? 'disabled' : ''}
            value="${(out.get(r.member_id) / 100).toFixed(2)}" aria-label="rupees"></div>
        </div>`;
      }).join('')}
    </div>
    <p class="muted" id="split-status">${error ? '⚠️ ' + esc(error)
      : (calcPaise(draft.amount) > 0
        ? `Shares are shown above · total ${rs(calcPaise(draft.amount))} ✓`
        : 'Enter an amount and it splits automatically')}</p>
    ${editing ? '<button class="btn danger" id="f-delete" style="width:100%">Delete this entry</button>' : ''}
    <div class="calcbar" id="calc-bar" hidden>
      <div class="calcbar-top"><span class="calcbar-preview" id="calc-preview"></span>
        <button type="button" class="calc-done" id="calc-done">Done</button></div>
      <div class="calcbar-ops">
        ${['+', '−', '×', '÷', '='].map((op) =>
          `<button type="button" class="calc-op" data-op="${op}" aria-label="${op === '=' ? 'Equals' : 'Operator ' + op}">${op}</button>`).join('')}
      </div>
    </div>
    `);
    bind();
  }

  function bind() {
    document.getElementById('sheet-x').onclick = closeSheet;
    $app.ownerDocument.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { draft.type = b.dataset.type; draw(); });
    const desc = document.getElementById('f-desc');
    desc.oninput = () => {
      draft.description = desc.value;
      if (!categoryTouched) {
        draft.category = suggestCategory(desc.value);
        categorySelected = draft.category !== 'other';
        document.getElementById('cat-icon').textContent = CAT_ICON[draft.category];
        document.getElementById('f-category').value = categorySelected ? draft.category : '';
      }
    };
    const scanBill = document.getElementById('f-scan-bill');
    if (scanBill) scanBill.onclick = () => chooseScanSource(runScan);
    const photoAdd = document.getElementById('f-photo-add');
    if (photoAdd) photoAdd.onclick = () => chooseScanSource(attachPhoto, 'Upload Bill');
    const photoChange = document.getElementById('f-photo-change');
    if (photoChange) photoChange.onclick = () => chooseScanSource(attachPhoto, 'Upload Bill');
    const photoRemove = document.getElementById('f-photo-remove');
    if (photoRemove) photoRemove.onclick = () => { entryPhoto = editing ? 'removed' : null; draw(); };
    const scanCancel = document.getElementById('scan-cancel');
    if (scanCancel) scanCancel.onclick = () => { if (scan.cancel) scan.cancel(); };
    document.querySelectorAll('[data-cand]').forEach((b) => {
      b.onclick = () => {
        draft.amount = (Number(b.dataset.cand) / 100).toFixed(2);
        scan.message = `Total ${rs(Number(b.dataset.cand))} selected — please check, then tap Save.`;
        draw();
      };
    });
    document.getElementById('f-inr').onclick = () => toast('Only INR (₹) for now');
    document.getElementById('f-amount').oninput = (e) => { draft.amount = e.target.value; refreshRows(); updateCalcHint(); };
    bindCalcBar();
    document.getElementById('f-payer').onchange = (e) => {
      draft.payer_id = e.target.value;
      const p = members.find((m) => m.id === draft.payer_id);
      const av = document.getElementById('payer-avatar');
      if (av) av.textContent = initials(p?.name || '');
    };
    document.getElementById('f-date').onchange = (e) => { draft.entry_date = e.target.value; };
    document.getElementById('f-category').onchange = (e) => {
      if (!e.target.value) { categorySelected = false; return; }
      draft.category = e.target.value; categoryTouched = true; categorySelected = true;
      document.getElementById('cat-icon').textContent = CAT_ICON[draft.category];
    };
    document.getElementById('f-split-type').onchange = (e) => { draft.split_type = e.target.value; draw(); };
    document.getElementById('f-equal').onclick = () => {
      // Clear (Shares mode) / Split equally: back to 1x each, everyone in.
      draft.split_type = 'shares';
      draft.rows.forEach((r) => { r.included = true; r.shares = 1; r.exact = 0; });
      draw();
    };
    document.querySelectorAll('[data-step]').forEach((b) => {
      b.onclick = () => {
        const row = draft.rows[Number(b.dataset.row)];
        const current = row.included ? (Number(row.shares) || 0) : 0;
        const next = Math.max(0, current + Number(b.dataset.step));
        row.shares = next;
        row.included = next > 0;
        refreshStepper(Number(b.dataset.row));
      };
    });
    document.getElementById('f-people').onclick = () => toast('Tap a member name to include or exclude them');
    document.querySelectorAll('.memberrow .mname').forEach((el, i) => {
      el.style.cursor = 'pointer';
      el.title = 'Tap to include or exclude';
      el.onclick = () => {
        const r = draft.rows[i];
        if (r.included && draft.split_type === 'shares' && !(Number(r.shares) > 0)) { r.shares = 1; }
        else r.included = !r.included;
        if (r.included && draft.split_type === 'shares' && !(Number(r.shares) > 0)) r.shares = 1;
        draw();
      };
    });
    document.querySelectorAll('[data-row]').forEach((input) => {
      input.oninput = () => {
        const row = draft.rows[Number(input.dataset.row)];
        if (input.dataset.field === 'left') {
          if (draft.split_type === 'percent') row.percent = input.value;
          else {
            row.shares = String(input.value).replace(/x$/i, '');
            if (draft.split_type === 'equal') draft.split_type = 'shares';
            if (draft.split_type === 'shares') row.included = Number(row.shares) > 0;
          }
          refreshRows(input);
          syncRowState(Number(input.dataset.row));
        } else {
          row.exact = input.value;
          if (draft.split_type !== 'exact') {
            // ₹ box badla = exact split; baaki rows ke current ₹ exact ban jate hain
            const { out } = computePreview();
            draft.rows.forEach((r) => { if (r !== row) r.exact = (out.get(r.member_id) / 100).toFixed(2); });
            draft.split_type = 'exact';
            document.getElementById('f-split-type').value = 'exact';
          }
          refreshRows(input);
          updateCalcHint();
        }
      };
    });
    document.getElementById('sheet-save').onclick = save;
    const del = document.getElementById('f-delete');
    if (del) del.onclick = async () => {
      if (!await confirmDialog({ title: 'Delete this entry?',
        body: 'It will stay in History.', confirmLabel: 'Delete', danger: true })) return;
      if (existing.pending) {
        await queueDelete(existing.client_uuid);
        closeSheet(); render();
        toast('Offline entry removed');
        return;
      }
      if (!requireOnline('Deleting a synced entry')) return;
      try {
        await api(`/api/lists/${d.list.id}/entries/${existing.id}`, { method: 'DELETE' });
        closeSheet();
        await openList(d.list.id); render();
        toast('Entry deleted');
      } catch (e) { toast(e.message); }
    };
  }

  function syncRowState(i) {
    const row = draft.rows[i];
    const el = document.querySelector(`[data-member-row="${i}"]`);
    if (!el) return;
    const off = !row.included || (draft.split_type === 'shares' && !(Number(row.shares) > 0));
    el.classList.toggle('off', off);
    const exact = el.querySelector('[data-field="exact"]');
    if (exact) exact.disabled = off;
    const label = document.getElementById('split-label');
    if (label) label.textContent = `Split (${includedCount()})`;
  }

  function refreshStepper(i) {
    const row = draft.rows[i];
    const input = document.querySelector(`input[data-row="${i}"][data-field="left"]`);
    if (input) input.value = `${Number(row.shares) || 0}x`;
    syncRowState(i);
    refreshRows();
  }

  function refreshRows(exceptInput = null) {
    const { out, error } = computePreview();
    document.querySelectorAll('[data-row]').forEach((input) => {
      if (input === exceptInput) return;
      const row = draft.rows[Number(input.dataset.row)];
      if (input.dataset.field === 'exact') input.value = (out.get(row.member_id) / 100).toFixed(2);
    });
    const status = document.getElementById('split-status');
    if (status) status.textContent = error ? '⚠️ ' + error
      : (calcPaise(draft.amount) > 0 ? `Total ${rs(calcPaise(draft.amount))} ✓` : 'Enter an amount and it splits automatically');
  }


  // ---------- SPLIT RECEIPT (itemised scan, v1.10) ----------
  function receiptCompute() {
    if (!receiptSplit || !window.TKReceipt) return null;
    return window.TKReceipt.computeItemSplit({
      items: receiptSplit.items, charges: receiptSplit.charges,
      total_paise: receiptSplit.total_paise,
      member_ids: members.map((m) => m.id), payer_id: receiptSplit.payer_id,
    });
  }
  function openSplitReceipt(parsed) {
    receiptSplit = {
      merchant: parsed.description || 'Bill expense',
      date: parsed.date || draft.entry_date || today(),
      category: parsed.category && parsed.category !== 'other' ? parsed.category : 'khana',
      payer_id: draft.payer_id || state.me.id,
      total_paise: parsed.amount_paise,
      subtotal_paise: parsed.subtotal_paise ?? null,
      items: parsed.items.map((i) => ({ ...i, selected: i.selected !== false, assigned_member_ids: members.map((m) => m.id) })),
      charges: (parsed.charges || []).map((c) => ({ ...c })),
      candidates: parsed.candidates || [],
    };
    receiptEdit = false; receiptExpanded = -1;
    drawSplitReceipt();
  }
  function receiptWarnHtml() {
    const c = receiptCompute();
    if (!c || c.mismatch_paise === 0) return '';
    const rounding = Math.abs(c.mismatch_paise) <= 100;
    return `<div class="receipt-warn" id="receipt-warn">ⓘ <b>Check the items.</b> ${rounding
      ? `Items + charges = ${rs(c.computed_total_paise)}, receipt total = ${rs(c.total_paise)} — ${rsSigned(c.mismatch_paise)} rounding difference.`
      : `They don't add up to the total on the receipt. Items + charges = ${rs(c.computed_total_paise)}, receipt total = ${rs(c.total_paise)} (difference ${rsSigned(c.mismatch_paise)}). Tap any amount to fix it.`}</div>`;
  }
  function receiptTotalsHtml() {
    const c = receiptCompute();
    if (!c) return '';
    const selectedCount = receiptSplit.items.filter((i) => i.selected).length;
    const mismatch = c.mismatch_paise;
    return `
      ${receiptWarnHtml()}
      <div class="receipt-subtotal"><span>Subtotal${receiptSplit.subtotal_paise && receiptSplit.subtotal_paise !== c.items_total_paise ? ` (receipt ${rs(receiptSplit.subtotal_paise)})` : ''}</span><b>${rs(c.items_total_paise)}</b></div>
      <div class="receipt-preview" id="receipt-preview">
        ${c.member_totals.map((m) => {
          const member = members.find((x) => x.id === m.member_id);
          return `<span class="memberbal">${esc(member?.name || '')}${m.member_id === state.me.id ? ' (you)' : ''} <b>${rs(m.total_paise)}</b></span>`;
        }).join('')}
      </div>
      <p class="muted receipt-totals-note">${selectedCount}/${receiptSplit.items.length} items selected · taxes/tip split by items · unselected items are borne by the payer</p>`;
  }
  function drawSplitReceipt() {
    if (!receiptSplit) return draw();
    const c = receiptCompute();
    const selectedCount = receiptSplit.items.filter((i) => i.selected).length;
    sheet(`
    <div class="sheethead receipt-head">
      <button class="round" id="receipt-x" aria-label="Back to entry">✕</button>
      <div class="title">Split receipt</div>
      <button class="receipt-editbtn" id="receipt-edit" aria-label="${receiptEdit ? 'Done editing items' : 'Edit items'}">${receiptEdit ? '✓ Done' : '✎ Edit items'}</button>
    </div>
    <div class="receipt-merchant receipt-summary-card">
      <span class="receipt-summary-ic" aria-hidden="true">${CAT_ICON[receiptSplit.category] || '🧾'}</span>
      <div class="grow">
        <span class="receipt-summary-label">Merchant</span>
        ${receiptEdit
          ? `<input id="receipt-merchant" class="receipt-editable" value="${esc(receiptSplit.merchant)}" aria-label="Merchant" title="Tap to edit merchant">`
          : `<b class="receipt-merchant-name">${esc(receiptSplit.merchant)}</b>`}
        <div class="muted receipt-summary-meta">Paid by
          <select id="receipt-payer" aria-label="Paid by">
            ${members.map((m) => `<option value="${m.id}" ${m.id === receiptSplit.payer_id ? 'selected' : ''}>${m.id === state.me.id ? 'You' : esc(m.name)}</option>`).join('')}
          </select>
          <input id="receipt-date" type="date" value="${receiptSplit.date}" aria-label="Receipt date"> · INR
        </div>
      </div>
      <span class="receipt-summary-total"><small>Receipt total</small><b class="receipt-total-head">${rs(receiptSplit.total_paise)}</b></span>
    </div>
    <div id="receipt-totals">${receiptTotalsHtml()}</div>
    <h3 class="receipt-h">Select items to split</h3>
    <p class="muted receipt-edit-hint"><span aria-hidden="true">✎</span> Tap any name, qty or ₹ amount to edit it.</p>
    <label class="receipt-selectall">
      <input type="checkbox" id="receipt-select-all" ${selectedCount === receiptSplit.items.length ? 'checked' : ''}>
      <span>Select all (${selectedCount}/${receiptSplit.items.length})</span>
    </label>
    <div class="receipt-items">
      ${receiptSplit.items.map((item, i) => `
      <div class="receipt-item receipt-item-card ${item.selected ? 'selected' : 'off'}">
        <div class="receipt-item-main">
          <input type="checkbox" data-receipt-select="${i}" ${item.selected ? 'checked' : ''} aria-label="Select ${esc(item.name)}">
          <input class="receipt-qty receipt-editable" data-receipt-field="qty" data-receipt-item="${i}" inputmode="decimal" value="${item.qty}" aria-label="Quantity" title="Tap to edit quantity">
          <input class="receipt-name receipt-editable" data-receipt-field="name" data-receipt-item="${i}" value="${esc(item.name)}" aria-label="Item name" title="Tap to edit item name">
          <span class="amtbox receipt-amt"><span>₹</span><input class="receipt-editable" data-receipt-field="amount" data-receipt-item="${i}" data-calc inputmode="decimal" autocomplete="off" value="${(item.amount_paise/100).toFixed(2)}" aria-label="Item amount" title="Tap to edit amount"></span>
          ${receiptEdit ? `<button class="iconbtn receipt-del" data-receipt-delete="${i}" aria-label="Delete item">🗑</button>` : ''}
        </div>
        ${receiptExpanded === i ? `
        <div class="receipt-assign">
          <span class="muted">Who shares this?</span>
          <div class="friendchips">
            ${members.map((m) => `<button class="friendchip receipt-assign-chip ${item.assigned_member_ids.includes(m.id) ? 'on' : ''}"
              data-receipt-assign="${i}" data-member="${m.id}" aria-pressed="${item.assigned_member_ids.includes(m.id)}">
              <span class="avatar">${esc(initials(m.name))}</span><span>${esc(m.name)}${m.id === state.me.id ? ' (you)' : ''}</span>${item.assigned_member_ids.includes(m.id) ? '<span class="receipt-assign-tick" aria-hidden="true">✓</span>' : ''}
            </button>`).join('')}
          </div>
        </div>` : ''}
        ${receiptExpanded !== i ? `<button class="receipt-shared muted" data-receipt-expand="${i}">Shared by ${item.assigned_member_ids.length === members.length ? 'everyone' : item.assigned_member_ids.map((id) => esc(members.find((m)=>m.id===id)?.name || '')).join(', ') || 'no one'} · tap to change</button>` : ''}
      </div>`).join('')}
    </div>
    <button class="btn secondary" id="receipt-add-item" style="width:100%;margin:8px 0">+ Add item</button>
    <div class="receipt-charges">
      ${receiptSplit.charges.map((charge, i) => `
      <div class="receipt-charge receipt-charge-card">
        <div class="grow"><b>${receiptEdit ? `<input data-receipt-charge-label="${i}" value="${esc(charge.label)}" aria-label="Charge label">` : esc(charge.label)}</b>
          <div class="muted">Split by items</div></div>
        <span class="amtbox receipt-amt"><span>₹</span><input data-receipt-charge="${i}" data-calc inputmode="decimal" autocomplete="off"
          value="${(charge.amount_paise/100).toFixed(2)}" aria-label="${esc(charge.label)} amount"></span>
        ${receiptEdit ? `<button class="iconbtn receipt-del" data-receipt-charge-delete="${i}" aria-label="Delete charge">🗑</button>` : ''}
      </div>`).join('')}
    </div>
    <div class="receipt-actions">
      <button class="btn secondary" id="receipt-add-tip">+ Tip, VAT …</button>
      <button class="btn" id="receipt-continue">Continue</button>
    </div>
    <div id="receipt-warn-bottom">${receiptWarnHtml()}</div>
    <div class="receipt-footer receipt-footer-card">
      <span>Total</span>
      <span class="amtbox receipt-amt"><span>₹</span><input id="receipt-total" data-calc inputmode="decimal" autocomplete="off"
        value="${(receiptSplit.total_paise/100).toFixed(2)}" aria-label="Receipt total"></span>
    </div>
    <p class="muted">Photo stayed on your phone, not uploaded. Continue fills the entry with exact item shares — check, then tap Save.</p>
    `);
    bindSplitReceipt();
  }
  function refreshReceiptTotals() {
    const el = document.getElementById('receipt-totals');
    if (el) el.innerHTML = receiptTotalsHtml();
    const head = document.querySelector('.receipt-total-head');
    if (head) head.textContent = rs(receiptSplit.total_paise);
    const bottom = document.getElementById('receipt-total');
    if (bottom && document.activeElement !== bottom) bottom.value = (receiptSplit.total_paise / 100).toFixed(2);
    const warnBottom = document.getElementById('receipt-warn-bottom');
    if (warnBottom) warnBottom.innerHTML = receiptWarnHtml();
  }
  function bindSplitReceipt() {
    document.getElementById('receipt-x').onclick = () => { receiptSplit = null; draw(); };
    document.getElementById('receipt-edit').onclick = () => { receiptEdit = !receiptEdit; drawSplitReceipt(); };
    document.getElementById('receipt-payer').onchange = (e) => { receiptSplit.payer_id = e.target.value; refreshReceiptTotals(); };
    document.getElementById('receipt-date').onchange = (e) => { receiptSplit.date = e.target.value; };
    const merchant = document.getElementById('receipt-merchant');
    if (merchant) merchant.oninput = () => { receiptSplit.merchant = merchant.value; };
    const selectAll = document.getElementById('receipt-select-all');
    selectAll.indeterminate = receiptSplit.items.some((i) => i.selected) && receiptSplit.items.some((i) => !i.selected);
    selectAll.onchange = () => { receiptSplit.items.forEach((i) => { i.selected = selectAll.checked; }); drawSplitReceipt(); };
    document.querySelectorAll('[data-receipt-select]').forEach((box) => {
      box.onchange = () => { receiptSplit.items[Number(box.dataset.receiptSelect)].selected = box.checked; drawSplitReceipt(); };
    });
    document.querySelectorAll('[data-receipt-expand]').forEach((btn) => {
      btn.onclick = () => { const i = Number(btn.dataset.receiptExpand); receiptExpanded = receiptExpanded === i ? -1 : i; drawSplitReceipt(); };
    });
    document.querySelectorAll('[data-receipt-assign]').forEach((btn) => {
      btn.onclick = () => {
        const item = receiptSplit.items[Number(btn.dataset.receiptAssign)];
        const id = btn.dataset.member;
        item.assigned_member_ids = item.assigned_member_ids.includes(id)
          ? item.assigned_member_ids.filter((x) => x !== id)
          : [...item.assigned_member_ids, id];
        if (!item.assigned_member_ids.length) item.assigned_member_ids = members.map((m) => m.id);
        drawSplitReceipt();
      };
    });
    document.querySelectorAll('[data-receipt-field]').forEach((input) => {
      input.oninput = () => {
        const item = receiptSplit.items[Number(input.dataset.receiptItem)];
        if (input.dataset.receiptField === 'name') item.name = input.value;
        if (input.dataset.receiptField === 'qty') item.qty = Math.max(0, Number(input.value) || 0);
        if (input.dataset.receiptField === 'amount') item.amount_paise = calcPaise(input.value);
        refreshReceiptTotals();
      };
    });
    document.querySelectorAll('[data-receipt-delete]').forEach((btn) => {
      btn.onclick = () => { receiptSplit.items.splice(Number(btn.dataset.receiptDelete), 1); drawSplitReceipt(); };
    });
    const addItem = document.getElementById('receipt-add-item');
    if (addItem) addItem.onclick = () => {
      receiptSplit.items.push({ name: 'New item', qty: 1, rate_paise: 0, amount_paise: 0, selected: true, assigned_member_ids: members.map((m) => m.id) });
      drawSplitReceipt();
      setTimeout(() => document.querySelector('[data-receipt-field="name"][data-receipt-item="' + (receiptSplit.items.length - 1) + '"]')?.select(), 60);
    };
    document.querySelectorAll('[data-receipt-charge]').forEach((input) => {
      input.oninput = () => {
        const charge = receiptSplit.charges[Number(input.dataset.receiptCharge)];
        const value = calcPaise(input.value);
        charge.amount_paise = charge.kind === 'discount' ? -Math.abs(value) : value;
        refreshReceiptTotals();
      };
    });
    document.querySelectorAll('[data-receipt-charge-label]').forEach((input) => {
      input.oninput = () => { receiptSplit.charges[Number(input.dataset.receiptChargeLabel)].label = input.value; };
    });
    document.querySelectorAll('[data-receipt-charge-delete]').forEach((btn) => {
      btn.onclick = () => { receiptSplit.charges.splice(Number(btn.dataset.receiptChargeDelete), 1); drawSplitReceipt(); };
    });
    document.getElementById('receipt-add-tip').onclick = () => {
      receiptSplit.charges.push({ kind: 'tip', label: 'Tip', amount_paise: 0 });
      receiptEdit = true; drawSplitReceipt();
      setTimeout(() => document.querySelector('[data-receipt-charge="' + (receiptSplit.charges.length - 1) + '"]')?.focus(), 60);
    };
    document.getElementById('receipt-total').oninput = (e) => { receiptSplit.total_paise = calcPaise(e.target.value); refreshReceiptTotals(); };
    document.getElementById('receipt-continue').onclick = () => {
      if (!receiptSplit.items.some((i) => i.selected)) return toast('Select at least one item');
      if (!receiptSplit.total_paise || receiptSplit.total_paise <= 0) return toast('Enter the receipt total');
      const computed = receiptCompute();
      if (computed.member_totals.some((m) => m.total_paise < 0)) return toast('A member share is negative — check discount/items');
      draft.type = 'expense';
      draft.description = receiptSplit.merchant.trim() || 'Bill expense';
      draft.amount = (receiptSplit.total_paise / 100).toFixed(2);
      draft.category = receiptSplit.category || 'khana';
      categoryTouched = true; categorySelected = true;
      draft.payer_id = receiptSplit.payer_id;
      draft.entry_date = receiptSplit.date || today();
      draft.split_type = 'exact';
      draft.rows = members.map((m) => {
        const total = computed.member_totals.find((x) => x.member_id === m.id)?.total_paise || 0;
        return { member_id: m.id, included: total !== 0, shares: 1, exact: (total / 100).toFixed(2), percent: 0 };
      });
      scan.state = 'done';
      scan.candidates = receiptSplit.candidates || [];
      scan.message = `Items split ready — total ${rs(receiptSplit.total_paise)}. Check exact shares, then tap Save.`;
      receiptSplit = null;
      draw();
    };
    bindCalcBar();
  }

  async function runScan(file) {
    if (!isOnline() && !window.Tesseract) {
      scan.state = 'error';
      scan.message = 'Scanner needs internet the first time. Enter it manually — it will sync later.';
      draw();
      return;
    }
    // Crop step first (drag corners / Full photo), then OCR the warped receipt.
    const cropped = await new Promise((resolve) => {
      openReceiptCrop(file, resolve, () => resolve(null));
    });
    if (!cropped) { draw(); return; }
    attachPhoto(cropped, { alreadyCropped: true }); // scan crop ho chuka, dobara nahi
    scan.state = 'scanning'; scan.progress = 2; scan.message = 'Scanning your receipt…';
    draw();
    try {
      const parsed = await scanReceiptFile(cropped, (pct, text) => {
        scan.progress = pct; scan.message = text;
        const bar = document.getElementById('scan-bar');
        const label = document.getElementById('scan-text');
        if (bar) bar.style.width = pct + '%';
        if (label) label.textContent = text;
      }, (cancelFn) => { scan.cancel = cancelFn; });
      if (!parsed.ok) {
        scan.state = 'error';
        scan.message = 'Could not find the total on this bill. Try a clearer photo, or enter it manually.';
        draw();
        return;
      }
      if (parsed.items && parsed.items.length >= 2) {
        scan.state = 'done';
        openSplitReceipt(parsed);
        return;
      }
      // Fallback: total-only scan flow when items could not be read.
      draft.type = 'expense';
      draft.amount = (parsed.amount_paise / 100).toFixed(2);
      draft.description = parsed.description || 'Bill expense';
      if (parsed.date) draft.entry_date = parsed.date;
      if (parsed.category && parsed.category !== 'other') {
        draft.category = parsed.category;
        categoryTouched = true; categorySelected = true;
      }
      scan.state = 'done';
      scan.candidates = parsed.candidates || [];
      scan.message = `Total ${rs(parsed.amount_paise)} detected — please check`
        + (parsed.description ? ` · ${parsed.description}` : '')
        + (parsed.date ? ` · ${fmtDate(parsed.date)}` : '')
        + '. Compressed photo will save with the entry. Tap ✓ to save.';
      draw();
    } catch (err) {
      scan.state = 'error';
      scan.message = SCAN_ERRORS[err?.code] || SCAN_ERRORS.ocr;
      draw();
    } finally {
      scan.cancel = null;
    }
  }

  let saving = false;
  function setSavingUI(on) {
    const b = document.getElementById('sheet-save');
    if (!b) return;
    b.disabled = on;
    b.classList.toggle('saving', on);
    b.textContent = on ? 'Saving…' : 'Save';
    b.setAttribute('aria-label', on ? 'Saving entry' : 'Save entry');
  }
  // Category na chuni ho to Save par picker khulta hai; chun-te hi save.
  function openCategoryPicker() {
    document.getElementById('category-picker')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'category-picker';
    wrap.className = 'category-picker';
    wrap.innerHTML = `<div class="category-picker-panel" role="dialog" aria-modal="true" aria-label="Select category">
      <div class="category-picker-head"><b>Select category</b>
        <button type="button" class="round" id="category-picker-x" aria-label="Close category picker">✕</button></div>
      <div class="category-grid">
        ${Object.keys(CAT_LABEL).map((k) => `<button type="button" class="category-choice" data-category-choice="${k}">
          <span>${CAT_ICON[k]}</span><span>${CAT_LABEL[k]}</span></button>`).join('')}
      </div></div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('#category-picker-x').onclick = close;
    wrap.querySelectorAll('[data-category-choice]').forEach((btn) => {
      btn.onclick = () => {
        draft.category = btn.dataset.categoryChoice;
        categoryTouched = true; categorySelected = true;
        const select = document.getElementById('f-category');
        if (select) select.value = draft.category;
        const icon = document.getElementById('cat-icon');
        if (icon) icon.textContent = CAT_ICON[draft.category];
        close();
        save();
      };
    });
  }
  async function save() {
    if (saving) return;
    saving = true; setSavingUI(true); // pehle tap par hi band — double tap duplicate nahi
    const stop = (msg) => { saving = false; setSavingUI(false); if (msg) toast(msg); };
    // Pending hisaab pehle pakka karo — expression kabhi save nahi hota,
    // offline queue me bhi sirf final amount jata hai.
    for (const input of document.querySelectorAll('[data-calc]')) {
      if (!evaluateCalcField(input)) { stop(); input.focus(); return; }
    }
    const amountPaise = calcPaise(draft.amount);
    if (!draft.description.trim()) return stop('Enter a description');
    if (!amountPaise) return stop('Enter an amount');
    const { error } = computePreview();
    if (error) return stop(error);
    if (!categorySelected) { stop(); openCategoryPicker(); return; }
    const parts = draft.rows.filter((r) => r.included).map((r) => ({
      member_id: r.member_id,
      shares: Number(r.shares) || 0,
      percent: Number(r.percent) || 0,
      exact_paise: calcPaise(r.exact),
    }));
    const payload = {
      type: draft.type, description: draft.description.trim(), amount_paise: amountPaise,
      category: draft.category, payer_id: draft.payer_id, entry_date: draft.entry_date,
      split_type: draft.split_type, parts,
      ...(entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed'
        ? { photo: window.TKPhoto.photoPayload(entryPhoto) }
        : entryPhoto === 'removed' ? { photo: null } : {}),
    };
    const { out } = computePreview();
    const optimistic = (clientUuid) => ({
      id: 'pending-' + clientUuid, client_uuid: clientUuid, pending: true,
      list_id: d.list.id, type: payload.type, description: payload.description,
      amount_paise: amountPaise, category: payload.category, payer_id: payload.payer_id,
      entry_date: payload.entry_date, split_type: payload.split_type,
      has_photo: Boolean(entryPhoto && entryPhoto !== 'removed'),
      photo_data_url: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.data_url : null,
      photo_mime: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.mime : null,
      photo_bytes: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.byte_size : null,
      splits: draft.rows.filter((r) => r.included).map((r) => ({
        member_id: r.member_id, amount_paise: out.get(r.member_id) || 0,
        shares: payload.split_type === 'shares' ? Number(r.shares) || 0
          : payload.split_type === 'percent' ? Number(r.percent) || 0 : null,
      })),
    });
    const queueIt = async (clientUuid) => {
      await queuePut({
        client_uuid: clientUuid, list_id: d.list.id, list_name: d.list.name,
        payload, entry: optimistic(clientUuid),
        created_at: Date.now(), retries: 0, status: 'waiting', last_error: '',
      });
      closeSheet(); render(); saveSnapshot();
      toast(isOnline() ? 'Entry added ✓' : 'Saved on this phone ⏳ — will sync when internet returns');
    };
    if (payload.photo) toast('Saving photo…');
    try {
      if (editing && existing?.pending) {
        // Abhi sync nahi hui entry badalna = queue hi badal do.
        const item = state.pending.find((x) => x.client_uuid === existing.client_uuid);
        if (item) {
          item.payload = payload; item.entry = optimistic(existing.client_uuid);
          item.status = 'waiting'; item.last_error = '';
          await queuePut(item);
        }
        closeSheet(); render();
        toast('Updated on this phone ⏳ — will sync when internet returns');
        if (isOnline()) syncPending();
        return;
      }
      if (editing) {
        if (!requireOnline('Editing a synced entry')) return;
        await api(`/api/lists/${d.list.id}/entries/${existing.id}`, { method: 'PATCH', body: payload, timeoutMs: payload.photo ? 60000 : 20000, retries: payload.photo ? 1 : 0 });
        closeSheet();
        await openList(d.list.id); render();
        toast('Entry updated ✓');
        return;
      }
      // Fast save: pehle phone queue me optimistic entry, sheet turant band,
      // sync peeche. Wahi client_uuid server dedupe karta hai.
      saveClientUuid = saveClientUuid || newClientUuid();
      await queueIt(saveClientUuid);
      if (isOnline()) syncPending();
      return;
    } catch (e) { toast(e.message); }
    finally {
      saving = false;
      setSavingUI(false);
    }
  }

  draw();
  if (scanFile) runScan(scanFile);
  else setTimeout(() => document.getElementById('f-desc')?.focus(), 60);
}

// theme + boot
try {
  const saved = localStorage.getItem('tk-theme');
  if (saved) document.documentElement.dataset.theme = saved;
} catch {}
boot();
