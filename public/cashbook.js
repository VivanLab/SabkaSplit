// ---------- Cashbook ----------
// Books list -> book home (cash in hand/today/entries) -> OUT/IN entry
// calculator ke saath -> reports/PDF. Members/invite/chat split list wala
// hi system hai (book ek list kind hai), split balances me book nahi aata.
const cashToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cashbookUnread = () => (state.cashbooks || []).reduce((a, b) => a + (b.chat_unread_count || 0), 0);
// Last opened book per account on this device: Cashbook tab seedha wahi
// book kholta hai, list page nahi. Book delete/access gaya to pehli book.
const lastCashbookKey = () => 'tk-last-cashbook:' + (state.me?.id || 'guest');
const lastCashbookId = () => { try { return localStorage.getItem(lastCashbookKey()); } catch { return null; } };
const rememberCashbook = (id) => { try { id ? localStorage.setItem(lastCashbookKey(), id) : localStorage.removeItem(lastCashbookKey()); } catch {} };
const defaultCashbook = (books) => books.find((b) => b.id === lastCashbookId()) || books[0] || null;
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
  state.cashbooks = cashbooks;
  if (!cashbooks.length) { state.cashbook = null; rememberCashbook(null); }
  else if (state.cashbook && !cashbooks.some((b) => b.id === state.cashbook.cashbook.id)) {
    state.cashbook = null; state.cashReport = null;
  }
  saveSnapshot();
  if (state.openCashbookId) {
    const id = state.openCashbookId; state.openCashbookId = null;
    await openCashbook(cashbooks.some((b) => b.id === id) ? id : defaultCashbook(cashbooks).id);
  } else if (state.tab === 'cashbook' && !state.cashbook && cashbooks.length) {
    await openCashbook(defaultCashbook(cashbooks).id);
  }
  return cashbooks;
}
async function openCashbook(id, { fresh = false } = {}) {
  const detail = await api(`/api/cashbooks/${id}?today=${cashToday()}`, { fresh });
  state.cashbook = detail; rememberCashbook(detail.cashbook.id); saveSnapshot();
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
    if (books && !books.length) return `<div class="stickyhead"><div class="topline">
        <span class="hello grow">📒 Cashbook</span>${refreshButtonHtml()}</div>
        <p class="muted cash-sub">Daily cash in and out — with members, chat and reports.</p></div>
        <div class="empty"><div class="empty-ic">📒</div><b>No cash book yet</b>
        <p>Make one for your shop, hospital counter or home cash.</p>
        <button class="btn" id="cash-new-book">New cash book</button></div>`;
    return '<p class="boot">Loading cash book…</p>';
  }
  const d = mergeCashPending(state.cashbook);
  const b = d.cashbook, s = d.summary;
  const searchOpen = state.cashSearchOpen || !!state.cashSearch;
  const head = `<div class="stickyhead cash-sticky">
    <div class="topline cash-topline">
      <button type="button" class="cash-book-switch grow" id="cash-book-switch"
        aria-label="Switch cash book, current ${esc(b.name)}" aria-haspopup="dialog">
        <span class="listbadge" aria-hidden="true">📒</span>
        <span class="hello cash-title">${esc(b.name)}</span>
        <span class="cash-switch-chev" aria-hidden="true">▾</span></button>
      <button type="button" class="iconcircle cash-search-toggle ${searchOpen ? 'on' : ''}" id="cash-search-toggle" aria-label="Search entries" aria-expanded="${searchOpen}">⌕</button>
      <button type="button" class="iconcircle" id="cash-menu-btn" aria-label="Cash book options" aria-haspopup="menu">⋯</button></div>
    ${searchOpen && state.cashbookView !== 'reports' ? `<div class="cash-search"><span aria-hidden="true">⌕</span>
      <input id="cash-search" type="search" placeholder="Search note, amount or member" value="${esc(state.cashSearch)}" aria-label="Search cash entries">
      ${state.cashSearch ? '<button type="button" id="cash-search-clear" aria-label="Clear search">✕</button>' : ''}</div>` : ''}
  </div>`;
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
    <div class="cash-hero cash-hero-clean">
      <small>Cash in hand</small><b>${rsSigned(s.cash_in_hand_paise)}</b>
      <span>Net balance ${rsSigned(s.net_balance_paise)} · Online ${rsSigned(s.online_balance_paise)}</span>
      <div class="cash-hero-stats">
        <span><small>Today's balance</small><b>${rsSigned(s.today_balance_paise)}</b></span>
        <span><small>Today IN</small><b class="cash-in-text">${rs(s.today_in_paise)}</b></span>
        <span><small>Today OUT</small><b class="cash-out-text">${rs(s.today_out_paise)}</b></span>
      </div>
    </div>
    ${entries.length ? dayHtml : `<div class="empty"><div class="empty-ic">📒</div>
      <b>${q ? 'No entries match' : 'No entries yet'}</b>
      <p>${q ? 'Try a different note or amount.' : 'Tap Cash IN or Cash OUT below to add the first entry.'}</p></div>`}
    <div class="cash-inout-spacer" aria-hidden="true"></div>
    <div class="cash-inout-bar">
      <button type="button" class="cash-out-btn" id="cash-add-out">↑ Cash OUT</button>
      <button type="button" class="cash-in-btn" id="cash-add-in">↓ Cash IN</button>
    </div>`;
}
function openCashbookSwitcher() {
  const currentId = state.cashbook?.cashbook?.id;
  const draw = () => {
    const books = state.cashbooks || [];
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Cash books</div><span></span></div>
      <div class="cash-switch-list" role="listbox" aria-label="Cash books">
      ${books.map((b) => `<button type="button" class="cash-switch-row ${b.id === currentId ? 'on' : ''}"
          data-switch-cashbook="${esc(b.id)}" role="option" aria-selected="${b.id === currentId}">
          <span class="listbadge" aria-hidden="true">📒</span>
          <span class="cash-switch-main"><b>${esc(b.name)}</b>
          <small>${b.member_count} ${b.member_count === 1 ? 'member' : 'members'} · ${b.entry_count} entries${b.chat_unread_count ? ` · 💬 ${b.chat_unread_count} new` : ''}</small></span>
          <span class="cash-switch-bal"><small>Cash in hand</small><b class="${balClass(b.cash_in_hand_paise)}">${rsSigned(b.cash_in_hand_paise)}</b></span>
          <span class="cash-switch-check" aria-hidden="true">${b.id === currentId ? '✓' : ''}</span>
        </button>`).join('') || '<p class="muted">No cash book yet.</p>'}
      </div>
      <button type="button" class="btn cash-switch-create" id="cash-switch-new">+ Create New Cashbook</button>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    document.getElementById('cash-switch-new').onclick = () => { closeSheet(); openNewCashbookSheet(); };
    document.querySelectorAll('[data-switch-cashbook]').forEach((el) => el.onclick = async () => {
      if (el.dataset.switchCashbook === currentId) { closeSheet(); return; }
      const restore = setButtonBusy(el, 'Opening…');
      if (!restore) return;
      try {
        state.cashbookView = 'home'; state.cashSearch = ''; state.cashSearchOpen = false; state.cashReport = null;
        await openCashbook(el.dataset.switchCashbook);
        closeSheet(); render();
      } catch (e) { restore(); toast(e.message); }
    });
  };
  draw();
  if (!state.cashbooks) loadCashbooks(true).then(draw).catch((e) => toast(e.message));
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
    <input id="cb-opening" inputmode="none" readonly placeholder="0">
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
      <input id="cash-amount" class="cash-amount-input ${isIn ? 'in' : 'out'}" inputmode="none" readonly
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
      amountEl.value = v; draft.amount = v;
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
    <div class="cash-menu-list">
      <button type="button" class="account-row" id="cash-members"><span class="account-row-icon" aria-hidden="true">👥</span><span class="account-row-main"><b>Members</b><small>${d.members.length} ${d.members.length === 1 ? 'person' : 'people'} in this book</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-invite"><span class="account-row-icon" aria-hidden="true">🔗</span><span class="account-row-main"><b>Invite</b><small>Link, QR and WhatsApp</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-chat"><span class="account-row-icon" aria-hidden="true">💬</span><span class="account-row-main"><b>Chat</b><small>${d.chat?.unread_count ? `${d.chat.unread_count} new message${d.chat.unread_count === 1 ? '' : 's'}` : 'Talk with book members'}</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-reports"><span class="account-row-icon" aria-hidden="true">📊</span><span class="account-row-main"><b>${state.cashbookView === 'reports' ? 'Entries' : 'Reports'}</b><small>${state.cashbookView === 'reports' ? 'Back to cash entries' : 'Date-wise totals and PDF'}</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
      <button type="button" class="account-row" id="cash-refresh"><span class="account-row-icon" aria-hidden="true">↻</span><span class="account-row-main"><b>Refresh app</b><small>Load the latest version</small></span><span class="account-chevron" aria-hidden="true">›</span></button>
    </div>
    ${isOwner ? `<label>Cash book name</label><input id="cb-edit-name" value="${esc(b.name)}" maxlength="80">
    <label>Opening balance (₹)</label><input id="cb-edit-opening" inputmode="none" readonly value="${b.opening_balance_paise / 100}">
    <div style="height:12px"></div><button class="btn" id="cb-save-settings" style="width:100%">Save settings</button>
    <div style="height:18px"></div>
    <button class="btn danger" id="cb-delete-book" style="width:100%">Delete cash book</button>
    <p class="muted">Deleting removes all entries, bill photos and chat in this book for every member.</p>`
    : '<p class="muted">Only the cash book creator can change book settings or delete the book.</p>'}`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('cash-members').onclick = () => { closeSheet(); loadFriends().catch(() => {}).finally(openCashMembersSheet); };
  document.getElementById('cash-invite').onclick = () => { closeSheet(); openCashInviteSheet(); };
  document.getElementById('cash-chat').onclick = async () => {
    closeSheet();
    const book = state.cashbook.cashbook;
    state.list = { list: { ...book }, members: state.cashbook.members, entries: [], settlements: [],
      balances: [], payments: [], summary: {}, chat: state.cashbook.chat };
    state.listCache[book.id] = state.list;
    try { await openChat(book.id); } catch (e) { toast(e.message); }
  };
  document.getElementById('cash-refresh').onclick = () => { closeSheet(); fullAppRefresh(); };
  document.getElementById('cash-reports').onclick = () => {
    closeSheet();
    state.cashbookView = state.cashbookView === 'reports' ? 'home' : 'reports';
    render();
  };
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
      closeSheet(); state.cashbook = null; state.cashReport = null; if (lastCashbookId() === b.id) rememberCashbook(null);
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
  on('cash-book-switch', openCashbookSwitcher);
  on('cash-menu-btn', openCashBookMenu);
  on('cash-search-toggle', () => {
    state.cashSearchOpen = !(state.cashSearchOpen || state.cashSearch);
    if (!state.cashSearchOpen) state.cashSearch = '';
    render();
    if (state.cashSearchOpen) document.getElementById('cash-search')?.focus();
  });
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
  on('cash-search-clear', () => { state.cashSearch = ''; state.cashSearchOpen = true; render(); document.getElementById('cash-search')?.focus(); });
  $app.querySelectorAll('[data-cash-entry]').forEach((el) => el.onclick = () => {
    const entry = mergeCashPending(state.cashbook).entries.find((x) => x.id === el.dataset.cashEntry);
    if (entry) openCashEntrySheet(entry.type, entry);
  });
}

