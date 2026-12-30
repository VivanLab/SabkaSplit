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
    // Chat chhodte hi focus chhodo, warna iOS accessory bar (^ v ✓) footer
    // ke upar aadhi chipki reh jati hai.
    if (document.activeElement?.id === 'chat-input') document.activeElement.blur();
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
      </button>${navItem('cashbook', 'Cashbook')}${navItem('account', 'Settings')}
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
      : state.tab === 'cashbook' ? (state.cashbook ? null : loadCashbooks())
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

