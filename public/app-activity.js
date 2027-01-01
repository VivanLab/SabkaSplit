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
    r.status ? `<span class="act-pill act-pill-settle ${['confirmed', 'settled'].includes(r.status) ? 'ok' : r.status === 'pending' ? 'wait' : 'bad'}">${['confirmed', 'settled'].includes(r.status) ? '✓ Settled' : r.status === 'objection' ? '! Objection raised' : r.status === 'cancelled' ? 'Cancelled / reopened' : r.status === 'withdrawn' ? 'Objection withdrawn' : r.status === 'pending' ? 'Payment marked' : '✕ Not received'}</span>` : '',
  ].join('');
  const sub = [chips, r.sub ? `<span class="act-subtext">${esc(r.sub)}</span>` : ''].filter(Boolean).join('');
  return `<button type="button" class="actrow" data-activity-list="${d.list.id}" data-activity-entry="${r.entryId || ''}" ${h.settlement_id ? `data-activity-settlement="${d.list.id}|${h.settlement_id}"` : ''}>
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

function otherSettlementInfoHtml(d, p, settled = null) {
  const from = d.members.find((m) => m.id === p.from_id);
  const to = d.members.find((m) => m.id === p.to_id);
  if (settled) {
    const active = settled.active_objections || [];
    const canObject = settled.status === 'confirmed'
      && settled.marked_by_id !== state.me.id && !settled.my_objection;
    const status = settled.status === 'disputed'
      ? `Objection raised${active[0] ? ` · ${objectionReasonLabel(active[0].reason)}` : ''} · amount reopened`
      : settled.status === 'cancelled' ? 'Cancelled / reopened' : 'Settled';
    return `<div class="other-settlement-row">
      <span class="other-settlement-main"><b>${esc(from?.name || 'Member')}</b> → <b>${esc(to?.name || 'Member')}</b></span>
      <strong>${rs(settled.amount_paise)}</strong>
      <span class="other-settlement-meta">${esc(d.list.name)} · ${esc(status)} · ${esc(settlementMarkedByText(d.members, settled))}</span>
      <span class="other-settlement-action">
        <button type="button" class="btn ghost bal-btn" data-settlement-detail="${d.list.id}|${settled.id}">${settled.status === 'disputed' || settled.my_objection ? 'View objection' : canObject ? 'Raise objection' : 'View'}</button>
      </span>
    </div>`;
  }
  return `<div class="other-settlement-row">
    <span class="other-settlement-main"><b>${esc(from?.name || 'Member')}</b> → <b>${esc(to?.name || 'Member')}</b></span>
    <strong>${rs(p.amount_paise)}</strong>
    <span class="other-settlement-meta">${esc(d.list.name)} · To settle</span>
  </div>`;
}

function viewPayments() {
  const details = state.allDetails || [];
  const objectionRows = [], toPayRows = [], toReceiveRows = [];
  const settledRows = [], otherRows = [];
  for (const d of details) {
    for (const s of d.settlements || []) {
      const involvesMe = s.from_id === state.me.id || s.to_id === state.me.id
        || s.marked_by_id === state.me.id || Boolean(s.my_objection);
      if (s.status === 'disputed') {
        if (involvesMe) objectionRows.push({ d, s });
        else otherRows.push({ d, p: s, settled: s });
      } else if (['confirmed', 'cancelled'].includes(s.status)) {
        if (s.from_id === state.me.id || s.to_id === state.me.id) settledRows.push({ d, s });
        else otherRows.push({ d, p: s, settled: s });
      }
    }
    for (const p of d.payments) {
      const row = { d, p };
      if (p.from_id === state.me.id) toPayRows.push(row);
      else if (p.to_id === state.me.id) toReceiveRows.push(row);
      else otherRows.push(row);
    }
  }
  const byAmount = (a, b) => (b.p?.amount_paise || b.s?.amount_paise || 0)
    - (a.p?.amount_paise || a.s?.amount_paise || 0);
  objectionRows.sort(byAmount); toPayRows.sort(byAmount);
  toReceiveRows.sort(byAmount); otherRows.sort(byAmount);
  settledRows.sort((a, b) => (b.s.created_at || 0) - (a.s.created_at || 0));
  const visibleSettledRows = settledRows.slice(0, 20);
  const totalToPay = toPayRows.reduce((sum, r) => sum + r.p.amount_paise, 0);
  const totalToReceive = toReceiveRows.reduce((sum, r) => sum + r.p.amount_paise, 0);
  const objectionCount = objectionRows.reduce(
    (sum, r) => sum + (r.s.active_objections || []).length, 0);
  const nothing = !objectionRows.length && !toPayRows.length
    && !toReceiveRows.length && !visibleSettledRows.length && !otherRows.length;
  return `
    <div class="stickyhead payments-sticky"><div class="topline payments-topline">
      <span class="hello grow">Payments</span>
      ${refreshButtonHtml()}
    </div></div>
    <section class="payments-summary" aria-label="Payments summary">
      <span class="payments-summary-label">Total to pay</span>
      <strong>${rs(totalToPay)}</strong>
      <span>${toPayRows.length} to pay · ${toReceiveRows.length} to receive${totalToReceive ? ` (${rs(totalToReceive)})` : ''} · ${objectionCount} objection${objectionCount === 1 ? '' : 's'} raised</span>
    </section>
    ${nothing ? emptyState('✅', 'Nothing to pay', 'Nothing to pay and no objections raised ✓') : ''}
    ${objectionRows.length ? `<div class="datehead objection-head">! Objection raised (${objectionRows.length})</div>
      ${objectionRows.map((r) => settledSettlementCard(r.d, r.s, { showList: true })).join('')}` : ''}
    ${toPayRows.length ? `<div class="datehead">To pay (${toPayRows.length})</div>
      ${toPayRows.map((r) => settlementPaymentCard(r.d, r.p, 0, { showList: true })).join('')}` : ''}
    ${toReceiveRows.length ? `<div class="datehead">To receive (${toReceiveRows.length})</div>
      ${toReceiveRows.map((r) => settlementPaymentCard(r.d, r.p, 0, { showList: true })).join('')}` : ''}
    ${visibleSettledRows.length ? `<div class="datehead">Settled payments</div>
      ${visibleSettledRows.map((r) => settledSettlementCard(r.d, r.s, { showList: true })).join('')}` : ''}
    ${otherRows.length ? `<div class="datehead">Other members' settlements (${otherRows.length})</div>
      <section class="card other-settlements" aria-label="Other members' settlements">
        <p class="other-settlements-note">Payments between other members. Settled payments can be viewed, and you can raise an objection if one is wrong.</p>
        ${otherRows.map((r) => otherSettlementInfoHtml(r.d, r.p, r.settled || null)).join('')}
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
  const chip = (label, value) => `<span class="admin-chip"><small>${label}</small><b>${value}</b></span>`;
  const rows = a?.accounts?.length ? a.accounts.map((u) => {
    const isSelf = u.email.toLowerCase() === state.me.email.toLowerCase();
    const searchText = `${u.name || ''} ${u.username || ''} ${u.email || ''}`.toLowerCase();
    const login = u.google && u.pw_login ? 'Google + Password' : u.google ? 'Google' : 'Password';
    const locks = [u.app_lock ? 'App lock on' : '', u.safe_chat_lock ? 'Chat lock on' : ''].filter(Boolean).join(' · ') || 'No lock';
    return `
    <div class="admin-account" data-admin-row data-admin-search="${esc(searchText)}">
      <span class="avatar admin-avatar" aria-hidden="true">${esc(nameInitials(u.name))}</span>
      <div class="admin-account-main">
        <div class="admin-account-top"><b>${esc(u.name)}</b>${isSelf ? '<span class="admin-you">You (admin)</span>' : ''}</div>
        <span class="admin-account-id muted">@${esc(u.username || '—')} · ${esc(u.email)}</span>
        <span class="admin-chips">
          ${chip('Login', login)}${chip('Verified', u.email_verified ? 'Yes' : 'No')}${chip('Lock', locks)}
          ${chip('Joined', fmtDateTime(u.created_at))}${chip('Last active', u.last_active_at ? fmtDateTime(u.last_active_at) : '—')}
          ${chip('Lists', u.lists_count)}${chip('Cashbooks', u.cashbooks_count ?? 0)}
          ${chip('Split entries', u.entries_count)}${chip('Cash entries', u.cash_entries_count ?? 0)}
        </span>
      </div>
      ${isSelf ? '' : `<span class="admin-menu-wrap">
            <button type="button" class="iconcircle admin-menu-btn" data-admin-menu="${esc(u.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="More options for ${esc(u.name)}">⋯</button>
            <span class="admin-menu" data-admin-menu-panel="${esc(u.id)}" role="menu" hidden>
              <button type="button" class="danger-item admin-delete" data-admin-delete="${esc(u.id)}">Delete account</button>
            </span>
          </span>`}
    </div>`;
  }).join('') : '';
  const accountCount = a?.accounts?.length || 0;
  return `<div class="card admin-card">
      <div class="admin-head"><b>Accounts</b><span class="admin-privacy">Only you · never passwords, UPI, mobile or balances</span></div>
      ${state.adminError ? `<p class="admin-error">${esc(state.adminError)}</p>` : ''}
      ${a ? `<div class="admin-stats">${stat('Total', a.stats.total_accounts, 'admin-stat-main')}${stat('New today', a.stats.new_today)}${stat('New 7d', a.stats.new_7_days)}${stat('Active 30d', a.stats.active_30_days)}</div>
        <div class="admin-search-row">
          <div class="admin-search-box">
            <span class="search-box-ic" aria-hidden="true">🔍</span>
            <input id="admin-search" type="search" placeholder="Search name, username or email" aria-label="Search accounts" autocomplete="off">
          </div>
          <span class="muted admin-search-count" id="admin-search-count" aria-live="polite">${accountCount}</span>
        </div>
        <div class="admin-list" id="admin-list">${rows || '<p class="muted">No accounts yet.</p>'}
          <p class="muted admin-no-results" id="admin-no-results" hidden>No accounts match this search.</p>
        </div>`
      : `<button type="button" class="btn secondary admin-open" id="admin-accounts" ${state.adminLoading ? 'disabled aria-busy="true"' : ''}>${state.adminLoading ? 'Loading…' : 'View accounts'}</button>`}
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
    upload: lineIcon('<path d="M12 16V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 16v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3"/>'),
  };
  const themeCard = (v, label, note) => `<button type="button" class="theme-card ${pref === v ? 'selected' : ''}" data-theme-pref="${v}" aria-pressed="${pref === v}">
      <span class="theme-preview theme-preview-${v}" aria-hidden="true"><i></i><i></i><i></i></span>
      <b>${label}</b><small>${note}</small>
      <span class="theme-tick" aria-hidden="true">${pref === v ? '✓' : ''}</span></button>`;
  const sub = state.accountView || '';
  const titles = { profile: 'Your profile', login: 'Login details', chatlock: 'Safe Chat lock', applock: 'Full app lock', prefs: 'Preferences', push: 'Push notifications', 'import-split': 'Import Split Data', 'import-cashbook': 'Import Cashbook Data', install: 'Install app', export: 'Export data', info: 'Info' };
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
      <button type="button" class="account-row" id="goto-payments"><span class="account-row-icon" aria-hidden="true">${ICONS.payments}</span><span class="account-row-main"><b>Payments</b><small>Amounts to pay, receive and objections</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="goto-activity"><span class="account-row-icon" aria-hidden="true">🕘</span><span class="account-row-main"><b>Activity</b><small>Recent changes across your split lists</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      ${row('login', ICONS.login, 'Login details', 'Email, password and close account')}
      ${row('applock', ICONS.chatlock, 'Full app lock', state.me.app_lock ? 'On · PIN for the whole app' : 'Off · PIN for the whole app')}
      ${row('chatlock', ICONS.chatlock, 'Safe Chat lock', state.me.safe_chat_lock ? 'On · 4-digit PIN' : 'Off · set a 4-digit PIN')}
      ${row('prefs', ICONS.prefs, 'Preferences', 'Default home, theme and notifications')}
      ${row('import-split', ICONS.upload, 'Import Split Data', 'Upload a CSV or PDF file into a split list')}
      ${row('import-cashbook', ICONS.upload, 'Import Cashbook Data', 'Upload a CSV or PDF file into a cashbook')}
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

  if (sub === 'applock') {
    const lockOn = Boolean(state.me.app_lock);
    const pinInput = (name, label) => `<label>${label}</label><input name="${name}" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required placeholder="••••" aria-label="${label}">`;
    return `${head}
    <div class="card account-sub-card">
      <div class="account-info-row account-info-row-last"><span class="account-row-icon" aria-hidden="true">${ICONS.chatlock}</span>
        <span class="account-row-main"><b>Full app lock</b><small>${lockOn ? 'A 4-digit PIN is asked when the app opens and when you return from the background.' : 'Set a 4-digit PIN for the whole app. It is separate from the Safe Chat lock PIN.'}</small></span>
        <span class="account-pill">${lockOn ? 'On 🔒' : 'Off'}</span></div>
      <p class="muted">This PIN is separate from Safe Chat lock — both can be on, and unlocking the app does not unlock Safe Chat. The PIN is stored only as a secure hash on the server. Five wrong tries lock PIN entry for 15 minutes. Note: phone notification previews can still show on the lock screen unless you hide previews in your phone settings.</p>
    </div>
    ${lockOn ? `
    <div class="datehead">Change PIN</div>
    <div class="card account-sub-card"><form id="app-pin-change-form">
      ${pinInput('current_pin', 'Current PIN')}
      ${pinInput('pin', 'New 4-digit PIN')}
      ${pinInput('pin_confirm', 'Repeat new PIN')}
      <div style="height:12px"></div>
      <button class="btn secondary" style="width:100%">Change PIN</button>
    </form></div>
    <div class="datehead">Remove PIN</div>
    <div class="card account-sub-card"><form id="app-pin-remove-form">
      ${pinInput('current_pin', 'Current PIN')}
      <div style="height:12px"></div>
      <button class="btn danger" style="width:100%">Remove Full app lock</button>
    </form></div>
    <div class="datehead">Forgot PIN?</div>
    <div class="card account-sub-card"><form id="app-pin-reset-form">
      ${state.me.google
        ? '<p class="muted">This account signs in with Google. For safety, log out, sign in with Google again, then reset the PIN here within 10 minutes.</p>'
        : `${pwField('password', 'Account password', 'current-password')}
      <label>Or recovery code</label><input name="recovery_code" autocomplete="off" autocapitalize="characters" placeholder="TK-XXXX-XXXX-XXXX">`}
      <div style="height:12px"></div>
      <button class="btn secondary" style="width:100%">Reset PIN</button>
      <p class="muted">Resetting removes the Full app lock PIN only. Safe Chat lock is not changed.</p>
    </form></div>`
    : `
    <div class="datehead">Set PIN</div>
    <div class="card account-sub-card"><form id="app-pin-set-form">
      ${pinInput('pin', '4-digit PIN')}
      ${pinInput('pin_confirm', 'Repeat PIN')}
      <div style="height:12px"></div>
      <button class="btn" style="width:100%">Set Full app lock</button>
      <p class="muted">Forgot it later? Your account password or recovery code can reset it. The lock starts when the app goes to the background or is reopened.</p>
    </form></div>`}`;
  }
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
    <div class="datehead">Notifications</div>
    <div class="card account-menu account-sub-menu">
      <button type="button" class="account-row" data-account-view="push">
        <span class="account-row-icon" aria-hidden="true">${ICONS.bell}</span>
        <span class="account-row-main"><b>Push notifications</b><small>Master switch, every list chat and every direct chat</small></span>
        <span class="account-pill">${state.me.push_notifications_enabled === false ? 'Off' : 'On'}</span>
        <span class="account-chevron" aria-hidden="true">›</span>
      </button>
    </div>`;
  if (sub === 'push') return `${head}${pushSettingsPageHtml()}`;
  if (sub === 'import-split') return `${head}${csvImportHtml()}`;
  if (sub === 'import-cashbook') return `${head}${cashCsvImportHtml()}`;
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

