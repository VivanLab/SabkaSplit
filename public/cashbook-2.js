// Cashbook members/invite/menu/settings + bindings (split, load order cashbook.js ke baad).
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
  const expiry = inviteExpiryInfo(b.invite_expires_at);
  const shareText = `Join the "${b.name}" cash book on SabkaSplit. Invite link (valid 72 hours): ${link}`;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Invite people</div><span></span></div>
    <div class="invite-hero"><span class="listbadge invite-list-badge">📒</span>
      <span class="invite-hero-main"><b>${esc(b.name)}</b>
      <small>Anyone with this link or QR can create an account and join this cash book. ${esc(expiry.label)}</small></span></div>
    <div class="qrbox invite-qr" data-qr="${esc(link)}">${qrSvg(link)}</div>
    <div class="invite-link-strip"><input readonly value="${esc(link)}" id="cash-invite-link" aria-label="Invite link"></div>
    <div class="invite-actions">
      <button class="btn invite-copy-btn" id="cash-copy-invite" ${expiry.expired ? 'disabled' : ''}>Copy link</button>
      ${expiry.expired
        ? '<button class="btn secondary invite-whatsapp-btn" disabled>WhatsApp</button>'
        : `<a class="btn secondary invite-whatsapp-btn" target="_blank" rel="noopener"
        href="https://wa.me/?text=${encodeURIComponent(shareText)}">WhatsApp</a>`}
    </div>
    <p class="muted invite-note">${expiry.expired && b.owner_id !== state.me.id
      ? 'Ask the cash book creator to make a new invite link.'
      : 'Share it only with your people.'}</p>
    ${b.owner_id === state.me.id ? `<button type="button" class="invite-rotate" id="cash-rotate-invite">${expiry.expired ? 'Create a new link (valid 72 hours)' : 'Disable old link, make a new one'}</button>` : ''}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('cash-copy-invite').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied'); }
    catch { document.getElementById('cash-invite-link').select(); toast('Link selected — copy it'); }
  };
  const cashRot = document.getElementById('cash-rotate-invite');
  if (cashRot) cashRot.onclick = async () => {
    if (!await confirmDialog({ title: 'Make a new invite link?',
      body: 'The old invite link will stop working.', confirmLabel: 'New link', danger: true })) return;
    try {
      const rotated = await api(`/api/lists/${b.id}/invite/rotate`, { method: 'POST', body: {} });
      b.invite_token = rotated.invite_token;
      b.invite_expires_at = rotated.invite_expires_at;
      const listed = (state.cashbooks || []).find((x) => x.id === b.id);
      if (listed) { listed.invite_token = rotated.invite_token; listed.invite_expires_at = rotated.invite_expires_at; }
      openCashInviteSheet(); toast('New link created');
    } catch (e) { toast(e.message); }
  };
}
function openCashBookMenu() {
  const d = state.cashbook;
  if (!d) return;
  const b = d.cashbook, isOwner = b.owner_id === state.me.id;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Cash book options</div><span></span></div>
    <div class="cash-menu-list">
      <button type="button" class="account-row" id="cash-members"><span class="account-row-icon" aria-hidden="true">👥</span><span class="account-row-main"><b>Members</b><small>${d.members.length} ${d.members.length === 1 ? 'person' : 'people'} in this book</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-invite"><span class="account-row-icon" aria-hidden="true">🔗</span><span class="account-row-main"><b>Invite</b><small>Link, QR and WhatsApp</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-refresh"><span class="account-row-icon" aria-hidden="true">↻</span><span class="account-row-main"><b>Refresh app</b><small>Load the latest version</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
    </div>
    ${isOwner ? `<label>Cash book name</label><input id="cb-edit-name" value="${esc(b.name)}" maxlength="80">
    <label>Opening balance (₹)</label><input id="cb-edit-opening" inputmode="none" readonly value="${b.opening_balance_paise / 100}">
    <div style="height:12px"></div><button class="btn" id="cb-save-settings" style="width:100%">Save settings</button>
    <div style="height:18px"></div>
    <button class="btn danger" id="cb-delete-book" style="width:100%">Delete cash book</button>
    <p class="muted">Deleting removes all entries and bill photos in this book for every member.</p>`
    : '<p class="muted">Only the cash book creator can change book settings or delete the book.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('cash-members').onclick = () => { closeSheet(); loadFriends().catch(() => {}).finally(openCashMembersSheet); };
  document.getElementById('cash-invite').onclick = () => { closeSheet(); openCashInviteSheet(); };
  document.getElementById('cash-refresh').onclick = () => { closeSheet(); fullAppRefresh(); };
  const save = document.getElementById('cb-save-settings');
  if (save) save.onclick = async (e) => {
    const name = document.getElementById('cb-edit-name').value.trim();
    const opening = calcPaise(document.getElementById('cb-edit-opening').value);
    if (name.length < 2) { toast('Enter a cash book name'); return; }
    const restore = setButtonBusy(e.currentTarget, 'Saving…');
    if (!restore) return;
    try {
      await api(`/api/cashbooks/${b.id}`, { method: 'PATCH', body: { name, opening_balance_paise: opening } });
      invalidateCashReport(); closeSheet(); toast('Cash book settings saved ✓');
      await Promise.all([openCashbook(b.id, { fresh: true }), loadCashbooks(true)]); render();
    } catch (err) { restore(); toast(err.message); }
  };
  const del = document.getElementById('cb-delete-book');
  if (del) del.onclick = async () => {
    if (!await confirmDialog({ title: `Delete "${b.name}"?`,
      body: 'All entries and bill photos in this cash book will be deleted for every member. This cannot be undone.',
      confirmLabel: 'Continue', danger: true })) return;
    const typed = await promptSheet({ title: 'Final warning',
      body: `Type the exact cash book name to delete it forever: ${b.name}`,
      placeholder: b.name, confirmLabel: 'Delete forever', danger: true });
    if (!typed || typed.trim() !== b.name) { if (typed) toast('Name did not match — cash book not deleted'); return; }
    try {
      await api(`/api/cashbooks/${b.id}`, { method: 'DELETE', body: { confirm_name: typed.trim() } });
      closeSheet(); state.cashbook = null; state.cashbookView = 'home'; state.cashReport = null; state.cashReportKey = ''; state.cashReportDay = ''; state.cashReportDayDetail = null; state.cashReportDayEntries = null; state.cashDateFilter = ''; if (lastCashbookId() === b.id) rememberCashbook(null);
      toast('Cash book deleted');
      await loadCashbooks(true); render();
    } catch (e) { toast(e.message); }
  };
}
// ----- Optimistic cash entry speed: local totals turant, sync peeche -----
function applyCashSummaryDelta(summary, oldEntry, newEntry) {
  if (!summary) return summary;
  const t = cashToday();
  const apply = (e, sign) => {
    if (!e) return;
    const amt = Number(e.amount_paise || 0);
    const delta = sign * (e.type === 'in' ? amt : -amt);
    if (e.type === 'in') summary.total_in_paise += sign * amt;
    else summary.total_out_paise += sign * amt;
    summary.net_balance_paise += delta;
    if (e.mode === 'online') summary.online_balance_paise += delta;
    else summary.cash_in_hand_paise += delta;
    if (e.entry_date === t) {
      if (e.type === 'in') summary.today_in_paise += sign * amt;
      else summary.today_out_paise += sign * amt;
      const k = `today_${e.mode === 'online' ? 'online' : 'cash'}_${e.type}_paise`;
      summary[k] = Number(summary[k] || 0) + sign * amt;
      summary.today_balance_paise += delta;
      summary.today_entry_count = Number(summary.today_entry_count || 0) + sign;
    }
    summary.entry_count = Number(summary.entry_count || 0) + sign;
  };
  apply(oldEntry, -1); apply(newEntry, 1);
  summary.running_balance_paise = summary.cash_in_hand_paise + summary.online_balance_paise;
  return summary;
}
function applyCashDayDelta(day, oldEntry, newEntry) {
  if (!day) return day;
  const apply = (e, sign) => {
    if (!e) return;
    const amt = Number(e.amount_paise || 0);
    if (e.entry_date === day.date) {
      day[`${e.type === 'in' ? 'total_in' : 'total_out'}_paise`] += sign * amt;
      day[`${e.mode === 'online' ? 'online' : 'cash'}_${e.type}_paise`] += sign * amt;
      day.entry_count += sign;
    }
    if (e.entry_date <= day.date) {
      const delta = sign * (e.type === 'in' ? amt : -amt);
      if (e.mode === 'online') day.online_balance_paise += delta;
      else day.cash_in_hand_paise += delta;
    }
  };
  apply(oldEntry, -1); apply(newEntry, 1);
  day.net_balance_paise = day.total_in_paise - day.total_out_paise;
  day.running_balance_paise = day.cash_in_hand_paise + day.online_balance_paise;
  return day;
}
function applyCashSyncedEntry(item, serverEntry) {
  // Background sync success: pending merge pehle hi totals dikha raha tha,
  // ab base state ko final karke queue hatne par bhi wahi numbers rahen.
  const oldEntry = item.kind === 'cashbook' ? null : (item.old_entry || item.entry);
  const newEntry = item.kind === 'cashbook-delete' ? null : serverEntry;
  const book = (state.cashbooks || []).find((b) => b.id === item.list_id);
  if (book) {
    const cashDelta = (e, sign) => e && e.mode !== 'online'
      ? sign * (e.type === 'in' ? e.amount_paise : -e.amount_paise) : 0;
    book.cash_in_hand_paise = Number(book.cash_in_hand_paise || 0)
      + cashDelta(oldEntry, -1) + cashDelta(newEntry, 1);
    book.entry_count = Number(book.entry_count || 0) + (newEntry ? 1 : 0) - (oldEntry ? 1 : 0);
  }
  if (state.cashbook?.cashbook?.id === item.list_id) {
    applyCashSummaryDelta(state.cashbook.summary, oldEntry, newEntry);
    let entries = state.cashbook.entries.filter((e) =>
      e.id !== item.entry_id && e.client_uuid !== item.client_uuid);
    const q = state.cashSearch.trim().toLowerCase();
    const visible = newEntry && (q
      ? (newEntry.note || '').toLowerCase().includes(q)
        || String(newEntry.amount_paise / 100).includes(q)
        || (newEntry.creator_name || '').toLowerCase().includes(q)
      : newEntry.entry_date === (state.cashDateFilter || cashToday()));
    if (visible) entries.push(newEntry);
    state.cashbook.entries = entries.sort((a, b) =>
      b.entry_date.localeCompare(a.entry_date) || (b.created_at || 0) - (a.created_at || 0));
    const totals = state.cashbook.day_totals || (state.cashbook.day_totals = {});
    for (const [e, sign] of [[oldEntry, -1], [newEntry, 1]]) {
      if (!e) continue;
      const d = totals[e.entry_date] || (totals[e.entry_date] =
        { total_in_paise: 0, total_out_paise: 0, entry_count: 0 });
      d[e.type === 'in' ? 'total_in_paise' : 'total_out_paise'] += sign * e.amount_paise;
      d.entry_count += sign;
    }
  }
  const detail = state.cashReportDayDetail;
  if (detail?.bookId === item.list_id && detail.day)
    applyCashDayDelta(detail.day, oldEntry, newEntry);
  const box = state.cashReportDayEntries;
  if (box?.bookId === item.list_id) {
    box.entries = box.entries.filter((e) =>
      e.id !== item.entry_id && e.client_uuid !== item.client_uuid);
    if (newEntry && newEntry.entry_date === box.date) box.entries.push(newEntry);
    box.entries.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  }
  invalidateCashReport();
  saveSnapshot();
}

// ----- Report day page (alag page, inline drop nahi) -----
function viewCashReportDay(d) {
  const date = state.cashReportDay || cashToday();
  const detailBox = state.cashReportDayDetail;
  const detail = detailBox?.date === date && detailBox?.bookId === d.cashbook.id
    ? detailBox : null;
  const day = detail?.day ? cashDayWithPending(detail.day, d.cashbook.id) : null;
  const reportDay = !day && state.cashReport
    ? (cashReportWithPending(state.cashReport, d.cashbook.id).days || [])
        .find((x) => x.date === date) : null;
  const entries = cashDayPageEntries(date);
  const box = state.cashReportDayEntries;
  const loading = !day && detail?.loading;
  const count = day ? day.entry_count : reportDay ? reportDay.entry_count : entries.length;
  const totalOut = day ? day.total_out_paise : reportDay?.total_out_paise;
  const totalIn = day ? day.total_in_paise : reportDay?.total_in_paise;
  const cashHand = day ? day.cash_in_hand_paise : null;
  const dayBalance = day ? day.net_balance_paise
    : reportDay ? reportDay.total_in_paise - reportDay.total_out_paise : null;
  const entriesHtml = box?.loading && !entries.length
    ? `<div class="cash-report-loading" role="status"><span class="spinner" aria-hidden="true"></span><b>Loading entries…</b></div>`
    : box?.error && !entries.length
      ? `<div class="cash-empty cash-empty-search"><b>Entries could not load</b><p>${esc(box.error)}</p>
          <button type="button" class="btn secondary" data-cash-day-retry="${date}">Try again</button></div>`
      : entries.length ? `<div class="cash-entries">${entries.map(cashEntryRow).join('')}</div>
          ${box?.hasMore ? `<button type="button" class="btn secondary cash-report-day-more"
            data-cash-day-more="${date}" ${box.loadingMore ? 'disabled aria-busy="true"' : ''}>
            ${box.loadingMore ? 'Loading…' : 'Load more entries'}</button>` : ''}`
        : `<div class="cash-empty cash-empty-search"><div class="cash-empty-art" aria-hidden="true"><span>📋</span></div>
            <b>No entries on this date</b><p>Add the first entry for ${cashDayLabel(date)} below.</p></div>`;
  return `<div class="stickyhead cash-daypage-sticky"><div class="cash-daypage-head">
      <button type="button" class="cash-daypage-back" id="cash-day-back" aria-label="Back to report">‹</button>
      <h1>Report of ${cashDayLabel(date)}</h1><span aria-hidden="true"></span></div></div>
    <section class="cash-summary-strip cash-daypage-summary" aria-label="Day summary">
      <div class="cash-summary-main">
        <div class="cash-summary-item"><span class="cash-summary-ic hand" aria-hidden="true">₹</span>
          <span><b class="${cashHand === null ? '' : cashHand < 0 ? 'neg' : 'pos'}">${cashHand === null ? '…' : cashSignedPlus(cashHand)}</b>
          <small>Cash in hand${date === cashToday() ? '' : ' · as of ' + cashDayLabel(date)}</small></span></div>
        <div class="cash-summary-item"><span class="cash-summary-ic coins" aria-hidden="true">◉</span>
          <span><b class="cash-today-bal">${dayBalance === null ? '…' : cashSignedPlus(dayBalance)}</b><small>Day Balance</small></span></div>
        <button type="button" class="cash-summary-toggle" id="cash-day-summary-toggle"
          aria-label="Show day balance details" aria-haspopup="dialog" ${loading ? 'disabled aria-busy="true"' : ''}>⌄</button>
      </div>
      ${detail?.error ? `<p class="err cash-daypage-error">Balance details could not load.
        <button type="button" data-cash-day-retry="${date}">Try again</button></p>` : ''}
    </section>
    <div class="cash-dayhead cash-daypage-dayhead">
      <span class="cash-day-label"><small>${count} ${count === 1 ? 'Entry' : 'Entries'}</small><b>${fmtDate(date)}</b></span>
      <span class="cash-day-total out"><small>Total OUT</small><b>${totalOut === undefined ? '…' : rs(totalOut)}</b></span>
      <span class="cash-day-total in"><small>Total IN</small><b>${totalIn === undefined ? '…' : rs(totalIn)}</b></span></div>
    ${entriesHtml}
    <div class="cash-report-download-spacer" aria-hidden="true"></div>
    <div class="cash-report-download-bar cash-daypage-addbar">
      <button type="button" class="cash-report-download cash-daypage-add" id="cash-day-add">
        <span aria-hidden="true">＋</span> Add entry to ${cashDayLabel(date)}</button>
    </div>`;
}
async function loadCashReportDayDetail(date) {
  const bookId = state.cashbook.cashbook.id;
  state.cashReportDayDetail = { date, bookId, day: null, loading: true, error: '' };
  render();
  try {
    const { day } = await api(`/api/cashbooks/${bookId}/day?date=${date}`, { fresh: true });
    if (state.cashbookView !== 'day' || state.cashReportDay !== date
        || state.cashbook?.cashbook?.id !== bookId) return;
    state.cashReportDayDetail = { date, bookId, day, loading: false, error: '' };
  } catch (e) {
    if (state.cashbookView !== 'day' || state.cashReportDay !== date) return;
    state.cashReportDayDetail = { date, bookId, day: null, loading: false,
      error: e.message || 'Please try again.' };
  }
  if (state.tab === 'cashbook' && state.cashbookView === 'day') render();
}
function ensureCashReportDayDetail() {
  const date = state.cashReportDay;
  if (!date || state.tab !== 'cashbook' || state.cashbookView !== 'day' || !state.cashbook) return;
  const box = state.cashReportDayDetail;
  if (box && box.date === date && box.bookId === state.cashbook.cashbook.id) return;
  loadCashReportDayDetail(date).catch(() => {});
}
function openCashReportDay(date, { push = true } = {}) {
  if (!date || !state.cashbook) return;
  if (state.cashbookView === 'reports') state.cashReportScrollY = appScrollY();
  const same = state.cashReportDay === date
    && state.cashReportDayEntries?.bookId === state.cashbook.cashbook.id;
  state.cashReportDay = date;
  if (!same) { state.cashReportDayEntries = null; state.cashReportDayDetail = null; }
  state.cashbookView = 'day';
  if (push) { try { history.pushState({ cashDay: date }, '', location.pathname); } catch {} }
  render();
  ensureCashReportDayEntries();
  ensureCashReportDayDetail();
}
function closeCashReportDay() {
  state.cashbookView = 'reports';
  render();
  const y = state.cashReportScrollY || 0;
  requestAnimationFrame(() => { scrollAppTo(y); saveRoute(y); });
}
window.addEventListener('popstate', (e) => {
  if (state.tab !== 'cashbook') return;
  if (state.cashbookView === 'day' && !e.state?.cashDay) closeCashReportDay();
  else if (state.cashbookView === 'reports' && e.state?.cashDay)
    openCashReportDay(e.state.cashDay, { push: false });
});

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
  on('cash-book-switch', openCashbookSwitcher);
  on('cash-menu-btn', openCashBookMenu);
  on('cash-summary-toggle', () => openCashDaySheet(cashToday()));
  on('cash-report-filter', openCashReportFilters);
  on('cash-report-details-toggle', openCashReportSheet);
  on('cash-report-retry', () => {
    state.cashReportError = '';
    loadCashReport({ renderAfter: true }).catch(() => {});
    render();
  });
  on('cash-report-pdf', openCashPdf);
  // Competitor wheel picker: Start/End date, Remove = default bound reset.
  const applyCashBound = (changed, iso) => {
    const cur = cashReportRange();
    const r = window.TKDateWheel.normalizeRange(
      changed === 'from' ? iso : cur.from, changed === 'to' ? iso : cur.to, changed);
    if (r.moved) toast(r.moved);
    setCashReportRange(r.from, r.to);
  };
  on('cash-from', () => openDateWheelPicker({ label: 'Start Date', value: cashReportRange().from,
    onApply: (iso) => applyCashBound('from', iso),
    onRemove: () => { const r = window.TKDateWheel.normalizeRange(cashMonthStart(), cashReportRange().to, 'from');
      toast('Start date reset'); setCashReportRange(r.from, r.to); } }));
  on('cash-to', () => openDateWheelPicker({ label: 'End Date', value: cashReportRange().to,
    onApply: (iso) => applyCashBound('to', iso),
    onRemove: () => { const r = window.TKDateWheel.normalizeRange(cashReportRange().from, cashToday(), 'to');
      toast('End date reset to today'); setCashReportRange(r.from, r.to); } }));
  $app.querySelectorAll('[data-cash-report-day]').forEach((el) => el.onclick = () =>
    openCashReportDay(el.dataset.cashReportDay));
  $app.querySelectorAll('[data-cash-day-retry]').forEach((el) => el.onclick = () => {
    state.cashReportDayEntries = null; state.cashReportDayDetail = null;
    loadCashReportDayEntries(el.dataset.cashDayRetry).catch(() => {});
    loadCashReportDayDetail(el.dataset.cashDayRetry).catch(() => {});
  });
  $app.querySelectorAll('[data-cash-day-more]').forEach((el) => el.onclick = () =>
    loadCashReportDayEntries(el.dataset.cashDayMore, { append: true }).catch(() => {}));
  on('cash-day-back', () => {
    if (history.state?.cashDay === state.cashReportDay) history.back();
    else closeCashReportDay();
  });
  on('cash-day-summary-toggle', () => openCashDaySheet(state.cashReportDay));
  on('cash-day-add', () => openCashEntrySheet('in', null, state.cashReportDay));
  ensureCashReportLoaded();
  ensureCashReportDayEntries();
  ensureCashReportDayDetail();
  on('cash-open-reports', () => { state.cashbookView = 'reports'; render(); });
  on('cash-open-entries', async () => {
    const hadFilter = !!state.cashDateFilter;
    state.cashbookView = 'home'; state.cashDateFilter = ''; render();
    if (hadFilter) { try { await reloadCashEntries(); } catch (e) { toast(e.message); } }
  });
  on('cash-add-in', () => openCashEntrySheet('in'));
  on('cash-add-out', () => openCashEntrySheet('out'));
  const search = document.getElementById('cash-search');
  if (search) search.oninput = () => {
    state.cashSearch = search.value;
    clearTimeout(cashSearchTimer);
    cashSearchTimer = setTimeout(async () => {
      const pos = document.getElementById('cash-search')?.selectionStart;
      try { await reloadCashEntries(); } catch (e) { toast(e.message); }
      const again = document.getElementById('cash-search');
      if (again && state.cashSearch) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
    }, 300);
  };
  on('cash-search-clear', async () => {
    state.cashSearch = ''; render();
    try { await reloadCashEntries(); } catch (e) { toast(e.message); }
    document.getElementById('cash-search')?.focus();
  });
  on('cash-date-filter-clear', async () => {
    state.cashDateFilter = ''; render();
    try { await reloadCashEntries(); } catch (e) { toast(e.message); }
  });
  on('cash-load-more', async () => {
    if (cashLoadingMore || !state.cashbook?.has_more) return;
    cashLoadingMore = true; render();
    try { await openCashbook(state.cashbook.cashbook.id, { append: true }); }
    catch (e) { toast(e.message); }
    cashLoadingMore = false; render();
  });
  $app.querySelectorAll('[data-cash-entry]').forEach((el) => el.onclick = () => {
    const id = el.dataset.cashEntry;
    const entry = mergeCashPending(state.cashbook).entries.find((x) => x.id === id)
      || cashDayPageEntries(state.cashReportDay).find((x) => x.id === id);
    if (entry) openCashEntrySheet(entry.type, entry);
  });
}

