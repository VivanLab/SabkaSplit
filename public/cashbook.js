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
  const allPending = state.pending.filter((x) => x.kind?.startsWith('cashbook')
    && x.list_id === detail.cashbook.id
    && !(x.kind === 'cashbook' && serverUuids.has(x.client_uuid)));
  if (!allPending.length) return detail;
  const q = state.cashSearch.trim().toLowerCase();
  const visibleDate = q ? '' : (state.cashDateFilter || cashToday());
  const matches = (e) => (!visibleDate || e.entry_date === visibleDate)
    && (!q || (e.note || '').toLowerCase().includes(q)
      || String(e.amount_paise / 100).includes(q)
      || (e.creator_name || '').toLowerCase().includes(q));
  let entries = [...detail.entries];
  const summary = { ...detail.summary };
  for (const x of allPending) {
    const status = x.status || 'waiting';
    if (x.kind === 'cashbook') {
      const e = { ...x.entry, pending: true, pending_status: status };
      if (matches(e)) entries.push(e);
      applyCashSummaryDelta(summary, null, x.entry);
    } else if (x.kind === 'cashbook-edit') {
      const e = { ...x.entry, pending: true, pending_status: status };
      entries = entries.filter((y) => y.id !== x.entry_id);
      if (matches(e)) entries.push(e);
      applyCashSummaryDelta(summary, x.old_entry, x.entry);
    } else if (x.kind === 'cashbook-delete') {
      entries = entries.filter((y) => y.id !== x.entry_id);
      applyCashSummaryDelta(summary, x.entry, null);
    }
  }
  entries.sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at || 0) - (a.created_at || 0));
  return { ...detail, entries, summary };
}

