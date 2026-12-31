// Cashbook home/entry/reports.
const cashToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cashMonthStart = () => cashToday().slice(0, 8) + '01';
const cashReportRange = () => {
  if (!state.cashFrom || !state.cashTo) { state.cashFrom = cashMonthStart(); state.cashTo = cashToday(); }
  return { from: state.cashFrom, to: state.cashTo };
};
const cashReportKeyFor = (bookId, from, to) => `${bookId}|${from}|${to}`;
const invalidateCashReport = () => { state.cashReport = null; state.cashReportKey = ''; state.cashReportError = ''; };
const cashDateLabel = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN',
  { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit' });
const cashDayLabel = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN',
  { day: 'numeric', month: 'short' });
const cashReportDayLabel=(d,r)=>r&&r.from.slice(0,4)!==r.to.slice(0,4)
  ?new Date(d+'T00:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'2-digit'}):cashDayLabel(d);
// UTC arithmetic: local calendar dates, no timezone/leap-boundary shift.
function cashReportPresets(today){
  const[y,m,d]=today.split('-').map(Number);
  const iso=(a,b,c)=>new Date(Date.UTC(a,b-1,c)).toISOString().slice(0,10);
  const add=n=>new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10);
  const p=(label,from,to)=>({label,from,to});
  return[p('Today',today,today),p('Last 7 days',add(-6),today),
    p('This month',iso(y,m,1),today),p('Last month',iso(y,m-1,1),iso(y,m,0)),
    p('This year till today',iso(y,1,1),today),p('Last year',iso(y-1,1,1),iso(y-1,12,31)),
    p('Last 2 years',iso(y-2,1,1),iso(y-1,12,31))];
}
function cashReportDayRows(report) {
  const byDate = new Map((report.days || []).map((d) => [d.date, d]));
  const start = new Date(report.from + 'T00:00:00');
  const end = new Date(report.to + 'T00:00:00');
  const span = Math.round((end - start) / 86400000) + 1;
  // Har date ki row; lambi range par sirf entry wale din.
  if (!Number.isFinite(span) || span < 1 || span > 366) return report.days || [];
  const rows = [];
  for (let d = new Date(end); d >= start; d.setDate(d.getDate() - 1)) {
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    rows.push(byDate.get(date) || { date, total_in_paise: 0, total_out_paise: 0, balance_paise: 0, entry_count: 0 });
  }
  return rows;
}
// Last book per account/device.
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
  const allPending = state.pending.filter((x) => x.kind === 'cashbook'
    && x.list_id === detail.cashbook.id && !serverUuids.has(x.client_uuid));
  if (!allPending.length) return detail;
  const q = state.cashSearch.trim().toLowerCase();
  const visible = allPending.filter((x) => (!state.cashDateFilter || x.entry.entry_date === state.cashDateFilter)
    && (!q || (x.entry.note || '').toLowerCase().includes(q)
      || String(x.entry.amount_paise / 100).includes(q)
      || (x.entry.creator_name || '').toLowerCase().includes(q)));
  const entries = [...visible.map((x) => ({ ...x.entry, pending: true })), ...detail.entries]
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at || 0) - (a.created_at || 0));
  const summary = { ...detail.summary };
  const t = cashToday();
  for (const x of allPending) {
    const e = x.entry, amt = Number(e.amount_paise || 0), sign = e.type === 'in' ? amt : -amt;
    if (e.type === 'in') summary.total_in_paise += amt; else summary.total_out_paise += amt;
    summary.net_balance_paise += sign;
    if (e.mode === 'online') summary.online_balance_paise += sign; else summary.cash_in_hand_paise += sign;
    if (e.entry_date === t) {
      if (e.type === 'in') summary.today_in_paise += amt; else summary.today_out_paise += amt;
      const modeKey = `today_${e.mode === 'online' ? 'online' : 'cash'}_${e.type}_paise`;
      summary[modeKey] = Number(summary[modeKey] || 0) + amt;
      summary.today_balance_paise += sign;
      summary.today_entry_count = Number(summary.today_entry_count || 0) + 1;
    }
    summary.entry_count += 1;
  }
  summary.running_balance_paise = summary.cash_in_hand_paise + summary.online_balance_paise;
  return { ...detail, entries, summary };
}
let cashSearchTimer = null;
let cashLoadingMore = false;
const cashDetailPath = (id, { cursor = '' } = {}) => {
  const params = new URLSearchParams({ today: cashToday(), limit: '60' });
  if (state.cashSearch.trim()) params.set('q', state.cashSearch.trim());
  if (state.cashDateFilter) params.set('date', state.cashDateFilter);
  if (cursor) params.set('cursor', cursor);
  return `/api/cashbooks/${id}?${params}`;
};
async function loadCashbooks(fresh = false) {
  const knownId = state.openCashbookId || state.cashbook?.cashbook?.id || lastCashbookId();
  const detailPromise = knownId && state.tab === 'cashbook'
    ? openCashbook(knownId, { fresh }).catch(() => null) : Promise.resolve(null);
  const { cashbooks } = await api(`/api/cashbooks?today=${cashToday()}`, { fresh });
  state.cashbooks = cashbooks;
  if (!cashbooks.length) { state.cashbook = null; rememberCashbook(null); }
  else if (state.cashbook && !cashbooks.some((b) => b.id === state.cashbook.cashbook.id)) {
    state.cashbook = null; state.cashReport = null;
  }
  saveSnapshot();
  const wantedId = state.openCashbookId
    || (state.tab === 'cashbook' && cashbooks.length ? defaultCashbook(cashbooks).id : null);
  state.openCashbookId = null;
  if (wantedId && cashbooks.some((b) => b.id === wantedId)) {
    if (knownId === wantedId) await detailPromise;
    if (state.cashbook?.cashbook?.id !== wantedId) await openCashbook(wantedId, { fresh });
  } else if (wantedId && cashbooks.length) {
    await openCashbook(defaultCashbook(cashbooks).id, { fresh });
  }
  return cashbooks;
}
async function openCashbook(id, { fresh = false, append = false } = {}) {
  const cursor = append ? (state.cashbook?.next_cursor || '') : '';
  const detail = await api(cashDetailPath(id, { cursor }), { fresh });
  if (append && state.cashbook?.cashbook?.id === id) {
    const seen = new Set(state.cashbook.entries.map((e) => e.id));
    detail.entries = [...state.cashbook.entries, ...detail.entries.filter((e) => !seen.has(e.id))];
    detail.day_totals = { ...(state.cashbook.day_totals || {}), ...(detail.day_totals || {}) };
  }
  state.cashbook = detail; rememberCashbook(detail.cashbook.id); saveSnapshot();
  return detail;
}
async function reloadCashEntries() {
  if (!state.cashbook) return;
  await openCashbook(state.cashbook.cashbook.id, { fresh: true });
  if (state.tab === 'cashbook') render();
}
const cashModeLabel = (m) => m === 'online' ? 'Online' : 'Cash';
const cashEntryTime = (e) => e.created_at
  ? new Date(Number(e.created_at)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
function cashEntryRow(e) {
  const isIn = e.type === 'in';
  const note = e.note || (isIn ? 'Cash in' : 'Cash out');
  return `<button type="button" class="cash-entry" data-cash-entry="${esc(e.id)}"
      aria-label="${isIn ? 'Cash IN' : 'Cash OUT'} ${rs(e.amount_paise)} ${esc(note)}">
    <span class="cash-entry-main"><small class="cash-entry-time">${cashEntryTime(e)}</small>
      <span class="cash-entry-note">${esc(note)}${e.has_photo || e.photo_data_url ? ' <span class="cash-photo-ic" aria-label="Bill photo attached">🖼</span>' : ''}</span>
      <small class="cash-entry-meta">${cashModeLabel(e.mode)} · ${esc(e.creator_name || '')}${e.pending ? ' · ⏳ Waiting to sync' : ''}</small></span>
    <span class="cash-entry-out">${isIn ? '' : rs(e.amount_paise)}</span>
    <span class="cash-entry-in">${isIn ? rs(e.amount_paise) : ''}</span>
  </button>`;
}
function viewCashbook() {
  if (!state.cashbook) {
    const books = state.cashbooks;
    if (books && !books.length) return `<div class="stickyhead cash-sticky"><div class="cash-blue-head"><div class="topline cash-topline">
        <span class="cash-head-book"><span class="cash-head-ic" aria-hidden="true">📒</span><span class="hello cash-title">Cashbook</span></span>
        ${refreshButtonHtml()}</div></div></div>
        <div class="cash-empty"><div class="cash-empty-art" aria-hidden="true"><span>📒</span><i>₹</i></div>
        <b>No cash book yet</b><p>Make one for your shop, hospital counter or home cash.</p>
        <button class="btn" id="cash-new-book">New cash book</button></div>`;
    return '<p class="boot">Loading cash book…</p>';
  }
  const d = mergeCashPending(state.cashbook);
  const b = d.cashbook, s = d.summary;
  const entryCount = Number(s.entry_count ?? d.entries.length);
  const head = `<div class="stickyhead cash-sticky">
    <div class="cash-blue-head"><div class="topline cash-topline">
      <button type="button" class="cash-book-switch grow" id="cash-book-switch"
        aria-label="Switch cash book, current ${esc(b.name)}" aria-haspopup="dialog">
        <span class="cash-head-ic" aria-hidden="true">📒</span>
        <span class="hello cash-title">${esc(b.name)}</span>
        <span class="cash-switch-chev" aria-hidden="true">⌄</span></button>
      <button type="button" class="iconcircle cash-menu-btn" id="cash-menu-btn" aria-label="Cash book options" aria-haspopup="menu">⋯</button></div></div>
    ${state.cashbookView !== 'reports' ? `<div class="cash-search cash-search-main"><span aria-hidden="true">⌕</span>
      <input id="cash-search" type="search" placeholder="Search ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'} by details or amount" value="${esc(state.cashSearch)}" aria-label="Search cash entries">
      ${state.cashSearch ? '<button type="button" id="cash-search-clear" aria-label="Clear search">✕</button>' : ''}</div>`
      : (() => { const { from, to } = cashReportRange(); return `<div class="cash-report-range">
        <div class="cash-report-dates-bar" role="group" aria-label="Report date range">
          <label class="cash-report-date"><span aria-hidden="true">▦</span><b>${cashDateLabel(from)}</b>
            <input type="date" id="cash-from" value="${from}" aria-label="Report from date"></label>
          <span class="cash-report-date-sep" aria-hidden="true"></span>
          <label class="cash-report-date"><span aria-hidden="true">▦</span><b>${cashDateLabel(to)}</b>
            <input type="date" id="cash-to" value="${to}" aria-label="Report to date"></label>
        </div>
        <button type="button" class="cash-report-filter" id="cash-report-filter"
          aria-label="Report date filters" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg></button>
      </div>`; })()}
  </div>`;
  if (state.cashbookView === 'reports') return head + viewCashReports(d);
  const q = state.cashSearch.trim().toLowerCase();
  const entries = d.entries;
  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.entry_date)) groups.set(e.entry_date, []);
    groups.get(e.entry_date).push(e);
  }
  const dayHtml = [...groups.entries()].map(([date, rows]) => {
    const serverDay = d.day_totals?.[date];
    const pendingRows = rows.filter((e) => e.pending);
    const totalOut = (serverDay ? serverDay.total_out_paise
      : rows.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount_paise, 0))
      + pendingRows.filter((e) => e.type === 'out').reduce((a, e) => a + e.amount_paise, 0);
    const totalIn = (serverDay ? serverDay.total_in_paise
      : rows.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount_paise, 0))
      + pendingRows.filter((e) => e.type === 'in').reduce((a, e) => a + e.amount_paise, 0);
    const isToday = date === cashToday();
    return `<div class="cash-dayhead">
        <span class="cash-day-label"><small>${isToday ? "Today's Entries" : 'Entries'}</small><b>${fmtDate(date)}</b></span>
        <span class="cash-day-total out"><small>Total OUT</small><b>${rs(totalOut)}</b></span>
        <span class="cash-day-total in"><small>Total IN</small><b>${rs(totalIn)}</b></span></div>
      <div class="cash-entries">${rows.map(cashEntryRow).join('')}</div>`;
  }).join('');
  return `${head}
    ${state.cashDateFilter ? `<div class="cash-date-filter" role="status">
      <span>Entries · <b>${fmtDate(state.cashDateFilter)}</b></span>
      <button type="button" id="cash-date-filter-clear">Show all ✕</button></div>` : ''}
    <section class="cash-summary-strip" aria-label="Cash book summary">
      <div class="cash-summary-main">
        <div class="cash-summary-item"><span class="cash-summary-ic hand" aria-hidden="true">₹</span>
          <span><b class="${s.cash_in_hand_paise < 0 ? 'neg' : 'pos'}">${s.cash_in_hand_paise > 0 ? '+' : ''}${rsSigned(s.cash_in_hand_paise)}</b><small>Cash in hand</small></span></div>
        <div class="cash-summary-item"><span class="cash-summary-ic coins" aria-hidden="true">◉</span>
          <span><b class="cash-today-bal">${rsSigned(s.today_balance_paise)}</b><small>Today's Balance</small></span></div>
        <button type="button" class="cash-summary-toggle" id="cash-summary-toggle"
          aria-label="Show today's balance details" aria-haspopup="dialog">⌄</button>
      </div>
    </section>
    ${entries.length ? dayHtml : q ? `<div class="cash-empty cash-empty-search"><div class="cash-empty-art" aria-hidden="true"><span>⌕</span></div>
      <b>No entries match</b><p>Try a different note or amount.</p></div>`
      : state.cashDateFilter ? `<div class="cash-empty cash-empty-search"><div class="cash-empty-art" aria-hidden="true"><span>📋</span></div>
      <b>No entries on this date</b><p>Tap Show all to see every entry.</p></div>`
      : `<div class="cash-empty"><div class="cash-empty-art" aria-hidden="true"><span>📋</span><i>₹</i></div>
      <b>Hello! Let's make today's entries</b><p>Add your first entry below.</p></div>`}
    ${d.has_more ? `<button type="button" class="btn secondary cash-load-more" id="cash-load-more"
      ${cashLoadingMore ? 'disabled aria-busy="true"' : ''}>${cashLoadingMore ? 'Loading…' : 'Load more entries'}</button>` : ''}
    <div class="cash-inout-spacer" aria-hidden="true"></div>
    <div class="cash-inout-bar">
      <button type="button" class="cash-reports-btn" id="cash-open-reports" aria-label="Open reports">📊&nbsp; Reports</button>
      <button type="button" class="cash-out-btn" id="cash-add-out" aria-label="Cash OUT">⊖&nbsp; OUT</button>
      <button type="button" class="cash-in-btn" id="cash-add-in" aria-label="Cash IN">⊕&nbsp; IN</button>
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
          <small>${b.member_count} ${b.member_count === 1 ? 'member' : 'members'} · ${b.entry_count} entries</small></span>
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
        state.cashbookView = 'home'; state.cashSearch = ''; state.cashReport = null; state.cashReportKey = ''; state.cashReportError = ''; state.cashDateFilter = '';
        await openCashbook(el.dataset.switchCashbook);
        closeSheet(); render();
      } catch (e) { restore(); toast(e.message); }
    });
  };
  draw();
  if (!state.cashbooks) loadCashbooks(true).then(draw).catch((e) => toast(e.message));
}
const cashSheetDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN',
  { day: 'numeric', month: 'long', year: 'numeric' });
const cashSignedPlus=(v)=>(v>0?'+ ':'')+rsSigned(v);
// Pending entries sheet me reconcile.
function cashDayWithPending(day, bookId) {
  const out = { ...day };
  const serverUuids = new Set((state.cashbook?.entries || []).map((e) => e.client_uuid).filter(Boolean));
  for (const x of state.pending.filter((y) => y.kind === 'cashbook' && y.list_id === bookId
    && !serverUuids.has(y.client_uuid))) {
    const e = x.entry, amt = Number(e.amount_paise || 0), sign = e.type === 'in' ? amt : -amt;
    if (e.entry_date === out.date) {
      out[`${e.type === 'in' ? 'total_in' : 'total_out'}_paise`] += amt;
      out[`${e.mode === 'online' ? 'online' : 'cash'}_${e.type}_paise`] += amt;
      out.entry_count += 1;
    }
    if (e.entry_date <= out.date) {
      if (e.mode === 'online') out.online_balance_paise += sign; else out.cash_in_hand_paise += sign;
    }
  }
  out.net_balance_paise = out.total_in_paise - out.total_out_paise;
  out.running_balance_paise = out.cash_in_hand_paise + out.online_balance_paise;
  return out;
}
function cashDayFromSummary() {
  const s = mergeCashPending(state.cashbook).summary, n = (k) => Number(s[k] || 0);
  return { date: cashToday(), total_in_paise: s.today_in_paise, total_out_paise: s.today_out_paise,
    cash_in_paise: n('today_cash_in_paise'), cash_out_paise: n('today_cash_out_paise'),
    online_in_paise: n('today_online_in_paise'), online_out_paise: n('today_online_out_paise'),
    net_balance_paise: s.today_balance_paise, cash_in_hand_paise: s.cash_in_hand_paise,
    online_balance_paise: s.online_balance_paise, entry_count: n('today_entry_count'), current: true,
    running_balance_paise: s.running_balance_paise ?? s.cash_in_hand_paise + s.online_balance_paise };
}
let cashDaySheetToken = 0;
function drawCashDaySheet(day, { loading = false, error = '' } = {}) {
  const date = day?.date || cashToday();
  const modeRow = (kind, label, amount) => `<div class="cash-day-mode ${kind}">
      <span class="cash-day-mode-ic" aria-hidden="true">${label === 'Cash' ? '₹' : '▭'}</span>
      <span>${label}</span><b>${rs(amount)}</b></div>`;
  const body = loading ? `<div class="cash-day-loading" role="status"><span class="spinner"></span><b>Loading details…</b></div>`
    : error ? `<div class="cash-day-loading"><b>Details could not load</b><p>${esc(error)}</p>
        <button type="button" class="btn secondary" id="cash-day-retry">Try again</button></div>`
    : `<div class="cash-day-equation" aria-label="IN minus OUT equals NET">
        <div class="cash-day-eq in"><span><i aria-hidden="true">+</i> IN</span><b>${rs(day.total_in_paise)}</b></div>
        <span class="cash-day-op" aria-hidden="true">−</span>
        <div class="cash-day-eq out"><span><i aria-hidden="true">−</i> OUT</span><b>${rs(day.total_out_paise)}</b></div>
        <span class="cash-day-op" aria-hidden="true">=</span>
        <div class="cash-day-eq net"><span><i aria-hidden="true">⇅</i> NET</span>
          <b class="${balClass(day.net_balance_paise)}">${cashSignedPlus(day.net_balance_paise)}</b></div>
      </div>
      <div class="cash-day-details">
        <section class="cash-day-detail in" aria-label="IN details"><h3>IN Details</h3>
          ${modeRow('in', 'Cash', day.cash_in_paise)}${modeRow('in', 'Online', day.online_in_paise)}</section>
        <section class="cash-day-detail out" aria-label="OUT details"><h3>OUT Details</h3>
          ${modeRow('out', 'Cash', day.cash_out_paise)}${modeRow('out', 'Online', day.online_out_paise)}</section>
      </div>
      <div class="cash-day-running-head"><span aria-hidden="true">⇅</span>
        <span><b>Running Balance</b><small>${day.current ? 'Current total' : 'As of ' + cashDayLabel(date)}</small></span></div>
      <section class="cash-day-running" aria-label="Running balance">
        <div><span>Cash in hand</span><b class="${balClass(day.cash_in_hand_paise)}">${cashSignedPlus(day.cash_in_hand_paise)}</b></div>
        <div><span>Online Balance</span><b class="${balClass(day.online_balance_paise)}">${cashSignedPlus(day.online_balance_paise)}</b></div>
        <div class="total"><span>Total Running Balance</span>
          <b class="${balClass(day.running_balance_paise)}">${cashSignedPlus(day.running_balance_paise)}</b></div>
      </section>
      <button type="button" class="btn secondary cash-day-entries" id="cash-day-entries"
        ${day.entry_count === 0 ? 'disabled' : ''}>${day.entry_count === 0 ? 'No entries on this date' : 'View entries'}</button>`;
  sheet(`<div class="cash-day-sheet" role="dialog" aria-modal="true" aria-label="Cash book details for ${cashSheetDate(date)}">
    <div class="cash-day-sheet-head"><span class="cash-day-sheet-ic" aria-hidden="true">▥</span>
      <h2>${cashSheetDate(date)}</h2>
      <button type="button" class="round" id="sheet-x" aria-label="Close">✕</button></div>
    ${body}</div>`);
  document.getElementById('sheet-x').onclick = () => { cashDaySheetToken++; closeSheet(); };
  const retry = document.getElementById('cash-day-retry');
  if (retry) retry.onclick = () => openCashDaySheet(date);
  const view = document.getElementById('cash-day-entries');
  if (view) view.onclick = async () => {
    closeSheet();
    state.cashDateFilter = date; state.cashSearch = ''; state.cashbookView = 'home';
    render();
    try { await reloadCashEntries(); } catch (e) { toast(e.message); }
  };
}
async function openCashDaySheet(date) {
  const bookId = state.cashbook.cashbook.id;
  const token = ++cashDaySheetToken;
  if (date === cashToday() && state.cashbookView !== 'reports') {
    drawCashDaySheet(cashDayFromSummary());
    return;
  }
  drawCashDaySheet({ date }, { loading: true });
  try {
    const { day } = await api(`/api/cashbooks/${bookId}/day?date=${date}`, { fresh: true });
    if (token !== cashDaySheetToken || !document.getElementById('sheet')) return;
    drawCashDaySheet(cashDayWithPending(day, bookId));
  } catch (e) {
    if (token !== cashDaySheetToken || !document.getElementById('sheet')) return;
    drawCashDaySheet({ date }, { error: e.message || 'Please try again.' });
  }
}
function viewCashReports(d) {
  const { from, to } = cashReportRange();
  const key = cashReportKeyFor(d.cashbook.id, from, to);
  const r = state.cashReportKey === key ? state.cashReport : null;
  const loading = state.cashReportLoading && state.cashReportKey === key;
  const error = state.cashReportKey === key ? state.cashReportError : '';
  const detailsOpen = !!state.cashReportDetailsOpen;
  const totals = r ? `<section class="cash-report-totals" aria-label="Report totals">
      <div class="cash-report-total"><small>Total In</small><b class="pos">${rs(r.total_in_paise)}</b></div>
      <span class="cash-report-op" aria-hidden="true">−</span>
      <div class="cash-report-total"><small>Total Out</small><b class="neg">${rs(r.total_out_paise)}</b></div>
      <span class="cash-report-op" aria-hidden="true">=</span>
      <div class="cash-report-total net"><small>Net Balance</small>
        <b class="${balClass(r.net_balance_paise)}">${r.net_balance_paise > 0 ? '+ ' : ''}${rsSigned(r.net_balance_paise)}</b></div>
      <button type="button" class="cash-report-details-toggle ${detailsOpen ? 'open' : ''}" id="cash-report-details-toggle"
        aria-label="${detailsOpen ? 'Hide' : 'Show'} report balance details" aria-expanded="${detailsOpen}">⌄</button>
    </section>
    ${detailsOpen ? `<div class="cash-report-details">
      <span><small>Opening</small><b>${rsSigned(r.opening_balance_paise)}</b></span>
      <span><small>Closing</small><b>${rsSigned(r.closing_balance_paise)}</b></span>
      <span><small>Entries</small><b>${r.entry_count}</b></span>
    </div>` : ''}` : '';
  const rows = r ? cashReportDayRows(r) : [];
  const body = loading && !r ? `<div class="cash-report-loading" role="status">
      <span class="spinner" aria-hidden="true"></span><b>Loading report…</b>
      <small>${cashDateLabel(from)} – ${cashDateLabel(to)}</small></div>`
    : error && !r ? `<div class="cash-empty cash-empty-search"><div class="cash-empty-art" aria-hidden="true"><span>📊</span></div>
      <b>Report could not load</b><p>${esc(error)}</p>
      <button type="button" class="btn secondary" id="cash-report-retry">Try again</button></div>`
    : r ? `${totals}
      <div class="cash-report-cols" aria-hidden="true"><span>Date</span><span>Total In</span><span>Total Out</span><span>Balance</span><span></span></div>
      <div class="cash-report-days">
      ${rows.map((day) => {
        const balance = Number(day.balance_paise ?? (day.total_in_paise - day.total_out_paise));
        return `<button type="button" class="cash-report-day${day.entry_count ? '' : ' is-empty'}" data-cash-report-day="${day.date}"
          aria-label="${fmtDate(day.date)}, total in ${rs(day.total_in_paise)}, total out ${rs(day.total_out_paise)}, balance ${rsSigned(balance)}. Show details">
          <span class="cash-report-day-date">${cashReportDayLabel(day.date, r)}</span>
          <b class="pos">${rs(day.total_in_paise)}</b>
          <b class="neg">${rs(day.total_out_paise)}</b>
          <b class="${balance === 0 ? 'cash-report-zero' : balClass(balance)}">${rs(balance)}</b>
          <span class="cash-report-chev" aria-hidden="true">›</span>
        </button>`;
      }).join('') || '<div class="cash-empty cash-empty-search"><b>No entries in this range</b></div>'}
      </div>`
    : `<div class="cash-report-loading" role="status"><span class="spinner" aria-hidden="true"></span><b>Loading report…</b></div>`;
  return `${body}
    <div class="cash-report-download-spacer" aria-hidden="true"></div>
    <div class="cash-report-download-bar">
      <button type="button" class="cash-report-entries" id="cash-open-entries">
        <span aria-hidden="true">☰</span> Entries</button>
      <button type="button" class="cash-report-download" id="cash-report-pdf" ${loading ? 'disabled aria-busy="true"' : ''}>
        <span aria-hidden="true">⇩</span> Download report</button>
    </div>`;
}
async function loadCashReport({ renderAfter = false, includeEntries = false } = {}) {
  const { from, to } = cashReportRange();
  if (!from || !to || from > to) { toast('Choose a valid date range'); return null; }
  const bookId = state.cashbook.cashbook.id;
  const key = cashReportKeyFor(bookId, from, to);
  if (state.cashReportLoading && state.cashReportKey === key) return state.cashReport;
  state.cashReportKey = key;
  state.cashReportLoading = true;
  state.cashReportError = '';
  if (renderAfter) render();
  try {
    const { report } = await api(`/api/cashbooks/${bookId}/report?from=${from}&to=${to}${includeEntries ? '&entries=1' : ''}`);
    if (state.cashReportKey !== key || state.cashbook?.cashbook?.id !== bookId) return null;
    state.cashReport = report;
    return report;
  } catch (e) {
    if (state.cashReportKey === key) state.cashReportError = e.message || 'Please try again.';
    throw e;
  } finally {
    if (state.cashReportKey === key) state.cashReportLoading = false;
    if (renderAfter && state.tab === 'cashbook' && state.cashbookView === 'reports') render();
  }
}
function ensureCashReportLoaded() {
  if (state.tab !== 'cashbook' || state.cashbookView !== 'reports' || !state.cashbook) return;
  const { from, to } = cashReportRange();
  const key = cashReportKeyFor(state.cashbook.cashbook.id, from, to);
  if ((state.cashReport && state.cashReportKey === key) || state.cashReportLoading) return;
  if (state.cashReportError && state.cashReportKey === key) return;
  loadCashReport({ renderAfter: true }).catch(() => {});
}
function setCashReportRange(from, to) {
  if (!from || !to || from > to) { toast('Choose a valid date range'); render(); return; }
  state.cashFrom = from; state.cashTo = to;
  state.cashReport = null; state.cashReportError = '';
  state.cashReportKey = cashReportKeyFor(state.cashbook.cashbook.id, from, to);
  loadCashReport({ renderAfter: true }).catch(() => {});
  render();
}
function openCashReportFilters() {
  const presets = cashReportPresets(cashToday());
  const current = cashReportRange();
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Report dates</div><span></span></div>
    <div class="cash-menu-list cash-report-presets">
    ${presets.map(({label,from,to})=>{const on=from===current.from&&to===current.to;
      return `<button type="button" class="account-row cash-report-preset${on?' on':''}" data-cash-report-preset="${from}|${to}"${on?' aria-current="true"':''}>
      <span class="account-row-icon" aria-hidden="true">▦</span><span class="account-row-main"><b>${label}</b><small>${cashDateLabel(from)} – ${cashDateLabel(to)}</small></span>
      <span class="account-chevron" aria-hidden="true">${on?'✓':'›'}</span></button>`;}).join('')}
    </div>
    <p class="muted cash-report-preset-note">Or tap the dates above the report to choose your own range.</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.querySelectorAll('[data-cash-report-preset]').forEach((el) => el.onclick = () => {
    const [from, to] = el.dataset.cashReportPreset.split('|');
    closeSheet(); setCashReportRange(from, to);
  });
}
async function openCashPdf() {
  const win = window.open('', '_blank');
  if (win) { try { win.document.write('<!doctype html><title>SabkaSplit Cashbook PDF</title><p style="font-family:system-ui;padding:24px">Making PDF report…</p>'); win.document.close(); } catch {} }
  try {
    const { from, to } = cashReportRange();
    let report = (state.cashReportKey === cashReportKeyFor(state.cashbook.cashbook.id, from, to) && state.cashReport) || null;
    if (!report || (report.entry_count > 0 && !(report.entries || []).length)) {
      report = await loadCashReport({ includeEntries: true });
    }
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
      state.tab = 'cashbook'; state.cashbookView = 'home'; state.cashReport = null; state.cashReportKey = ''; state.cashDateFilter = '';
      await Promise.all([loadCashbooks(true), openCashbook(cashbook.id, { fresh: true })]); render();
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
  // Calculator sirf Amount par; Note/Date par phone keyboard.
  let calcOpen = true;
  const clientUuid = existing?.client_uuid || newClientUuid();
  const draw = () => {
    const isIn = draft.type === 'in';
    const amountPaise = calcPaise(draft.amount);
    sheet(`<div class="cash-entry-sheet ${isIn ? 'is-in' : 'is-out'}${calcOpen ? '' : ' calc-hidden'}">
      <div class="sheethead cash-entry-head">
        <button class="round cash-entry-back" id="sheet-x" aria-label="Close">‹</button>
        <div class="title cash-entry-title" id="cash-entry-title">${isIn ? 'IN' : 'OUT'} entry of ${rs(amountPaise)}</div>
        <span class="cash-type-mini" role="group" aria-label="Entry type">
          <button type="button" data-cash-type="out" class="${!isIn ? 'on out' : ''}" aria-label="Cash OUT">OUT</button>
          <button type="button" data-cash-type="in" class="${isIn ? 'on in' : ''}" aria-label="Cash IN">IN</button></span></div>
      <div class="cash-entry-fields">
      <div class="cash-amount-row"><span class="cash-amount-symbol" aria-hidden="true">₹</span>
      <input id="cash-amount" class="cash-amount-input ${isIn ? 'in' : 'out'}" inputmode="none" readonly
        placeholder="0" value="${esc(draft.amount)}" aria-label="Amount in rupees"></div>
      <div class="cash-mode-row"><span class="cash-mode-label">Select a payment mode</span>
      <div class="seg cash-mode-seg" role="group" aria-label="Payment mode">
        <button type="button" data-cash-mode="cash" class="${draft.mode === 'cash' ? 'on' : ''}">Cash</button>
        <button type="button" data-cash-mode="online" class="${draft.mode === 'online' ? 'on' : ''}">Online</button>
      </div></div>
      <div class="cash-note-field">
      <input id="cash-note" placeholder="(Item names, Bill no., Quantity, etc...)" maxlength="300" value="${esc(draft.note)}" aria-label="Note"></div>
      <div class="cash-entry-meta"><div class="cash-date-field">
      <span class="cash-date-icon" aria-hidden="true">▦</span>
      <input id="cash-date" type="date" value="${draft.entry_date}" aria-label="Entry date"></div>
      <div class="cash-photo-field">
      <div id="cash-photo-row">${photoBusy ? '<p class="muted">Attaching photo…</p>'
        : photo && photo !== 'removed' ? `<div class="cash-photo-preview">
            ${photo === 'existing' ? `<img src="/api/cashbooks/${book.id}/entries/${existing.id}/photo" alt="Bill photo">`
              : `<img src="${photo.data_url}" alt="Bill photo">`}
            <span><button type="button" class="btn secondary" id="cash-photo-change">Change</button>
            <button type="button" class="btn danger" id="cash-photo-remove">Remove</button></span></div>`
        : '<button type="button" class="cash-photo-add" id="cash-photo-add"><span aria-hidden="true">📷</span> Attach bills</button>'}</div></div></div>
      ${existing && !existing.pending ? `<div class="btnrow cash-entry-actions">
        <button type="button" class="btn danger" id="cash-delete-entry">Delete entry</button></div>` : ''}
      ${existing?.pending ? '<p class="muted cash-pending-note">⏳ Waiting to sync — will save online automatically.</p>' : ''}
      </div>
      <div class="cash-entry-spacer" aria-hidden="true"></div>
      <button class="cash-save-btn ${isIn ? 'in' : 'out'}" id="cash-save" aria-label="Save cash entry">Save</button>
      <div class="cash-calc" aria-label="Calculator" ${calcOpen ? '' : 'hidden'}>
        ${['C','M+','M−','⌫','7','8','9','÷','%','4','5','6','×','1','2','3','−','0','.','=','+']
          .map((k) => `<button type="button" data-cash-key="${k}" class="${'C M+ M− ⌫ ÷ % ×'.split(' ').includes(k) ? 'op' : ''}${k === '−' || k === '+' ? ' strong' : ''}${k === '÷' || k === '%' ? ' narrow' : ''}">${k}</button>`).join('')}
      </div></div>`);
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
    // Focus par redraw nahi; sirf calculator toggle.
    const setCalcOpen = (open) => {
      calcOpen = open;
      document.querySelector('.cash-entry-sheet')?.classList.toggle('calc-hidden', !open);
      const calc = document.querySelector('.cash-entry-sheet .cash-calc');
      if (calc) calc.hidden = !open;
    };
    amountEl.addEventListener('pointerdown', () => setCalcOpen(true));
    amountEl.addEventListener('focus', () => setCalcOpen(true));
    document.getElementById('cash-note')?.addEventListener('focus', () => setCalcOpen(false));
    document.getElementById('cash-date')?.addEventListener('focus', () => setCalcOpen(false));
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
      const titleEl = document.getElementById('cash-entry-title');
      if (titleEl) titleEl.textContent = `${draft.type === 'in' ? 'IN' : 'OUT'} entry of ${rs(calcPaise(v))}`;
    });
    const add = document.getElementById('cash-photo-add');
    if (add) add.onclick = () => { readDraft(); chooseScanSource(attach, 'Attach bill'); };
    const change = document.getElementById('cash-photo-change');
    if (change) change.onclick = () => { readDraft(); chooseScanSource(attach, 'Attach bill'); };
    const remove = document.getElementById('cash-photo-remove');
    if (remove) remove.onclick = () => { readDraft(); photo = existing ? 'removed' : null; draw(); };
    const del = document.getElementById('cash-delete-entry');
    if (del) del.onclick = async () => {
      if (!await confirmDialog({ title: 'Delete this entry?',
        body: `${existing.type === 'in' ? 'Cash IN' : 'Cash OUT'} ${rs(existing.amount_paise)}${existing.note ? ' · ' + existing.note : ''} will be removed and balances will change.`,
        confirmLabel: 'Delete entry', danger: true })) return;
      try {
        await api(`/api/cashbooks/${book.id}/entries/${existing.id}`, { method: 'DELETE', body: {} });
        invalidateCashReport(); closeSheet(); toast('Entry deleted');
        await Promise.all([openCashbook(book.id, { fresh: true }), loadCashbooks(true)]); render();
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
        invalidateCashReport(); closeSheet();
        if (isOnline()) { await Promise.all([openCashbook(book.id, { fresh: true }), loadCashbooks(true)]); }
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
      closeSheet(); state.cashbook = null; state.cashReport = null; state.cashReportKey = ''; state.cashDateFilter = ''; if (lastCashbookId() === b.id) rememberCashbook(null);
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
  on('cash-summary-toggle', () => openCashDaySheet(cashToday()));
  on('cash-report-filter', openCashReportFilters);
  on('cash-report-details-toggle', () => { state.cashReportDetailsOpen = !state.cashReportDetailsOpen; render(); });
  on('cash-report-retry', () => {
    state.cashReportError = '';
    loadCashReport({ renderAfter: true }).catch(() => {});
    render();
  });
  on('cash-report-pdf', openCashPdf);
  const cashFrom = document.getElementById('cash-from');
  const cashTo = document.getElementById('cash-to');
  if (cashFrom) cashFrom.onchange = () => setCashReportRange(cashFrom.value, state.cashTo || cashToday());
  if (cashTo) cashTo.onchange = () => setCashReportRange(state.cashFrom || cashMonthStart(), cashTo.value);
  $app.querySelectorAll('[data-cash-report-day]').forEach((el) => el.onclick = () =>
    openCashDaySheet(el.dataset.cashReportDay));
  ensureCashReportLoaded();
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
    const entry = mergeCashPending(state.cashbook).entries.find((x) => x.id === el.dataset.cashEntry);
    if (entry) openCashEntrySheet(entry.type, entry);
  });
}

