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
    toast(r.sent ? 'Test notification sent — check your phone' : (r.message || 'No phone registered yet — tap Enable first'));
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
function pushSettingsHtml(heading = 'Notifications') {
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
    note = 'On for this phone. Master, list and chat switches below still apply; muted and deleted chats stay silent.';
    action = '<span class="push-actions"><button type="button" class="chipbtn" id="push-test">Send test</button><button type="button" class="chipbtn" id="push-disable">Turn off</button></span>';
  } else {
    if (isIos() && !isStandaloneApp()) {
      note = 'On iPhone, add SabkaSplit to the Home Screen and open it from there first.';
    }
    action = '<button type="button" class="chipbtn primary" id="push-enable">Enable</button>';
  }
  return `<div class="datehead">${heading}</div>
    <div class="card account-sub-card">
      <div class="account-info-row account-info-row-last">
        <span class="account-row-main"><b>${heading === 'This phone' ? 'This phone' : 'Phone notifications'}</b><small>${note} Phone permission off means no push on this device, even if account switches are on.</small></span>
        ${action}
      </div>
    </div>`;
}
async function openPushTarget(urlText) {
  if (appLocked()) { state.appLockPending = urlText || '/'; render(); return; }
  try {
    const url = new URL(urlText || '/', location.origin);
    const kind = url.searchParams.get('chat');
    if (url.searchParams.get('settlement') === 'list' && url.searchParams.get('list')) {
      await openList(url.searchParams.get('list'), { listTab: 'balance', fresh: true });
      render(); return;
    }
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
  state.cashReportDay = r.cashDay || ''; state.cashFrom = r.cashFrom || ''; state.cashTo = r.cashTo || '';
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
  const verifyTok = new URLSearchParams(location.search).get('verify');
  if (verifyTok) state.verifyToken = verifyTok;
  if (authError) history.replaceState({}, '', location.pathname);
  // SW register/update pehle paint ke baad: boot ko slow nahi karega.
  setTimeout(() => registerServiceWorker(), 1200);
  const pendingReady = loadPendingQueue().catch(() => {});
  window.addEventListener('online', () => { state.online = true; toast('Back online — syncing…'); render(); syncPending(); pollChatNotifications().catch(() => {}); scheduleChatPolling(); checkForAppUpdate({ force: true }); });
  window.addEventListener('offline', () => { state.online = false; scheduleChatPolling(); render(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (appLocked()) render();
      syncPending();
      if (state.tab === 'list' && state.listTab === 'chat' && state.list) {
        loadChatMessages(state.list.list.id, { after: true }).catch(() => {});
      } else pollChatNotifications().catch(() => {});
      scheduleChatPolling(); checkForAppUpdate();
    } else { relockSafeChat(); relockApp(); clearTimeout(chatPollTimer); clearTimeout(chatBadgeTimer); saveRoute(); flushSnapshot(); }
  });
  window.addEventListener('pagehide', () => { relockSafeChat(); relockApp(); saveRoute(); flushSnapshot(); });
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
    state.googleLogin = !!snap.googleLogin; state.emailReset = !!snap.emailReset; state.turnstileSiteKey = snap.turnstileSiteKey || ''; state.androidDriveUrl = snap.androidDriveUrl || '';
    try {
      if (!sessionStorage.getItem('tk-session') && !state.joinToken && !state.resetToken && !state.verifyToken
          && !new URLSearchParams(location.search).has('chat')
          && !new URLSearchParams(location.search).has('settlement')) {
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
    if (state.verifyToken) renderAuth('verify');
    else if (state.resetToken) renderAuth('reset');
    else renderAuth('login', AUTH_ERRORS[authError] || '');
  }
  try {
    const [data] = await Promise.all([api('/api/bootstrap'), pendingReady]); // config + user + lists, queue ke saath parallel
    state.googleLogin = data.google_login === true; state.emailReset = data.email_reset === true; state.emailVerification = data.email_verification === true; state.androidDriveUrl = data.android_drive_url || ''; state.webPush = data.web_push === true; state.vapidPublicKey = data.vapid_public_key || ''; state.turnstileSiteKey = data.turnstile_site_key || '';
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
          if (route.cashbookId) state.openCashbookId = route.cashbookId;
          loadCashbooks().then(() => { if (state.tab === 'cashbook') render(); }).catch(() => {});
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
    if (new URLSearchParams(location.search).has('chat')
        || new URLSearchParams(location.search).has('settlement')) {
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
      state.androidDriveUrl = e.data.android_drive_url || ''; state.webPush = e.data.web_push === true; state.vapidPublicKey = e.data.vapid_public_key || ''; state.turnstileSiteKey = e.data.turnstile_site_key || '';
    } else {
      try { const cfg = await api('/api/config'); state.emailReset = cfg.email_reset === true; state.emailVerification = cfg.email_verification === true; state.googleLogin = cfg.google_login === true; state.androidDriveUrl = cfg.android_drive_url || ''; state.webPush = cfg.web_push === true; state.vapidPublicKey = cfg.vapid_public_key || ''; state.turnstileSiteKey = cfg.turnstile_site_key || ''; } catch {}
    }
    const formTouched = optimisticAuth && [...document.querySelectorAll('#authform input')]
      .some((el) => el.value);
    if (formTouched) mountTurnstile();
    if (!optimisticAuth || !formTouched) {
      if (state.verifyToken) renderAuth('verify');
      else if (state.resetToken) renderAuth('reset');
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
  if (on) { syncThemeColor(); syncAuthViewport(); }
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

// Cloudflare Turnstile captcha: site key config se aati hai (dono key set
// hon tabhi). Managed + interaction-only: aam user ko kuch dikhta hi nahi,
// shak ho tabhi chhota check aata hai. Token server siteverify se check
// karta hai; har form ka action alag, token replay nahi hota.
let turnstileScriptPromise = null;
let turnstileWidgetId = null;
function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true; script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => { turnstileScriptPromise = null; reject(new Error('turnstile load failed')); };
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}
function mountTurnstile() {
  const box = document.getElementById('turnstile-box');
  if (!box || !state.turnstileSiteKey || box.dataset.mounted) return;
  box.dataset.mounted = '1';
  const tokenInput = document.getElementById('turnstile-token');
  loadTurnstileScript().then(() => {
    if (!document.body.contains(box)) return;
    try { if (turnstileWidgetId !== null) window.turnstile.remove(turnstileWidgetId); } catch {}
    turnstileWidgetId = window.turnstile.render(box, {
      sitekey: state.turnstileSiteKey,
      action: box.dataset.action || 'login',
      theme: 'auto',
      size: 'flexible',
      appearance: 'interaction-only',
      'refresh-expired': 'auto',
      callback: (token) => { if (tokenInput) tokenInput.value = token; },
      'expired-callback': () => { if (tokenInput) tokenInput.value = ''; },
      'error-callback': () => { if (tokenInput) tokenInput.value = ''; },
    });
  }).catch(() => { box.dataset.mounted = ''; });
}

function renderAuth(mode, errMsg = '', okMsg = '', values = {}, lockSeconds = 0) {
  // Auth DOM main-shell DOM ko replace karta hai; purana render-cache
  // login ke baad wahi HTML samajh kar screen badalna rok sakta tha.
  lastRenderedHtml = '';
  setAuthMode(true);
  const isSignup = mode === 'signup';
  const isRecover = mode === 'recover';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';
  const isVerify = mode === 'verify';
  const modeTitle = isSignup ? 'Create your account' : isForgot ? 'Reset your password'
    : isRecover ? 'Use your recovery code' : isReset ? 'Set a new password'
    : isVerify ? 'Verify your email' : 'Welcome back';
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
      ${(isRecover || isForgot || isReset || isVerify) ? '' : googleButton(isSignup)}
      <form id="authform" class="auth-form" novalidate>

      ${isSignup ? `<label>Name</label><input name="name" autocomplete="name" required placeholder="Your name" value="${esc(values.name || '')}">` : ''}
      ${isReset ? '<p class="muted">Set a new password for your account. This link works once.</p>'
        : isVerify
          ? (state.verifyToken
            ? '<p class="muted">Tap the button below to verify your email and activate your account.</p>'
            : `<p class="muted">Your email is not verified yet. Enter it and we will send a new verification link.</p><label>Email</label><input name="email" type="email" autocomplete="email" required placeholder="you@email.com" value="${esc(values.email || '')}">`)
          : `<label>Email</label><input name="email" type="email" autocomplete="email" required placeholder="you@email.com" value="${esc(values.email || '')}">`}
      ${isSignup && state.emailVerification ? '<p class="muted">We will email you a verification link to activate your account.</p>' : ''}
      ${isVerify ? ''
        : isForgot
        ? (state.emailReset
          ? '<p class="muted">We will email you a password reset link. It works once and expires in 1 hour.</p>'
          : '<p class="muted"><b>Email reset is not active yet.</b> Use your recovery code below to change your password.</p>')
        : isRecover
          ? `<label>Recovery code</label><input name="recovery_code" required placeholder="TK-XXXX-XXXX-XXXX">${pwField('new_password', 'New password', 'new-password', 'At least 8 characters')}`
          : isReset
            ? pwField('new_password', 'New password', 'new-password', 'At least 8 characters')
            : pwField('password', 'Password', isSignup ? 'new-password' : 'current-password', 'At least 8 characters')}
      
      ${(isReset || (isVerify && state.verifyToken)) ? '' : `<div id="turnstile-box" class="turnstile-box" data-action="${isVerify ? 'resend' : mode}" tabindex="-1" aria-label="Security check"></div><input type="hidden" name="turnstile_token" id="turnstile-token" value="">`}
      <button type="submit" id="auth-submit" class="btn auth-submit" style="width:100%">${isSignup ? 'Create account' : isForgot ? 'Email me a reset link' : isVerify ? (state.verifyToken ? 'Verify my email' : 'Resend verification email') : (isRecover || isReset) ? 'Change password' : 'Log in'}</button>
          </form>
    </main>
    <nav class="auth-links">
      ${isSignup
        ? '<div>Already have an account? <a href="#" id="to-login">Log in</a></div>'
        : (isRecover || isForgot || isReset || isVerify)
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
  mountTurnstile();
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
    if (!isReset && !(isVerify && state.verifyToken) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(fd.email || '').trim())) {
      showError('Enter a valid email'); form.elements.email?.focus(); return;
    }
    if (isSignup && String(fd.name || '').trim().length < 2) {
      showError('Enter your name'); form.elements.name?.focus(); return;
    }
    if (!isForgot && !isVerify && String(fd.password || fd.new_password || '').length < 8) {
      showError('Password must be at least 8 characters');
      (form.elements.password || form.elements.new_password)?.focus(); return;
    }
    if (isRecover && !String(fd.recovery_code || '').trim()) {
      showError('Enter your recovery code'); form.elements.recovery_code?.focus(); return;
    }
    if (!isReset && !(isVerify && state.verifyToken) && state.turnstileSiteKey && !String(fd.turnstile_token || '')) {
      showError('Please complete the security check, then try again.');
      document.getElementById('turnstile-box')?.focus();
      return;
    }
    // Tap hote hi turant feedback: spinner + disabled, taaki button
    // "kaam nahi kar raha" na lage jab server password check kar raha ho.
    authBusy = true;
    errBox.hidden = true;
    const btn = document.getElementById('auth-submit');
    const btnLabel = btn.textContent;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${isSignup ? 'Creating account…' : (isForgot || isVerify) ? 'Sending…' : (isRecover || isReset) ? 'Changing password…' : 'Logging in…'}`;
    form.setAttribute('aria-busy', 'true');
    form.querySelectorAll('input, .eyebtn').forEach((el) => { el.disabled = true; });
    try {
      if (isVerify && state.verifyToken) {
        const data = await api('/api/verify-email', { method: 'POST', body: { token: state.verifyToken } });
        state.verifyToken = null;
        history.replaceState({}, '', '/');
        renderAuth('login', '', data.message);
        return;
      }
      if (isVerify) {
        const data = await api('/api/resend-verification', { method: 'POST', body: fd });
        renderAuth('verify', '', data.message, fd);
        return;
      }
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
      if (data.verification_required) {
        if (data.email_verification !== undefined) state.emailVerification = data.email_verification === true;
        renderRecovery(data.recovery_code, data.message);
        return;
      }
      state.me = data.user;
      state.tab = 'lists'; state.listTab = 'entries'; state.list = null; state.menuOpen = false; state.profileEdit = false;
      lastRenderedHtml = '';
      if (data.google_login !== undefined) state.googleLogin = data.google_login === true;
      if (data.email_reset !== undefined) state.emailReset = data.email_reset === true;
      if (data.email_verification !== undefined) state.emailVerification = data.email_verification === true;
      if (data.android_drive_url !== undefined) state.androidDriveUrl = data.android_drive_url || ''; state.webPush = data.web_push === true; state.vapidPublicKey = data.vapid_public_key || ''; state.turnstileSiteKey = data.turnstile_site_key || '';
      if (Array.isArray(data.lists)) { state.lists = data.lists; seedGetCache('/api/lists', { lists: data.lists }); }
      if (data.recovery_code) { renderRecovery(data.recovery_code); return; }
      if (state.joinToken) { await doJoin(); await loadLists(); }
      else if (!Array.isArray(data.lists)) await loadLists();
      render(); saveSnapshot();
    } catch (err) {
      if (err.data?.email_unverified) { renderAuth('verify', '', err.message, { email: err.data.email || fd.email }); return; }
      renderAuth(mode, err.message, '', fd, err.data?.retry_after_seconds || 0);
    }
  };
}

function renderRecovery(code, verifyMessage = '') {
  lastRenderedHtml = '';
  setAuthMode(true);
  $app.innerHTML = `<div class="wrap auth-wrap auth-recovery-code">
    <h1>Save your recovery code 🔑</h1>
    <p class="sub">If you forget your password, this code is the only way back in.
    It is shown <b>only now</b> — take a screenshot or write it down.</p>
    ${verifyMessage ? `<div class="note auth-ok">${esc(verifyMessage)}</div>` : ''}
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
    if (verifyMessage) { renderAuth('login', '', verifyMessage); return; }
    state.tab = 'lists'; state.listTab = 'entries'; state.list = null; lastRenderedHtml = '';
    if (state.joinToken) { await doJoin(); await loadLists(); }
    render(); saveSnapshot();
  };
}

