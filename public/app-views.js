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
      text = `Hi ${displayFirstName(toMember?.name || 'there')}, I have marked ${rs(amt)} as settled for our SabkaSplit list "${state.list.list.name}". Please check it in the app, and raise an objection there if it is wrong. Thank you!`;
    } else if (to === state.me.id) {
      target = fromMember;
      const upiLine = state.me.upi_id ? ` You can pay to my UPI ID: ${state.me.upi_id}.` : ' Please let me know if you need my UPI ID.';
      text = `Hi ${displayFirstName(fromMember?.name || 'there')}, gentle reminder: ${rs(amt)} is due for our SabkaSplit list "${state.list.list.name}".${upiLine} Thank you!`;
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
  if (typeof bindSettlementActions === 'function') bindSettlementActions($app);
  on('install-app', doInstall);
  on('copy-username', async () => {
    try { await navigator.clipboard.writeText('@' + (state.me.username || '')); toast('Username copied: @' + state.me.username); }
    catch { toast('Your username: @' + state.me.username); }
  });
  if (typeof bindCsvImport === 'function') bindCsvImport();
  if (typeof bindPushSettings === 'function') bindPushSettings();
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
    if (el.dataset.activitySettlement) {
      const [settlementListId, settlementId] = el.dataset.activitySettlement.split('|');
      try { await openList(settlementListId); } catch { /* detail API will show the error */ }
      openSettlementDetail(settlementListId, settlementId, {
        returnTab: state.tab === 'activity' ? 'activity' : null,
      });
      return;
    }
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
  on('account-back', () => { state.accountView = state.accountView === 'push' ? 'prefs' : ''; state.profileEdit = false; render(); scrollAppTo(0); });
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
  pinForm('app-pin-set-form', async (d) => {
    checkPinPair(d);
    await api('/api/me/app-pin', { method: 'POST', body: { pin: d.pin } });
    state.me.app_lock = true; state.appUnlocked = true; saveSnapshot();
    toast('Full app lock is on 🔒'); render();
  });
  pinForm('app-pin-change-form', async (d) => {
    checkPinPair(d);
    await api('/api/me/app-pin', { method: 'POST', body: { pin: d.pin, current_pin: d.current_pin } });
    toast('Full app lock PIN changed ✓'); render();
  });
  pinForm('app-pin-remove-form', async (d) => {
    await api('/api/me/app-pin', { method: 'DELETE', body: { current_pin: d.current_pin } });
    state.me.app_lock = false; state.appUnlocked = false; saveSnapshot();
    toast('Full app lock removed'); render();
  });
  pinForm('app-pin-reset-form', async (d) => {
    await api('/api/me/app-pin/reset', { method: 'POST',
      body: { password: d.password || '', recovery_code: d.recovery_code || '' } });
    state.me.app_lock = false; state.appUnlocked = false; saveSnapshot();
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