let cashSearchTimer = null;
let cashLoadingMore = false;
const cashDetailPath = (id, { cursor = '' } = {}) => {
  const params = new URLSearchParams({ today: cashToday(), limit: '60' });
  if (state.cashSearch.trim()) params.set('q', state.cashSearch.trim());
  // Default main list sirf aaj ki entries (server-side date filter, fast);
  // search me date nahi lagta taaki purani entries bhi milen.
  else params.set('date', state.cashDateFilter || cashToday());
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
const cashEntryNote = (e) => {
  const note = String(e.note || '').trim();
  return /^(cash|online)\s+(in|out)$/i.test(note) ? '' : note;
};
function cashEntryRow(e) {
  const isIn = e.type === 'in';
  const note = cashEntryNote(e);
  const photo = e.has_photo || e.photo_data_url
    ? ' <span class="cash-photo-ic" aria-label="Bill photo attached">🖼</span>' : '';
  return `<button type="button" class="cash-entry${note ? '' : ' cash-entry-no-note'}" data-cash-entry="${esc(e.id)}"
      aria-label="${cashModeLabel(e.mode)} ${isIn ? 'IN' : 'OUT'} ${rs(e.amount_paise)}${note ? ' ' + esc(note) : ''}">
    <span class="cash-entry-main"><small class="cash-entry-time">${cashEntryTime(e)}</small>
      ${note ? `<span class="cash-entry-note">${esc(note)}${photo}</span>` : ''}
      <small class="cash-entry-meta">${cashModeLabel(e.mode)} · ${esc(e.creator_name || '')}${note ? '' : photo}${e.pending ? ` · ${e.pending_status === 'error' ? '⚠ Sync failed' : e.pending_status === 'syncing' ? '⏳ Syncing…' : '⏳ Waiting to sync'}` : ''}</small></span>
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
  if (state.cashbookView === 'day') return viewCashReportDay(d);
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
          <button type="button" class="cash-report-date date-wheel-btn" id="cash-from"
            aria-label="Report start date, ${cashDateLabel(from)}" aria-haspopup="dialog"><span aria-hidden="true">▦</span><b>${cashDateLabel(from)}</b></button>
          <span class="cash-report-date-sep" aria-hidden="true"></span>
          <button type="button" class="cash-report-date date-wheel-btn" id="cash-to"
            aria-label="Report end date, ${cashDateLabel(to)}" aria-haspopup="dialog"><span aria-hidden="true">▦</span><b>${cashDateLabel(to)}</b></button>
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
      <button type="button" id="cash-date-filter-clear">Back to today ✕</button></div>` : ''}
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
      <b>No entries on this date</b><p>Tap Back to today to see today's entries.</p></div>`
      : entryCount > 0 ? `<div class="cash-dayhead">
        <span class="cash-day-label"><small>Today's Entries</small><b>${fmtDate(cashToday())}</b></span>
        <span class="cash-day-total out"><small>Total OUT</small><b>${rs(s.today_out_paise)}</b></span>
        <span class="cash-day-total in"><small>Total IN</small><b>${rs(s.today_in_paise)}</b></span></div>
      <div class="cash-empty cash-empty-search"><div class="cash-empty-art" aria-hidden="true"><span>📋</span></div>
      <b>No entries today</b><p>Older entries are in Reports and Search.</p></div>`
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
        state.cashbookView = 'home'; state.cashSearch = ''; state.cashReport = null; state.cashReportKey = ''; state.cashReportError = ''; state.cashReportDay = ''; state.cashReportDayDetail = null; state.cashReportDayEntries = null; state.cashReportScrollY = 0; state.cashDateFilter = '';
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
  const addDay = (e, sign) => {
    if (e.entry_date === out.date) {
      out[`${e.type === 'in' ? 'total_in' : 'total_out'}_paise`] += sign * Number(e.amount_paise || 0);
      out[`${e.mode === 'online' ? 'online' : 'cash'}_${e.type}_paise`] += sign * Number(e.amount_paise || 0);
      out.entry_count += sign;
    }
    if (e.entry_date <= out.date) {
      const delta = sign * (e.type === 'in' ? Number(e.amount_paise || 0) : -Number(e.amount_paise || 0));
      if (e.mode === 'online') out.online_balance_paise += delta; else out.cash_in_hand_paise += delta;
    }
  };
  for (const x of state.pending.filter((y) => y.kind?.startsWith('cashbook') && y.list_id === bookId)) {
    if (x.kind === 'cashbook' && !serverUuids.has(x.client_uuid)) addDay(x.entry, 1);
    else if (x.kind === 'cashbook-edit') { addDay(x.old_entry, -1); addDay(x.entry, 1); }
    else if (x.kind === 'cashbook-delete') addDay(x.entry, -1);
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
// Report totals/sheet me offline pending bhi, summary jaisa reconcile.
// Range se pehle ki pending opening badalti hai, range ke andar ki totals,
// Cash/Online breakdown, day rows aur closing/running — sab ek saath.
function cashReportWithPending(report, bookId) {
  if (!report) return report;
  const serverUuids = new Set((state.cashbook?.entries || []).map((e) => e.client_uuid).filter(Boolean));
  const deltas = [];
  for (const x of state.pending.filter((y) => y.kind?.startsWith('cashbook') && y.list_id === bookId)) {
    if (x.kind === 'cashbook' && !serverUuids.has(x.client_uuid)) deltas.push([x.entry, 1]);
    else if (x.kind === 'cashbook-edit') deltas.push([x.old_entry, -1], [x.entry, 1]);
    else if (x.kind === 'cashbook-delete') deltas.push([x.entry, -1]);
  }
  if (!deltas.length) return report;
  const r = { ...report, days: (report.days || []).map((d) => ({ ...d })) };
  const byDate = new Map(r.days.map((d) => [d.date, d]));
  for (const [e, mult] of deltas) {
    const amt = mult * Number(e.amount_paise || 0);
    const sign = mult * (e.type === 'in' ? Number(e.amount_paise || 0) : -Number(e.amount_paise || 0));
    const online = e.mode === 'online';
    if (e.entry_date < r.from) {
      r.opening_balance_paise += sign;
      if (online) r.opening_online_paise = Number(r.opening_online_paise || 0) + sign;
      else r.opening_cash_paise = Number(r.opening_cash_paise || 0) + sign;
      r.closing_balance_paise += sign;
      if (online) r.online_balance_paise += sign; else r.cash_in_hand_paise += sign;
    } else if (e.entry_date <= r.to) {
      if (e.type === 'in') r.total_in_paise += amt; else r.total_out_paise += amt;
      r[`${online ? 'online' : 'cash'}_${e.type}_paise`] =
        Number(r[`${online ? 'online' : 'cash'}_${e.type}_paise`] || 0) + amt;
      r.entry_count += mult;
      r.closing_balance_paise += sign;
      if (online) r.online_balance_paise += sign; else r.cash_in_hand_paise += sign;
      let d = byDate.get(e.entry_date);
      if (!d) {
        d = { date: e.entry_date, total_in_paise: 0, total_out_paise: 0, cash_in_paise: 0,
          cash_out_paise: 0, online_in_paise: 0, online_out_paise: 0, entry_count: 0 };
        byDate.set(e.entry_date, d); r.days.push(d);
      }
      if (e.type === 'in') d.total_in_paise += amt; else d.total_out_paise += amt;
      d[`${online ? 'online' : 'cash'}_${e.type}_paise`] =
        Number(d[`${online ? 'online' : 'cash'}_${e.type}_paise`] || 0) + amt;
      d.entry_count += mult;
    }
    // Range ke baad ki pending is report me nahi aati.
  }
  r.net_balance_paise = r.total_in_paise - r.total_out_paise;
  r.running_balance_paise = r.cash_in_hand_paise + r.online_balance_paise;
  let running = r.opening_balance_paise;
  r.days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
    d.balance_paise = d.total_in_paise - d.total_out_paise;
    running += d.balance_paise;
    return { ...d, running_balance_paise: running };
  }).reverse();
  return r;
}
let cashDaySheetToken = 0;
function drawCashDaySheet(day, { loading = false, error = '' } = {}) {
  const date = day?.date || day?.to || cashToday();
  const isRange = !!(day?.from && day?.to);
  const title = isRange
    ? (day.from === day.to ? cashSheetDate(day.from)
      : `${cashSheetDate(day.from)} – ${cashSheetDate(day.to)}`)
    : cashSheetDate(date);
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
      ${isRange ? `<div class="cash-day-range-meta">
        <span><small>Opening</small><b>${rsSigned(day.opening_balance_paise)}</b></span>
        <span><small>Closing</small><b>${rsSigned(day.closing_balance_paise)}</b></span>
        <span><small>Entries</small><b>${day.entry_count}</b></span></div>` : ''}
      ${isRange || state.cashbookView === 'day' ? '' : `<button type="button" class="btn secondary cash-day-entries" id="cash-day-entries"
        ${day.entry_count === 0 ? 'disabled' : ''}>${day.entry_count === 0 ? 'No entries on this date' : 'View entries'}</button>`}`;
  sheet(`<div class="cash-day-sheet" role="dialog" aria-modal="true" aria-label="Cash book details for ${title}">
    <div class="cash-day-sheet-head"><span class="cash-day-sheet-ic" aria-hidden="true">▥</span>
      <h2>${title}</h2>
      <button type="button" class="round" id="sheet-x" aria-label="Close">✕</button></div>
    ${body}</div>`);
  document.getElementById('sheet-x').onclick = () => { cashDaySheetToken++; closeSheet(); };
  const retry = document.getElementById('cash-day-retry');
  if (retry) retry.onclick = () => openCashDaySheet(date);
  const view = document.getElementById('cash-day-entries');
  if (view) view.onclick = () => { closeSheet(); openCashReportDay(date); };
}
async function openCashDaySheet(date) {
  const bookId = state.cashbook.cashbook.id;
  const token = ++cashDaySheetToken;
  if (date === cashToday() && state.cashbookView === 'home') {
    drawCashDaySheet(cashDayFromSummary());
    return;
  }
  if (state.cashbookView === 'day' && state.cashReportDayDetail?.date === date
      && state.cashReportDayDetail.bookId === bookId && state.cashReportDayDetail.day) {
    drawCashDaySheet(cashDayWithPending(state.cashReportDayDetail.day, bookId));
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
// Report ke upar wale chevron par selected range ki reference sheet.
function openCashReportSheet() {
  const { from, to } = cashReportRange();
  const key = cashReportKeyFor(state.cashbook.cashbook.id, from, to);
  const r = state.cashReportKey === key ? state.cashReport : null;
  if (!r) { toast('Report is still loading'); return; }
  cashDaySheetToken++;
  drawCashDaySheet(cashReportWithPending(r, state.cashbook.cashbook.id));
}
// Day page entries: server page + offline pending (create/edit/delete) usi date ke.
function cashDayPageEntries(date) {
  const box = state.cashReportDayEntries;
  let entries = [...(box?.entries || [])];
  const serverUuids = new Set(entries.map((e) => e.client_uuid).filter(Boolean));
  for (const x of state.pending.filter((y) => y.kind?.startsWith('cashbook')
      && y.list_id === state.cashbook.cashbook.id)) {
    const status = x.status || 'waiting';
    if (x.kind === 'cashbook' && x.entry.entry_date === date && !serverUuids.has(x.client_uuid))
      entries.push({ ...x.entry, pending: true, pending_status: status });
    else if (x.kind === 'cashbook-edit') {
      entries = entries.filter((e) => e.id !== x.entry_id);
      if (x.entry.entry_date === date)
        entries.push({ ...x.entry, pending: true, pending_status: status });
    } else if (x.kind === 'cashbook-delete')
      entries = entries.filter((e) => e.id !== x.entry_id);
  }
  return entries.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
}

function viewCashReports(d) {
  const { from, to } = cashReportRange();
  const key = cashReportKeyFor(d.cashbook.id, from, to);
  const raw = state.cashReportKey === key ? state.cashReport : null;
  const r = raw ? cashReportWithPending(raw, d.cashbook.id) : null;
  const loading = state.cashReportLoading && state.cashReportKey === key;
  const error = state.cashReportKey === key ? state.cashReportError : '';
  const totals = r ? `<section class="cash-report-totals" aria-label="Report totals">
      <div class="cash-report-total"><small>Total In</small><b class="pos">${rs(r.total_in_paise)}</b></div>
      <span class="cash-report-op" aria-hidden="true">−</span>
      <div class="cash-report-total"><small>Total Out</small><b class="neg">${rs(r.total_out_paise)}</b></div>
      <span class="cash-report-op" aria-hidden="true">=</span>
      <div class="cash-report-total net"><small>Net Balance</small>
        <b class="${balClass(r.net_balance_paise)}">${r.net_balance_paise > 0 ? '+ ' : ''}${rsSigned(r.net_balance_paise)}</b></div>
      <button type="button" class="cash-report-details-toggle" id="cash-report-details-toggle"
        aria-label="Show report balance details" aria-haspopup="dialog">⌄</button>
    </section>` : '';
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
          aria-label="${fmtDate(day.date)}, total in ${rs(day.total_in_paise)}, total out ${rs(day.total_out_paise)}, balance ${rsSigned(balance)}. Open day entries">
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
async function loadCashReportDayEntries(date, { append = false } = {}) {
  const bookId = state.cashbook.cashbook.id;
  const prev = state.cashReportDayEntries;
  if (append && (!prev || prev.date !== date || !prev.hasMore || prev.loadingMore)) return;
  state.cashReportDayEntries = append
    ? { ...prev, loadingMore: true }
    : { date, bookId, entries: [], loading: true, error: '', hasMore: false, nextCursor: null };
  render();
  const params = new URLSearchParams({ today: cashToday(), date, limit: '200' });
  if (append && prev.nextCursor) params.set('cursor', prev.nextCursor);
  try {
    const detail = await api(`/api/cashbooks/${bookId}?${params}`, { fresh: true });
    if (state.cashbookView !== 'day' || state.cashReportDay !== date || state.cashbook?.cashbook?.id !== bookId) return;
    const seen = new Set((append ? prev.entries : []).map((e) => e.id));
    state.cashReportDayEntries = { date, bookId,
      entries: [...(append ? prev.entries : []), ...detail.entries.filter((e) => !seen.has(e.id))],
      loading: false, error: '', hasMore: !!detail.has_more, nextCursor: detail.next_cursor || null };
  } catch (e) {
    if (state.cashbookView !== 'day' || state.cashReportDay !== date) return;
    state.cashReportDayEntries = append ? { ...prev, loadingMore: false }
      : { date, bookId, entries: [], loading: false, error: e.message || 'Please try again.', hasMore: false, nextCursor: null };
    if (append) toast(e.message);
  }
  if (state.tab === 'cashbook' && state.cashbookView === 'day') render();
}
function ensureCashReportDayEntries() {
  const date = state.cashReportDay;
  if (!date || state.tab !== 'cashbook' || state.cashbookView !== 'day' || !state.cashbook) return;
  const box = state.cashReportDayEntries;
  if (box && box.date === date && box.bookId === state.cashbook.cashbook.id) return;
  loadCashReportDayEntries(date).catch(() => {});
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
  state.cashReportDayEntries = null; state.cashReportDayDetail = null;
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
      fontBytes: window.TKPDF_FONT,
    });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    if (win && !win.closed) win.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      a.download = window.TKPDF.cashbookPdfFilename(state.cashbook.cashbook.name, from, to);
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
      state.tab = 'cashbook'; state.cashbookView = 'home'; state.cashReport = null; state.cashReportKey = ''; state.cashReportDay = ''; state.cashReportDayDetail = null; state.cashReportDayEntries = null; state.cashDateFilter = '';
      await Promise.all([loadCashbooks(true), openCashbook(cashbook.id, { fresh: true })]); render();
    } catch (err) { restore(); toast(err.message); }
  };
}
function openCashEntrySheet(type = 'in', existing = null, presetDate = '') {
  const book = state.cashbook?.cashbook;
  if (!book) return;
  let draft = existing ? {
    type: existing.type, amount: String(existing.amount_paise / 100),
    mode: existing.mode, note: existing.note || '', entry_date: existing.entry_date,
  } : { type, amount: '', mode: 'cash', note: '', entry_date: presetDate || cashToday() };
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
      <button type="button" id="cash-date-btn" class="date-wheel-btn" aria-label="Entry date" aria-haspopup="dialog">${cashDateLabel(draft.entry_date)}</button></div>
      <div class="cash-photo-field">
      <div id="cash-photo-row">${photoBusy ? '<p class="muted">Attaching photo…</p>'
        : photo && photo !== 'removed' ? `<div class="cash-photo-preview">
            ${photo === 'existing' ? `<img src="/api/cashbooks/${book.id}/entries/${existing.id}/photo" alt="Bill photo">`
              : `<img src="${photo.data_url}" alt="Bill photo">`}
            <span><button type="button" class="btn secondary" id="cash-photo-change">Change</button>
            <button type="button" class="btn danger" id="cash-photo-remove">Remove</button></span></div>`
        : '<button type="button" class="cash-photo-add" id="cash-photo-add"><span aria-hidden="true">📷</span> Attach bills</button>'}</div></div></div>
      ${existing ? `<div class="btnrow cash-entry-actions">
        <button type="button" class="btn danger" id="cash-delete-entry">Delete entry</button></div>` : ''}
      ${existing?.pending ? `<p class="muted cash-pending-note">${existing.pending_status === 'error' ? '⚠ Sync failed — Save again to retry.' : '⏳ Syncing — will save online automatically.'}</p>` : ''}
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
    document.getElementById('cash-date-btn')?.addEventListener('click', () => {
      readDraft(); setCalcOpen(false);
      openDateWheelPicker({ label: 'Entry Date', value: draft.entry_date, removeLabel: 'Today',
        onApply: (iso) => { draft.entry_date = iso; draw(); },
        onRemove: () => { draft.entry_date = cashToday(); draw(); } });
    });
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
    let deleting = false;
    if (del) del.onclick = async () => {
      if (deleting) return; // double tap = ek hi delete
      deleting = true;
      try {
        if (!await confirmDialog({ title: 'Delete this entry?',
          body: `${existing.type === 'in' ? 'Cash IN' : 'Cash OUT'} ${rs(existing.amount_paise)}${existing.note ? ' · ' + existing.note : ''} will be removed and balances will change.`,
          confirmLabel: 'Delete entry', danger: true })) return;
        // Optimistic delete: row + totals turant, server sync peeche.
        // Queue item pehle banao; koi error ho to sheet khuli rahe aur
        // user ko wajah dikhe, chupchaap fail na ho.
        const createItem = state.pending.find((x) => x.kind === 'cashbook'
          && x.entry?.id === existing.id);
        const editItem = state.pending.find((x) => x.kind === 'cashbook-edit'
          && x.entry_id === existing.id);
        if (createItem) {
          invalidateCashReport(); closeSheet(); toast('Entry deleted');
          queueDelete(createItem.client_uuid).catch(() => {}); render(); return;
        }
        const oldEntry = editItem?.old_entry || existing;
        const item = { kind: 'cashbook-delete', client_uuid: editItem?.client_uuid || newClientUuid(),
          entry_id: existing.id, list_id: book.id, list_name: book.name,
          user_id: state.me.id, entry: oldEntry, created_at: Date.now(), status: 'waiting' };
        const saved = queuePut(item);
        invalidateCashReport(); closeSheet(); toast('Entry deleted'); render();
        saved.then(() => syncPending()).catch(() => {});
      } catch (e) {
        toast(`Entry could not delete: ${e.message || 'Please try again'}`);
      } finally { deleting = false; }
    };
    let saving = false;
    document.getElementById('cash-save').onclick = (e) => {
      if (saving) return; // double tap = ek hi entry
      readDraft();
      const amountPaise = calcPaise(draft.amount);
      if (!amountPaise || amountPaise <= 0) { toast('Enter a valid amount'); return; }
      if (!draft.entry_date) { toast('Choose a date'); return; }
      saving = true;
      const payload = { type: draft.type, amount_paise: amountPaise, mode: draft.mode,
        note: draft.note.trim(), entry_date: draft.entry_date, client_uuid: clientUuid };
      if (photo === 'removed') payload.photo = { remove: true };
      else if (photo && photo !== 'existing') payload.photo = window.TKPhoto.photoPayload(photo);
      const entry = { id: existing && !String(existing.id).startsWith('pending-')
          ? existing.id : 'pending-' + clientUuid,
        list_id: book.id, type: payload.type, amount_paise: payload.amount_paise,
        mode: payload.mode, note: payload.note, entry_date: payload.entry_date,
        description: payload.note || (payload.type === 'in' ? 'Cash IN' : 'Cash OUT'),
        creator_name: existing?.creator_name || state.me.name,
        created_by: existing?.created_by || state.me.id,
        created_at: existing?.created_at || Date.now(), client_uuid: clientUuid,
        has_photo: photo === 'removed' ? false : Boolean(payload.photo || existing?.has_photo),
        photo_data_url: photo?.data_url || null, pending: true };
      let item;
      const createItem = existing ? state.pending.find((x) => x.kind === 'cashbook'
        && x.entry?.id === existing.id) : null;
      const editItem = existing ? state.pending.find((x) => x.kind === 'cashbook-edit'
        && x.entry_id === existing.id) : null;
      if (createItem) item = { ...createItem, payload, entry, status: 'waiting', last_error: '' };
      else if (existing) item = { kind: 'cashbook-edit',
        client_uuid: editItem?.client_uuid || newClientUuid(), entry_id: existing.id,
        list_id: book.id, list_name: book.name, user_id: state.me.id,
        payload, entry, old_entry: editItem?.old_entry || existing,
        created_at: editItem?.created_at || Date.now(), status: 'waiting' };
      else item = { kind: 'cashbook', client_uuid: clientUuid, list_id: book.id,
        list_name: book.name, user_id: state.me.id, payload, entry,
        created_at: Date.now(), status: 'waiting' };
      // Instant save: sheet band, entry + totals isi frame me, network peeche.
      // client_uuid dedupe se retry/double-sync par duplicate nahi banta.
      const saved = queuePut(item);
      invalidateCashReport(); closeSheet(); render();
      toast(isOnline() ? (draft.type === 'in' ? 'Cash IN saved ✓' : 'Cash OUT saved ✓')
        : 'Saved on this phone — will sync when internet returns');
      saved.then(() => syncPending()).catch(() => {});
    };
  }
  draw();
}
