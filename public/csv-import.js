'use strict';
// Settings -> Import CSV. The browser only reads the chosen .csv as text;
// mapping, correction, duplicate checks and saving are validated by server.
const CSV_FIELD_LABELS = {
  ignore: 'Ignore column', date: 'Date', description: 'Description',
  category: 'Category', amount: 'Amount', currency: 'Currency',
  paid_by: 'Paid by', participants: 'Participants', split_type: 'Split type',
  split_values: 'Split values (shares / percent / exact)', type: 'Type',
  from: 'From (settlement)', to: 'To (settlement)',
  member_balance: 'Member balance (Splitwise-style)',
};
function csvImportState() {
  if (!state.csvImport) {
    state.csvImport = {
      mode: state.lists?.length ? 'existing' : 'new',
      listId: state.lists?.[0]?.id || '', newName: '', friendIds: [],
      fileName: '', csvText: '', preview: null, columnMapping: null,
      memberMapping: {}, busy: false, error: '', success: null,
      batches: null, batchesLoading: false,
    };
  }
  const s = state.csvImport;
  if (s.mode === 'existing' && !state.lists?.some((l) => l.id === s.listId)) {
    s.listId = state.lists?.[0]?.id || '';
    if (!s.listId) s.mode = 'new';
  }
  return s;
}
const csvSigned = (paise) => `${paise > 0 ? '+' : paise < 0 ? '−' : ''}${rs(paise)}`;
function csvTarget(s) {
  return s.mode === 'existing'
    ? { mode: 'existing', list_id: s.listId }
    : { mode: 'new', name: s.newName.trim(), friend_ids: s.friendIds };
}
async function loadCsvImportExtras() {
  const s = csvImportState();
  if (!state.friends) loadFriends().then(() => {
    if (state.accountView === 'import') render();
  }).catch(() => {});
  if (s.batches !== null || s.batchesLoading) return;
  s.batchesLoading = true;
  try {
    const data = await api('/api/import/csv/batches');
    s.batches = data.batches || [];
  } catch { s.batches = []; }
  s.batchesLoading = false;
  if (state.accountView === 'import') render();
}
async function previewCsvImport() {
  const s = csvImportState();
  if (!s.csvText || s.busy) return;
  if (s.mode === 'existing' && !s.listId) { s.error = 'Choose a split list first.'; render(); return; }
  if (s.mode === 'new' && s.newName.trim().length < 2) {
    s.error = 'Enter a name for the new list, then preview again.'; render(); return;
  }
  s.busy = true; s.error = ''; s.success = null; render();
  try {
    const data = await api('/api/import/csv/preview', { method: 'POST', body: {
      file_name: s.fileName, csv_text: s.csvText, target: csvTarget(s),
      column_mapping: s.columnMapping, member_mapping: s.memberMapping,
    } });
    s.preview = data.preview;
    s.columnMapping = data.preview.mapping;
    s.memberMapping = { ...data.preview.member_mapping };
  } catch (e) {
    s.preview = null;
    s.error = e.message || 'Could not preview this CSV file.';
  }
  s.busy = false;
  if (state.accountView === 'import') render();
}
async function saveCsvImport(btn) {
  const s = csvImportState();
  if (!s.preview?.can_save || s.busy) return;
  const restore = setButtonBusy(btn, 'Importing…');
  if (!restore) return;
  s.busy = true; s.error = '';
  try {
    const data = await api('/api/import/csv', { method: 'POST', body: {
      confirm: true, file_name: s.fileName, csv_text: s.csvText,
      target: csvTarget(s), column_mapping: s.columnMapping,
      member_mapping: s.memberMapping,
    } });
    s.success = data;
    s.preview = null;
    s.batches = null;
    await loadLists(true).catch(() => {});
    toast(data.deduped ? 'Already imported — nothing saved again' : 'CSV imported');
  } catch (e) {
    s.error = e.message || 'Could not import this CSV file.';
  }
  s.busy = false;
  restore();
  render();
  loadCsvImportExtras();
}
async function undoCsvImport(batchId, btn) {
  const s = csvImportState();
  if (s.busy) return;
  if (btn && btn.dataset.undoArmed !== '1') {
    btn.dataset.undoArmed = '1';
    btn.textContent = 'Tap again to undo';
    toast('Tap again to undo this import. Edited imported entries will block undo.');
    setTimeout(() => {
      if (btn.isConnected) { btn.dataset.undoArmed = ''; btn.textContent = 'Undo import'; }
    }, 5000);
    return;
  }
  const restore = btn ? setButtonBusy(btn, 'Undoing…') : () => {};
  if (!restore) return;
  s.busy = true; s.error = '';
  try {
    await api(`/api/import/csv/${encodeURIComponent(batchId)}/undo`,
      { method: 'POST', body: {} });
    if (s.success?.batch_id === batchId) s.success = null;
    s.batches = null;
    await loadLists(true).catch(() => {});
    toast('CSV import undone');
  } catch (e) {
    s.error = e.message || 'Could not undo this import.';
  }
  s.busy = false;
  restore();
  render();
  loadCsvImportExtras();
}
function csvImportHtml() {
  const s = csvImportState();
  const friends = state.friends?.friends || [];
  const p = s.preview;
  const targetHtml = `
    <div class="seg csv-target-seg" role="group" aria-label="Import destination">
      <button type="button" data-csv-mode="existing" class="${s.mode === 'existing' ? 'on' : ''}" aria-pressed="${s.mode === 'existing'}" ${state.lists?.length ? '' : 'disabled'}>Existing list</button>
      <button type="button" data-csv-mode="new" class="${s.mode === 'new' ? 'on' : ''}" aria-pressed="${s.mode === 'new'}">New list</button>
    </div>
    ${s.mode === 'existing' ? `
      <label for="csv-list">Split list</label>
      <select id="csv-list" class="csv-select">
        ${(state.lists || []).map((l) => `<option value="${esc(l.id)}" ${l.id === s.listId ? 'selected' : ''}>${esc(l.icon || '🧾')} ${esc(l.name)}</option>`).join('')}
      </select>
      <p class="muted">CSV names must be matched to members already in this list. No fake login accounts are created.</p>`
    : `
      <label for="csv-new-name">New list name</label>
      <input id="csv-new-name" value="${esc(s.newName)}" maxlength="80" placeholder="e.g. Goa trip imported">
      <div class="csv-friend-head"><b>Add friends to this list</b><small>Only people added here can be matched to CSV names.</small></div>
      ${friends.length ? `<div class="csv-friend-list">${friends.map((f) => `
        <label class="csv-friend-row"><input type="checkbox" data-csv-friend="${esc(f.id)}" ${s.friendIds.includes(f.id) ? 'checked' : ''}>
        <span><b>${esc(f.name)}</b><small>@${esc(f.username || '')}</small></span></label>`).join('')}</div>`
      : '<p class="muted">No friends yet. You can import rows for yourself only, or add friends first from Safe Chat.</p>'}
      <p class="muted">The list is created only when you confirm the import.</p>`}`;
  const mappingHtml = p ? `
    <div class="datehead">Column mapping</div>
    <div class="card account-sub-card">
      <p class="muted">SabkaSplit matched these columns automatically. Change any wrong match and the preview will refresh.</p>
      ${p.headers.map((header, i) => `
        <div class="csv-map-row">
          <span><b>${esc(header)}</b><small>CSV column ${i + 1}</small></span>
          <select class="csv-select" data-csv-column="${i}" aria-label="Mapping for ${esc(header)}">
            ${Object.entries(CSV_FIELD_LABELS).map(([value, label]) =>
              `<option value="${value}" ${p.mapping[i] === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>`).join('')}
    </div>
    <div class="datehead">Member mapping</div>
    <div class="card account-sub-card">
      ${p.csv_names.length ? p.csv_names.map((name) => `
        <div class="csv-map-row">
          <span><b>${esc(name)}</b><small>${p.unresolved_names.includes(name) ? 'Needs matching' : 'CSV name'}</small></span>
          <select class="csv-select" data-csv-member="${esc(name)}" aria-label="Member for ${esc(name)}">
            <option value="" ${!s.memberMapping[name] ? 'selected' : ''}>Choose member</option>
            ${p.members.map((m) => `<option value="${esc(m.id)}" ${s.memberMapping[name] === m.id ? 'selected' : ''}>${esc(m.name)}${m.username ? ` (@${esc(m.username)})` : ''}</option>`).join('')}
            <option value="__skip__" ${s.memberMapping[name] === '__skip__' ? 'selected' : ''}>Skip rows with this name</option>
          </select>
        </div>`).join('')
      : '<p class="muted">No member names were found in this CSV.</p>'}
      <p class="muted">Unmatched names block saving until you match them or choose “Skip rows with this name”.</p>
    </div>` : '';
  const previewHtml = p ? `
    <div class="datehead">Preview before saving</div>
    <div class="card account-sub-card csv-preview-card">
      <div class="csv-preview-head"><b>${esc(p.file_name)}</b><span class="account-pill">${esc(p.format)}</span></div>
      <div class="csv-stats">
        <span><b>${p.row_count}</b><small>CSV rows</small></span>
        <span><b>${p.ready_count}</b><small>Ready</small></span>
        <span><b>${p.duplicate_count}</b><small>Duplicates</small></span>
        <span><b>${p.skipped_count}</b><small>Skipped</small></span>
      </div>
      <div class="csv-preview-lines">
        <span>Dates</span><b>${p.date_from ? `${esc(p.date_from)} to ${esc(p.date_to)}` : '—'}</b>
        <span>Total ready amount</span><b>${rs(p.total_amount_paise)}</b>
        <span>Expense total</span><b>${rs(p.total_expense_paise)}</b>
        <span>Delimiter</span><b>${esc(p.delimiter)}</b>
      </div>
      ${p.already_imported ? '<p class="csv-alert">This exact CSV file was already imported into this list. Saving again will not duplicate it.</p>' : ''}
      ${p.unresolved_used_names.length ? `<p class="csv-alert">Match these members before saving: ${esc(p.unresolved_used_names.join(', '))}</p>` : ''}
      <div class="csv-balance-head"><b>Member balances after import</b><small>Positive means the member should receive money.</small></div>
      ${p.balances_after.map((b) => `<div class="csv-balance-row"><span>${esc(b.name)}</span><b class="${b.net_paise < 0 ? 'csv-negative' : ''}">${csvSigned(b.net_paise)}</b><small>${b.change_paise ? `change ${csvSigned(b.change_paise)}` : 'no change'}</small></div>`).join('')}
      ${p.sample.length ? `<div class="csv-balance-head"><b>Corrected sample rows</b></div>
        ${p.sample.map((row) => `<div class="csv-sample-row"><span><b>${esc(row.description)}</b><small>${esc(row.date)} · ${esc(row.type)} · Paid by ${esc(row.paid_by || '—')} · ${esc(row.participants.join(', '))}</small></span><b>${rs(row.amount_paise)}</b></div>`).join('')}` : ''}
      ${p.issues.length ? `<div class="csv-balance-head"><b>Duplicates, skipped rows and corrections</b></div>
        ${p.issues.map((issue) => `<div class="csv-issue-row"><span class="csv-issue-kind">${esc(issue.severity)}</span><span><b>Row ${issue.row}${issue.description ? ` · ${esc(issue.description)}` : ''}</b><small>${esc(issue.reason)}</small></span></div>`).join('')}` : ''}
      <button type="button" class="btn csv-confirm" id="csv-confirm" ${p.can_save && !s.busy ? '' : 'disabled'}>
        Confirm import · ${p.ready_count} ${p.ready_count === 1 ? 'row' : 'rows'}
      </button>
      <p class="muted">Nothing is saved until you tap Confirm import. Duplicate and skipped rows are not saved.</p>
    </div>` : '';
  const successHtml = s.success ? `
    <div class="card account-sub-card csv-success">
      <b>${s.success.deduped ? 'Already imported' : 'Import complete'}</b>
      <p>${esc(s.success.message || `${s.success.imported_count} imported · ${s.success.duplicate_count} duplicates skipped · ${s.success.skipped_count} rows skipped.`)}</p>
      <div class="csv-success-actions">
        <button type="button" class="btn" id="csv-open-list" data-list-id="${esc(s.success.list_id)}">Open list</button>
        ${s.success.deduped ? '' : `<button type="button" class="btn secondary" id="csv-undo-success" data-batch-id="${esc(s.success.batch_id)}">Undo import</button>`}
      </div>
      <p class="muted">Undo works only while imported entries have not been edited or deleted.</p>
    </div>` : '';
  const batchesHtml = s.batches?.length ? `
    <div class="datehead">Recent imports</div>
    <div class="card account-sub-card">
      ${s.batches.map((b) => `<div class="csv-batch-row">
        <span><b>${esc(b.file_name)}</b><small>${esc(b.list_name)} · ${b.imported_count} imported · ${new Date(b.created_at).toLocaleDateString('en-IN')}</small></span>
        ${b.undone_at ? '<span class="account-pill">Undone</span>'
          : `<button type="button" class="chipbtn" data-csv-undo="${esc(b.id)}">Undo</button>`}
      </div>`).join('')}
    </div>` : '';
  return `
    <div class="card account-sub-card">
      <div class="account-info-row">
        <span class="account-row-main"><b>Import split entries from CSV</b>
        <small>Upload one .csv file. SabkaSplit will match its columns to Date, Description, Category, Amount, Paid by and Participants, correct common formats, show a preview, and save only after you confirm.</small></span>
      </div>
      <a class="btn secondary csv-sample-btn" href="/SabkaSplit-CSV-Import-Sample.csv" download="SabkaSplit-CSV-Import-Sample.csv">Download sample CSV</a>
      <p class="muted">Sample format: Date, Type, Description, Category, Amount, Currency, Paid by, Participants, Split type, Split values, From, To. It includes equal, shares, percent, exact and settlement rows. Replace Ashish and Manoj with your list members’ names, or match them during import.</p>
      <p class="muted">Splitwise-style files are also supported: Date, Description, Category, Cost, Currency, then one balance column per member. INR only · maximum 1 MB · maximum 500 rows.</p>
    </div>
    <div class="datehead">1 · Choose list</div>
    <div class="card account-sub-card">${targetHtml}</div>
    <div class="datehead">2 · Upload CSV</div>
    <div class="card account-sub-card">
      <label for="csv-file">CSV file</label>
      <input id="csv-file" type="file" accept=".csv,text/csv">
      ${s.fileName ? `<p class="muted">Selected: <b>${esc(s.fileName)}</b></p>` : ''}
      <button type="button" class="btn secondary csv-preview-btn" id="csv-preview" ${s.csvText && !s.busy ? '' : 'disabled'}>
        ${s.busy ? 'Checking CSV…' : 'Preview CSV'}
      </button>
      ${s.error ? `<p class="csv-alert" role="alert">${esc(s.error)}</p>` : ''}
    </div>
    ${successHtml}${mappingHtml}${previewHtml}${batchesHtml}`;
}
function bindCsvImport() {
  if (state.accountView !== 'import') return;
  const s = csvImportState();
  loadCsvImportExtras();
  document.querySelectorAll('[data-csv-mode]').forEach((btn) => {
    btn.onclick = () => {
      s.mode = btn.dataset.csvMode; s.preview = null; s.success = null;
      s.columnMapping = null; s.memberMapping = {}; render();
      if (s.csvText) previewCsvImport();
    };
  });
  const list = document.getElementById('csv-list');
  if (list) list.onchange = () => {
    s.listId = list.value; s.preview = null; s.memberMapping = {};
    if (s.csvText) previewCsvImport(); else render();
  };
  const newName = document.getElementById('csv-new-name');
  if (newName) newName.onchange = () => {
    s.newName = newName.value;
    if (s.csvText) previewCsvImport();
  };
  document.querySelectorAll('[data-csv-friend]').forEach((box) => {
    box.onchange = () => {
      s.friendIds = box.checked
        ? [...new Set([...s.friendIds, box.dataset.csvFriend])]
        : s.friendIds.filter((id) => id !== box.dataset.csvFriend);
      s.preview = null; s.memberMapping = {};
      if (s.csvText) previewCsvImport(); else render();
    };
  });
  const file = document.getElementById('csv-file');
  if (file) file.onchange = async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    s.error = ''; s.success = null; s.preview = null;
    s.columnMapping = null; s.memberMapping = {};
    if (!/\.csv$/i.test(chosen.name)) {
      s.error = 'Choose one .csv file only. Excel, JSON and PDF files are not supported.';
      render(); return;
    }
    if (chosen.size > 1_000_000) {
      s.error = 'CSV file is too large. Import a file up to 1 MB and 500 rows at a time.';
      render(); return;
    }
    s.fileName = chosen.name;
    try {
      s.csvText = await chosen.text();
    } catch {
      s.error = 'Could not read this CSV file.';
      render(); return;
    }
    render();
    previewCsvImport();
  };
  const previewBtn = document.getElementById('csv-preview');
  if (previewBtn) previewBtn.onclick = previewCsvImport;
  document.querySelectorAll('[data-csv-column]').forEach((select) => {
    select.onchange = () => {
      s.columnMapping = { ...(s.columnMapping || {}), [select.dataset.csvColumn]: select.value };
      previewCsvImport();
    };
  });
  document.querySelectorAll('[data-csv-member]').forEach((select) => {
    select.onchange = () => {
      s.memberMapping = { ...s.memberMapping, [select.dataset.csvMember]: select.value };
      previewCsvImport();
    };
  });
  const confirmBtn = document.getElementById('csv-confirm');
  if (confirmBtn) confirmBtn.onclick = () => saveCsvImport(confirmBtn);
  const openBtn = document.getElementById('csv-open-list');
  if (openBtn) openBtn.onclick = async () => {
    try {
      await loadLists(true);
      await openList(openBtn.dataset.listId);
      state.accountView = '';
      render();
    } catch (e) { toast(e.message || 'Could not open the list'); }
  };
  const undoSuccess = document.getElementById('csv-undo-success');
  if (undoSuccess) undoSuccess.onclick = () => undoCsvImport(undoSuccess.dataset.batchId, undoSuccess);
  document.querySelectorAll('[data-csv-undo]').forEach((btn) => {
    btn.onclick = () => undoCsvImport(btn.dataset.csvUndo, btn);
  });
}
