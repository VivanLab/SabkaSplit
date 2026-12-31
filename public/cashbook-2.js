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
  on('cash-report-details-toggle', openCashReportSheet);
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
  $app.querySelectorAll('[data-cash-report-day]').forEach((el) => el.onclick = () => {
    const date = el.dataset.cashReportDay;
    if (state.cashReportOpenDay === date) {
      state.cashReportOpenDay = ''; state.cashReportDayEntries = null; render();
    } else {
      state.cashReportOpenDay = date; state.cashReportDayEntries = null;
      loadCashReportDayEntries(date).catch(() => {});
    }
  });
  $app.querySelectorAll('[data-cash-report-day-retry]').forEach((el) => el.onclick = () =>
    loadCashReportDayEntries(el.dataset.cashReportDayRetry).catch(() => {}));
  $app.querySelectorAll('[data-cash-report-day-more]').forEach((el) => el.onclick = () =>
    loadCashReportDayEntries(el.dataset.cashReportDayMore, { append: true }).catch(() => {}));
  ensureCashReportLoaded();
  ensureCashReportDayEntries();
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
      || (state.cashReportDayEntries?.entries || []).find((x) => x.id === id)
      || state.pending.filter((x) => x.kind === 'cashbook' && x.list_id === state.cashbook.cashbook.id)
        .map((x) => ({ ...x.entry, pending: true })).find((x) => x.id === id);
    if (entry) openCashEntrySheet(entry.type, entry);
  });
}

