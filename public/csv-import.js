'use strict';
// Settings -> Import Split CSV / Import Cashbook CSV (alag pages). The browser only reads the chosen .csv as text;
// mapping, correction, duplicate checks and saving are validated by server.
const CSV_FIELD_LABELS = {
  ignore: 'Ignore column', date: 'Date', description: 'Description',
  category: 'Category', amount: 'Amount', amount_in: 'Money in amount',
  amount_out: 'Money out amount', balance: 'Balance (check only)',
  currency: 'Currency',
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
      memberMapping: {}, busy: false, saving: false, progress: '', error: '', success: null,
      previewError: null,
      source: 'csv', pdfSummary: null, pdfWarnings: [],
      defaultPayerId: '', defaultParticipantIds: null, defaultSplitType: 'equal',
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

// Complete = entries check ho gayi, ab Undo/recent row hamesha ke liye
// gayab. Do warning: pehle exact count/file/list + edited/missing check,
// phir forever/no-undo. Missing entries par Complete block hota hai.
async function completeCsvImport(batchId, btn, stateObj, onDone) {
  if (stateObj.busy) return;
  const restore = btn ? setButtonBusy(btn, 'Checking…') : () => {};
  if (!restore) return;
  stateObj.busy = true; stateObj.error = '';
  try {
    const data = await api(`/api/import/csv/${encodeURIComponent(batchId)}/complete-check`);
    const c = data.check;
    const where = c.kind === 'cashbook' ? 'cashbook' : 'list';
    if (c.already_completed) {
      if (stateObj.success?.batch_id === batchId) stateObj.success.completed = true;
      stateObj.batches = (stateObj.batches || []).filter((b) => b.id !== batchId);
      toast('All done');
    } else if (c.undone || c.incomplete || c.missing_count > 0) {
      await confirmDialog({
        title: 'Cannot complete yet',
        body: c.undone
          ? 'This import was already undone, so it cannot be completed.'
          : c.incomplete
            ? 'This import did not finish. Upload the same file again to resume it before completing.'
            : `${c.missing_count} of ${c.imported_count} imported entries are missing or deleted in "${c.list_name}" (${c.file_name}). Restore/check them first, or undo the import instead.`,
        confirmLabel: 'OK', cancelLabel: 'Close',
      });
    } else {
      const warn1 = await confirmDialog({
        title: 'Warning 1 of 2: Have you checked all entries?',
        body: `${c.present_count} of ${c.imported_count} imported entries are present in the ${where} "${c.list_name}" from ${c.file_name}.${c.edited_count ? ` ${c.edited_count} imported ${c.edited_count === 1 ? 'entry has' : 'entries have'} been edited after import.` : ' No imported entry has been edited.'} Continue only if you have checked them.`,
        confirmLabel: 'Yes, checked', cancelLabel: 'Not yet',
      });
      if (warn1) {
        const warn2 = await confirmDialog({
          title: 'Warning 2 of 2: Complete this import?',
          body: 'After Complete, the Undo button and this recent-import row will disappear forever and this import cannot be undone. The entries and balances will stay exactly as they are.',
          confirmLabel: 'Complete', cancelLabel: 'Cancel', danger: true,
        });
        if (warn2) {
          await api(`/api/import/csv/${encodeURIComponent(batchId)}/complete`,
            { method: 'POST', body: {} });
          if (stateObj.success?.batch_id === batchId) stateObj.success.completed = true;
          stateObj.batches = (stateObj.batches || []).filter((b) => b.id !== batchId);
          toast('All done');
          if (onDone) await onDone();
        }
      }
    }
  } catch (e) {
    stateObj.error = e.message || 'Could not complete this import.';
  }
  stateObj.busy = false;
  restore();
  render();
}

function csvTarget(s) {
  return s.mode === 'existing'
    ? { mode: 'existing', list_id: s.listId }
    : { mode: 'new', name: s.newName.trim(), friend_ids: s.friendIds };
}
async function loadCsvImportExtras() {
  const s = csvImportState();
  if (!state.friends) loadFriends().then(() => {
    if (state.accountView === 'import-split') render();
  }).catch(() => {});
  if (s.batches !== null || s.batchesLoading) return;
  s.batchesLoading = true;
  try {
    const data = await api('/api/import/csv/batches?kind=split');
    s.batches = data.batches || [];
  } catch { s.batches = []; }
  s.batchesLoading = false;
  if (state.accountView === 'import-split') render();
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
    const data = await api('/api/import/csv/preview', { method: 'POST',
      timeoutMs: 120000, body: {
      file_name: s.fileName, csv_text: s.csvText, target: csvTarget(s),
      source: s.source, pdf_summary: s.source === 'pdf' ? s.pdfSummary : undefined,
      defaults: { payer_id: s.defaultPayerId,
        participant_ids: s.defaultParticipantIds || [],
        split_type: s.defaultSplitType },
      column_mapping: s.columnMapping, member_mapping: s.memberMapping,
    } });
    s.preview = data.preview;
    s.columnMapping = data.preview.mapping;
    s.memberMapping = { ...data.preview.member_mapping };
    // File me payer/participants nahi hain to preview ke members se default
    // bhar kar ek baar dobara preview — user neeche badal sakta hai.
    s.previewError = null;
    if (!s.defaultsTried && data.preview.members?.length
        && (data.preview.needs_defaults?.payer
          || data.preview.needs_defaults?.participants)) {
      s.defaultsTried = true;
      if (!s.defaultPayerId) s.defaultPayerId = data.preview.members[0].id;
      if (!s.defaultParticipantIds) {
        s.defaultParticipantIds = data.preview.members.map((m) => m.id);
      }
      s.busy = false;
      return previewCsvImport();
    }
  } catch (e) {
    s.preview = null;
    s.previewError = e.data?.preview || null;
    if (s.previewError?.mapping) s.columnMapping = s.previewError.mapping;
    s.error = e.message || 'Could not preview this CSV file.';
  }
  s.busy = false;
  if (state.accountView === 'import-split') render();
}
async function saveCsvImport(btn) {
  const s = csvImportState();
  if (!s.preview?.can_save || s.busy) return;
  const restore = setButtonBusy(btn, 'Importing…');
  if (!restore) return;
  s.busy = true; s.saving = true; s.error = ''; render();
  try {
    const data = await api('/api/import/csv', { method: 'POST',
      timeoutMs: 180000, body: {
      confirm: true, file_name: s.fileName, csv_text: s.csvText,
      source: s.source, pdf_summary: s.source === 'pdf' ? s.pdfSummary : undefined,
      defaults: { payer_id: s.defaultPayerId,
        participant_ids: s.defaultParticipantIds || [],
        split_type: s.defaultSplitType },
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
  s.busy = false; s.saving = false;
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
  const mp = p || s.previewError;
  const mappingNeedsCheck = Boolean(s.previewError
    || p?.mapping_meta?.confidence === 'review');
  const mappingHtml = mp && !s.saving ? `
    <details class="csv-mapping-details" ${mappingNeedsCheck ? 'open' : ''}>
    <summary>Column mapping ${mappingNeedsCheck
      ? '— please check' : '— matched automatically'}</summary>
    <div class="card account-sub-card">
      <p class="muted">${mappingNeedsCheck
        ? 'Some columns could not be matched confidently. Choose the correct columns and the preview will refresh.'
        : 'SabkaSplit matched these columns automatically. Open this only if a column looks wrong.'}</p>
      ${mp.headers.map((header, i) => `
        <div class="csv-map-row">
          <span><b>${esc(header)}</b><small>CSV column ${i + 1}</small></span>
          <select class="csv-select" data-csv-column="${i}" aria-label="Mapping for ${esc(header)}">
            ${Object.entries(CSV_FIELD_LABELS).map(([value, label]) =>
              `<option value="${value}" ${mp.mapping[i] === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>`).join('')}
    </div></details>
    ${p ? `<details class="csv-mapping-details" ${p.unresolved_names.length ? 'open' : ''}>
    <summary>Member mapping ${p.unresolved_names.length
      ? '— please check' : '— matched automatically'}</summary>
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
    </div></details>
    ${p.needs_defaults?.payer || p.needs_defaults?.participants ? `
    <div class="datehead">If Paid by / Participants are missing</div>
    <div class="card account-sub-card">
      <p class="muted">Some PDFs and CSVs do not say who paid or who shared. Choose here — these defaults are used only for rows missing that information.</p>
      <label for="csv-default-payer">Paid by (default)</label>
      <select id="csv-default-payer" class="csv-select">
        <option value="">Choose member</option>
        ${p.members.map((m) => `<option value="${esc(m.id)}" ${s.defaultPayerId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
      </select>
      <div class="csv-friend-head"><b>Split among (default)</b></div>
      <div class="csv-friend-list">${p.members.map((m) => `
        <label class="csv-friend-row"><input type="checkbox" data-csv-default-participant="${esc(m.id)}" ${(s.defaultParticipantIds || p.members.map((x) => x.id)).includes(m.id) ? 'checked' : ''}>
        <span><b>${esc(m.name)}</b></span></label>`).join('')}</div>
      <label for="csv-default-split-type">Split type (default)</label>
      <select id="csv-default-split-type" class="csv-select">
        <option value="equal" ${s.defaultSplitType === 'equal' ? 'selected' : ''}>Equal</option>
        <option value="shares" ${s.defaultSplitType === 'shares' ? 'selected' : ''}>Shares (1 share each)</option>
        <option value="percent" ${s.defaultSplitType === 'percent' ? 'selected' : ''}>Percent (equal percent)</option>
      </select>
    </div>` : ''}` : ''}` : '';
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
      ${p.already_imported ? '<p class="csv-alert">This exact file was already imported into this list. Saving again will not duplicate it.</p>' : ''}
      ${[...new Set([...(s.pdfWarnings || []), ...(p.warnings || [])])]
        .slice(0, 4).map((w) => `<p class="csv-alert">${esc(w)}</p>`).join('')}
      ${p.pdf_check && !p.pdf_check.ok ? p.pdf_check.mismatches.map((m) => `<p class="csv-alert">${esc(m.label)}: PDF says ${rs(m.expected_paise)}, parsed ${rs(m.actual_paise)}. Saving is blocked.</p>`).join('') : ''}
      ${p.unresolved_used_names.length ? `<p class="csv-alert">Match these members before saving: ${esc(p.unresolved_used_names.join(', '))}</p>` : ''}
      <div class="csv-balance-head"><b>Member balances after import</b><small>Positive means the member should receive money.</small></div>
      ${p.balances_after.map((b) => `<div class="csv-balance-row"><span>${esc(b.name)}</span><b class="${b.net_paise < 0 ? 'csv-negative' : ''}">${csvSigned(b.net_paise)}</b><small>${b.change_paise ? `change ${csvSigned(b.change_paise)}` : 'no change'}</small></div>`).join('')}
      ${s.saving ? '<p class="csv-alert">Saving the actual file entries once… Preview sample is hidden and is not saved separately.</p>' : ''}
      ${!s.saving && p.sample.length ? `<div class="csv-balance-head"><b>Sample entries</b><small>Preview only — not saved separately</small></div>
        ${p.sample.map((row) => `<div class="csv-sample-row"><span><b>${esc(row.description)}</b><small>${esc(row.date)} · ${esc(row.type)} · Paid by ${esc(row.paid_by || '—')} · ${esc(row.participants.join(', '))}</small></span><b>${rs(row.amount_paise)}</b></div>`).join('')}` : ''}
      ${!s.saving && p.issues.length ? `<div class="csv-balance-head"><b>Duplicates, skipped rows and corrections</b></div>
        ${p.issues.map((issue) => `<div class="csv-issue-row"><span class="csv-issue-kind">${esc(issue.severity)}</span><span><b>Row ${issue.row}${issue.description ? ` · ${esc(issue.description)}` : ''}</b><small>${esc(issue.reason)}</small></span></div>`).join('')}` : ''}
      <button type="button" class="btn csv-confirm" id="csv-confirm" ${p.can_save && !s.busy ? '' : 'disabled'}>
        ${s.saving ? 'Saving entries…' : `Confirm import · ${p.ready_count} ${p.ready_count === 1 ? 'row' : 'rows'}`}
      </button>
      <p class="muted">Nothing is saved until you tap Confirm import. Duplicate and skipped rows are not saved.</p>
    </div>` : '';
  const successHtml = s.success ? `
    <div class="card account-sub-card csv-success">
      <b>${s.success.completed ? 'All done' : s.success.deduped ? 'Already imported' : 'Import complete'}</b>
      <p>${s.success.completed ? 'Entries checked and kept. Undo and the recent-import row are gone.' : esc(s.success.message || `${s.success.imported_count} imported · ${s.success.duplicate_count} duplicates skipped · ${s.success.skipped_count} rows skipped.`)}</p>
      <div class="csv-success-actions${!s.success.deduped && !s.success.completed ? ' csv-success-actions-3' : ''}">
        <button type="button" class="btn" id="csv-open-list" data-list-id="${esc(s.success.list_id)}">Open list</button>
        ${s.success.deduped || s.success.completed ? '' : `<button type="button" class="btn secondary" id="csv-undo-success" data-batch-id="${esc(s.success.batch_id)}">Undo import</button>
        <button type="button" class="btn secondary" id="csv-complete-success" data-batch-id="${esc(s.success.batch_id)}">Complete</button>`}
      </div>
      ${s.success.completed ? '' : '<p class="muted">Checked all entries? Tap Complete — Undo and the recent-import row will disappear forever. Undo works only while imported entries have not been edited or deleted.</p>'}
    </div>` : '';
  const batchesHtml = s.batches?.length ? `
    <div class="datehead">Recent imports</div>
    <div class="card account-sub-card">
      ${s.batches.map((b) => `<div class="csv-batch-row">
        <span><b>${esc(b.file_name)}</b><small>${esc(b.list_name)} · ${b.imported_count} imported · ${new Date(b.created_at).toLocaleDateString('en-IN')}</small></span>
        ${b.undone_at ? '<span class="account-pill">Undone</span>'
          : `<span class="csv-batch-actions"><button type="button" class="chipbtn" data-csv-undo="${esc(b.id)}">Undo</button><button type="button" class="chipbtn" data-csv-complete="${esc(b.id)}">Complete</button></span>`}
      </div>`).join('')}
    </div>` : '';
  return `
    <div class="card account-sub-card">
      <div class="account-info-row">
        <span class="account-row-main"><b>Import split entries from CSV or PDF</b>
        <small>Upload a CSV or PDF, check the preview, then confirm.</small></span>
      </div>
      <a class="btn secondary csv-sample-btn" href="/SabkaSplit-CSV-Import-Sample.csv" download="SabkaSplit-CSV-Import-Sample.csv">Download sample Split CSV</a>
      <p class="muted">INR only · CSV max 1 MB / 500 rows · PDF is read on your phone; scanned PDFs are not imported.</p>
    </div>
    <div class="datehead">1 · Choose list</div>
    <div class="card account-sub-card">${targetHtml}</div>
    <div class="datehead">2 · Upload CSV or PDF</div>
    <div class="card account-sub-card">
      <label for="csv-file">CSV or PDF file</label>
      <input id="csv-file" type="file" accept=".csv,.pdf,text/csv,application/pdf,text/plain,application/octet-stream">
      ${s.fileName ? `<p class="muted">Selected: <b>${esc(s.fileName)}</b></p>` : ''}
      <button type="button" class="btn secondary csv-preview-btn" id="csv-preview" ${s.csvText && !s.busy ? '' : 'disabled'}>
        ${s.busy ? esc(s.progress || 'Checking file…') : 'Preview import'}
      </button>
      ${s.error ? `<p class="csv-alert" role="alert">${esc(s.error)}</p>` : ''}
    </div>
    ${successHtml}${mappingHtml}${previewHtml}${batchesHtml}`;
}
function bindCsvImport() {
  if (state.accountView === 'import-cashbook') { bindCashCsvImport(); return; }
  if (state.accountView !== 'import-split') return;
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
    s.pdfSummary = null; s.pdfWarnings = []; s.defaultsTried = false; s.previewError = null;
    s.fileName = chosen.name; s.csvText = '';
    s.busy = true; s.progress = 'Checking file…'; render();
    try {
      const kind = await detectImportFileKind(chosen);
      if (!kind) throw new Error('Choose one CSV or PDF file only.');
      if (kind === 'csv' && chosen.size > 1_000_000) {
        throw new Error('CSV file is too large. Import a file up to 1 MB and 500 rows at a time.');
      }
      if (kind === 'pdf' && chosen.size > 20_000_000) {
        throw new Error('PDF file is too large. Import a PDF up to 20 MB at a time.');
      }
      s.source = kind;
      if (kind === 'pdf') {
        const parsed = await parseSplitPdfFile(chosen, (page, total) => {
          s.progress = `Reading PDF page ${page} of ${total}…`; render();
        });
        s.csvText = parsed.csvText;
        s.pdfSummary = parsed.summary;
        s.pdfWarnings = parsed.warnings || [];
      } else {
        s.csvText = sanitizeImportText(await chosen.text());
      }
    } catch (e) {
      s.csvText = '';
      s.error = e.message || 'Could not read this file.';
      s.busy = false; s.progress = ''; render(); return;
    }
    s.busy = false; s.progress = '';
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
  const defaultPayer = document.getElementById('csv-default-payer');
  if (defaultPayer) defaultPayer.onchange = () => {
    s.defaultPayerId = defaultPayer.value; previewCsvImport();
  };
  document.querySelectorAll('[data-csv-default-participant]').forEach((box) => {
    box.onchange = () => {
      const current = s.defaultParticipantIds
        || (s.preview?.members || []).map((m) => m.id);
      s.defaultParticipantIds = box.checked
        ? [...new Set([...current, box.dataset.csvDefaultParticipant])]
        : current.filter((id) => id !== box.dataset.csvDefaultParticipant);
      previewCsvImport();
    };
  });
  const defaultSplitType = document.getElementById('csv-default-split-type');
  if (defaultSplitType) defaultSplitType.onchange = () => {
    s.defaultSplitType = defaultSplitType.value; previewCsvImport();
  };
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
  const completeSuccess = document.getElementById('csv-complete-success');
  if (completeSuccess) completeSuccess.onclick = () => completeCsvImport(completeSuccess.dataset.batchId, completeSuccess, s);
  document.querySelectorAll('[data-csv-complete]').forEach((btn) => {
    btn.onclick = () => completeCsvImport(btn.dataset.csvComplete, btn, s);
  });
}

// ---------- Import Cashbook Data (CSV + PDF statement, alag page) ----------
const CASH_CSV_FIELD_LABELS = {
  ignore: 'Ignore column', date: 'Date', time: 'Time', type: 'Type (IN / OUT)',
  note: 'Note / Description', category: 'Category', amount: 'Amount',
  cash_in: 'Cash In amount', cash_out: 'Cash Out amount',
  mode: 'Payment mode (Cash / Online)', currency: 'Currency',
  balance: 'Balance (check only)',
};
function cashCsvImportState() {
  if (!state.cashCsvImport) {
    state.cashCsvImport = {
      mode: 'existing', bookId: '', newName: '', opening: '', friendIds: [],
      fileName: '', csvText: '', source: 'csv', pdfSummary: null,
      pdfWarnings: [], usePdfOpening: true, preview: null, previewError: null,
      openingAction: null,
      columnMapping: null, busy: false, saving: false, progress: '', error: '', success: null,
      batches: null, batchesLoading: false, booksLoaded: false, defaultMode: 'cash',
    };
  }
  const s = state.cashCsvImport;
  const books = state.cashbooks || [];
  if (s.booksLoaded && s.mode === 'existing' && !books.some((b) => b.id === s.bookId)) {
    s.bookId = books[0]?.id || '';
    if (!s.bookId) s.mode = 'new';
  }
  return s;
}
function cashCsvTarget(s) {
  if (s.mode === 'existing') return { mode: 'existing', list_id: s.bookId };
  const fileOpening = Number.isInteger(s.pdfSummary?.opening_balance_paise)
    ? s.pdfSummary.opening_balance_paise
    : s.preview?.opening_choice?.file_opening_paise;
  const openingPaise = s.usePdfOpening && Number.isInteger(fileOpening)
    ? fileOpening
    : Math.round((parseFloat(String(s.opening).replaceAll(',', '')) || 0) * 100);
  return { mode: 'new', name: s.newName.trim(),
    opening_balance_paise: openingPaise, friend_ids: s.friendIds };
}
async function loadCashCsvImportExtras() {
  const s = cashCsvImportState();
  if (!state.friends) loadFriends().then(() => {
    if (state.accountView === 'import-cashbook') render();
  }).catch(() => {});
  if (!s.booksLoaded) {
    s.booksLoaded = true;
    try {
      const data = await api(`/api/cashbooks?today=${cashToday()}`, { fresh: true });
      state.cashbooks = data.cashbooks || [];
      if (!s.bookId && state.cashbooks.length) s.bookId = state.cashbooks[0].id;
      if (!state.cashbooks.length && s.mode === 'existing') s.mode = 'new';
    } catch { /* picker empty state dikhayega */ }
    if (state.accountView === 'import-cashbook') render();
  }
  if (s.batches !== null || s.batchesLoading) return;
  s.batchesLoading = true;
  try {
    const data = await api('/api/import/csv/batches?kind=cashbook');
    s.batches = data.batches || [];
  } catch { s.batches = []; }
  s.batchesLoading = false;
  if (state.accountView === 'import-cashbook') render();
}
async function previewCashCsvImport() {
  const s = cashCsvImportState();
  if (!s.csvText || s.busy) return;
  if (s.mode === 'existing' && !s.bookId) { s.error = 'Choose a cashbook first.'; render(); return; }
  if (s.mode === 'new' && s.newName.trim().length < 2) {
    s.error = 'Enter a name for the new cashbook, then preview again.'; render(); return;
  }
  s.busy = true; s.error = ''; s.success = null; render();
  try {
    const data = await api('/api/import/cashbook-csv/preview', {
      method: 'POST', timeoutMs: 120000, body: {
        file_name: s.fileName, csv_text: s.csvText, source: s.source,
        pdf_summary: s.source === 'pdf' ? s.pdfSummary : undefined,
        target: cashCsvTarget(s), column_mapping: s.columnMapping,
        default_mode: s.defaultMode || 'cash',
        opening_action: s.openingAction || undefined,
      } });
    s.preview = data.preview;
    s.previewError = null;
    s.columnMapping = data.preview.mapping;
    if (!s.openingAction && data.preview.opening_choice?.selected_action) {
      s.openingAction = data.preview.opening_choice.selected_action;
    }
  } catch (e) {
    s.preview = null;
    s.previewError = e.data?.preview || null;
    if (s.previewError?.mapping) s.columnMapping = s.previewError.mapping;
    s.error = e.message || 'Could not preview this file.';
  }
  s.busy = false;
  if (state.accountView === 'import-cashbook') render();
}
async function saveCashCsvImport(btn) {
  const s = cashCsvImportState();
  if (!s.preview?.can_save || s.busy) return;
  const restore = setButtonBusy(btn, 'Importing…');
  if (!restore) return;
  s.busy = true; s.saving = true; s.error = ''; render();
  try {
    const data = await api('/api/import/cashbook-csv', {
      method: 'POST', timeoutMs: 180000, body: {
        confirm: true, file_name: s.fileName, csv_text: s.csvText,
        source: s.source,
        pdf_summary: s.source === 'pdf' ? s.pdfSummary : undefined,
        target: cashCsvTarget(s), column_mapping: s.columnMapping,
        default_mode: s.defaultMode || 'cash',
        opening_action: s.openingAction || undefined,
      } });
    s.success = data;
    s.preview = null;
    s.batches = null;
    state.cashbooks = null; state.cashbook = null; state.cashReport = null;
    toast(data.deduped ? 'Already imported — nothing saved again' : 'Cashbook import complete');
  } catch (e) {
    s.error = e.message
      || 'Import did not finish. Upload the same file again to resume safely.';
    s.batches = null;
  }
  s.busy = false; s.saving = false;
  restore();
  render();
  loadCashCsvImportExtras();
}
async function undoCashCsvImport(batchId, btn) {
  const s = cashCsvImportState();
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
    state.cashbooks = null; state.cashbook = null; state.cashReport = null;
    toast('Cashbook import undone');
  } catch (e) {
    s.error = e.message || 'Could not undo this import.';
  }
  s.busy = false;
  restore();
  render();
  loadCashCsvImportExtras();
}
function cashCsvImportHtml() {
  const s = cashCsvImportState();
  const friends = state.friends?.friends || [];
  const books = state.cashbooks || [];
  const p = s.preview;
  const targetHtml = `
    <div class="seg csv-target-seg" role="group" aria-label="Import destination">
      <button type="button" data-cash-csv-mode="existing" class="${s.mode === 'existing' ? 'on' : ''}" aria-pressed="${s.mode === 'existing'}" ${books.length ? '' : 'disabled'}>Existing cashbook</button>
      <button type="button" data-cash-csv-mode="new" class="${s.mode === 'new' ? 'on' : ''}" aria-pressed="${s.mode === 'new'}">New cashbook</button>
    </div>
    ${s.mode === 'existing' ? `
      <label for="cash-csv-book">Cashbook</label>
      <select id="cash-csv-book" class="csv-select">
        ${books.map((b) => `<option value="${esc(b.id)}" ${b.id === s.bookId ? 'selected' : ''}>📒 ${esc(b.name)}</option>`).join('')}
      </select>
      <p class="muted">Entries will be added to this cashbook. Opening balance changes only if you choose it in the preview for an empty cashbook.</p>`
    : `
      <label for="cash-csv-new-name">New cashbook name</label>
      <input id="cash-csv-new-name" value="${esc(s.newName)}" maxlength="80" placeholder="e.g. Shop cashbook imported">
      ${Number.isInteger(s.pdfSummary?.opening_balance_paise)
          || Number.isInteger(s.preview?.opening_choice?.file_opening_paise) ? `
      <label class="csv-friend-row"><input type="checkbox" id="cash-csv-use-pdf-opening" ${s.usePdfOpening ? 'checked' : ''}>
        <span><b>Use file starting balance as opening balance</b>
        <small>${csvSigned(Number.isInteger(s.pdfSummary?.opening_balance_paise)
          ? s.pdfSummary.opening_balance_paise
          : s.preview.opening_choice.file_opening_paise)} before the file period · Total Balance = ${esc(s.pdfSummary?.balance_formula_label || s.preview.opening_choice.balance_formula_label || 'Cash + Online')}</small></span></label>` : ''}
      ${s.usePdfOpening && (Number.isInteger(s.pdfSummary?.opening_balance_paise)
          || Number.isInteger(s.preview?.opening_choice?.file_opening_paise)) ? ''
        : `<label for="cash-csv-opening">Opening balance (₹)</label>
      <input id="cash-csv-opening" inputmode="decimal" value="${esc(s.opening)}" placeholder="0">`}
      <div class="csv-friend-head"><b>Add friends to this cashbook</b><small>Optional. Imported entries will show you as the person who added them.</small></div>
      ${friends.length ? `<div class="csv-friend-list">${friends.map((f) => `
        <label class="csv-friend-row"><input type="checkbox" data-cash-csv-friend="${esc(f.id)}" ${s.friendIds.includes(f.id) ? 'checked' : ''}>
        <span><b>${esc(f.name)}</b><small>@${esc(f.username || '')}</small></span></label>`).join('')}</div>`
      : '<p class="muted">No friends yet. You can import into your own cashbook and invite people later.</p>'}
      <p class="muted">The cashbook is created only when you confirm the import.</p>`}`;
  const mp = p || s.previewError;
  const exactStatement = s.source === 'pdf'
    && Number.isInteger(s.pdfSummary?.entry_count);
  const mappingNeedsCheck = Boolean(s.previewError
    || p?.mapping_meta?.confidence === 'review');
  const mappingHtml = mp && !exactStatement && !s.saving ? `
    <details class="csv-mapping-details" ${mappingNeedsCheck ? 'open' : ''}>
    <summary>Column mapping ${mappingNeedsCheck
      ? '— please check' : '— matched automatically'}</summary>
    <div class="card account-sub-card">
      <p class="muted">${mappingNeedsCheck
        ? 'Some columns could not be matched confidently. Choose the correct columns and the preview will refresh.'
        : 'SabkaSplit matched these columns automatically, including the Balance column check. Open this only if a column looks wrong.'}</p>
      ${mp.headers.map((header, i) => `
        <div class="csv-map-row">
          <span><b>${esc(header)}</b><small>CSV column ${i + 1}</small></span>
          <select class="csv-select" data-cash-csv-column="${i}" aria-label="Mapping for ${esc(header)}">
            ${Object.entries(CASH_CSV_FIELD_LABELS).map(([value, label]) =>
              `<option value="${value}" ${mp.mapping[i] === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>`).join('')}
    </div></details>` : '';
  const pdfCheckHtml = p?.pdf_check ? `
      <div class="csv-balance-head"><b>PDF totals check</b>
      <small>${p.pdf_check.ok
        ? 'Parsed entries match the PDF summary totals exactly.'
        : 'Parsed entries do not match the PDF summary, so saving is blocked.'}</small></div>
      ${p.pdf_check.mismatches.map((m) => `<p class="csv-alert">${esc(m.label)}: PDF says ${m.count ? m.expected_paise : rs(m.expected_paise)}, parsed ${m.count ? m.actual_paise : rs(m.actual_paise)}.</p>`).join('')}
      ${p.pdf_check.warnings.map((w) => `<p class="csv-alert">${esc(w)}</p>`).join('')}` : '';
  const previewHtml = p ? `
    <div class="datehead">Preview before saving</div>
    <div class="card account-sub-card csv-preview-card">
      <div class="csv-preview-head"><b>${esc(p.file_name)}</b><span class="account-pill">${esc(p.format)}</span></div>
      <div class="csv-stats">
        <span><b>${p.row_count}</b><small>${s.source === 'pdf' ? 'PDF entries' : 'CSV rows'}</small></span>
        <span><b>${p.ready_count}</b><small>Ready</small></span>
        <span><b>${p.duplicate_count}</b><small>Duplicates</small></span>
        <span><b>${p.skipped_count}</b><small>Skipped</small></span>
      </div>
      <div class="csv-preview-lines">
        <span>Dates</span><b>${p.date_from ? `${esc(p.date_from)} to ${esc(p.date_to)}` : '—'}</b>
        <span>Total IN</span><b>${rs(p.total_in_paise)}</b>
        <span>Total OUT</span><b>${rs(p.total_out_paise)}</b>
        <span>Net</span><b>${csvSigned(p.net_paise)}</b>
        <span>Cash IN / OUT</span><b>${rs(p.cash_in_paise)} / ${rs(p.cash_out_paise)}</b>
        <span>Online IN / OUT</span><b>${rs(p.online_in_paise)} / ${rs(p.online_out_paise)}</b>
        <span>Total balance before import</span><b>${csvSigned(p.balance_before_paise)}</b>
        <span>Total balance after import</span><b>${csvSigned(p.balance_after_paise)}</b>
        <span>Cash before → after</span><b>${csvSigned(p.cash_before_paise)} → ${csvSigned(p.cash_after_paise)}</b>
        <span>Online before → after</span><b>${csvSigned(p.online_before_paise)} → ${csvSigned(p.online_after_paise)}</b>
      </div>
      ${p.opening_choice ? `<div class="csv-balance-head"><b>Opening balance check</b>
        <small>File opening ${csvSigned(p.opening_choice.file_opening_paise)} · Total Balance = ${esc(p.opening_choice.balance_formula_label)}${Number.isInteger(p.opening_choice.file_closing_paise) ? ` · File closing ${csvSigned(p.opening_choice.file_closing_paise)}` : ''}${p.opening_choice.row_count ? ` · Matched ${p.opening_choice.matched_rows}/${p.opening_choice.row_count}` : ''}</small></div>
        ${p.opening_choice.can_set_opening ? `
        <label class="csv-friend-row"><input type="radio" name="cash-opening-action" data-cash-opening-action="set_file" ${p.opening_choice.selected_action === 'set_file' ? 'checked' : ''}>
          <span><b>Set opening to file opening</b><small>Recommended for this empty cashbook. Undo will restore the previous opening.</small></span></label>
        <label class="csv-friend-row"><input type="radio" name="cash-opening-action" data-cash-opening-action="keep" ${p.opening_choice.selected_action === 'keep' ? 'checked' : ''}>
          <span><b>Import entries only</b><small>Keep current opening ${csvSigned(p.opening_choice.current_opening_paise)}.</small></span></label>` : ''}` : ''}
      ${[...new Set([...(s.pdfWarnings || []), ...(p.warnings || [])])]
        .slice(0, 4).map((w) => `<p class="csv-alert">${esc(w)}</p>`).join('')}
      ${pdfCheckHtml}
      ${p.already_imported ? '<p class="csv-alert">This exact file was already imported into this cashbook. Saving again will not duplicate it.</p>' : ''}
      ${p.resume_import ? '<p class="csv-alert">A previous import of this file did not finish. Confirming will resume it safely without duplicates.</p>' : ''}
      ${s.saving ? '<p class="csv-alert">Saving the actual file entries once… Preview sample is hidden and is not saved separately.</p>' : ''}
      ${!s.saving && p.sample.length ? `<div class="csv-balance-head"><b>Sample entries</b><small>Preview only — not saved separately</small></div>
        ${p.sample.map((row) => `<div class="csv-sample-row"><span><b>${esc(row.note || (row.type === 'in' ? 'Cash in' : 'Cash out'))}</b><small>${esc(row.date)} · ${row.type.toUpperCase()} · ${esc(row.mode)}</small></span><b>${rs(row.amount_paise)}</b></div>`).join('')}` : ''}
      ${!s.saving && p.issues.length ? `<div class="csv-balance-head"><b>Duplicates, skipped rows and corrections</b></div>
        ${p.issues.map((issue) => `<div class="csv-issue-row"><span class="csv-issue-kind">${esc(issue.severity)}</span><span><b>Row ${issue.row}${issue.description ? ` · ${esc(issue.description)}` : ''}</b><small>${esc(issue.reason)}</small></span></div>`).join('')}` : ''}
      <button type="button" class="btn csv-confirm" id="cash-csv-confirm" ${p.can_save && !s.busy ? '' : 'disabled'}>
        ${s.saving ? 'Saving entries…' : `Confirm import · ${p.ready_count} ${p.ready_count === 1 ? 'entry' : 'entries'}`}
      </button>
      <p class="muted">Nothing is saved until you tap Confirm import. Duplicate and skipped rows are not saved. You can undo the whole import afterwards while entries are untouched.</p>
    </div>` : '';
  const successHtml = s.success ? `
    <div class="card account-sub-card csv-success">
      <b>${s.success.completed ? 'All done' : s.success.deduped ? 'Already imported' : 'Import complete'}</b>
      <p>${s.success.completed ? 'Entries checked and kept. Undo and the recent-import row are gone.' : esc(s.success.message || `${s.success.imported_count} imported · ${s.success.duplicate_count} duplicates skipped · ${s.success.skipped_count} rows skipped.`)}</p>
      <div class="csv-success-actions${!s.success.deduped && !s.success.completed ? ' csv-success-actions-3' : ''}">
        <button type="button" class="btn" id="cash-csv-open-book" data-book-id="${esc(s.success.book_id || s.success.list_id)}">Open cashbook</button>
        ${s.success.deduped || s.success.completed ? '' : `<button type="button" class="btn secondary" id="cash-csv-undo-success" data-batch-id="${esc(s.success.batch_id)}">Undo import</button>
        <button type="button" class="btn secondary" id="cash-csv-complete-success" data-batch-id="${esc(s.success.batch_id)}">Complete</button>`}
      </div>
      ${s.success.completed ? '' : '<p class="muted">Checked all entries? Tap Complete — Undo and the recent-import row will disappear forever. Undo works only while imported entries have not been edited or deleted.</p>'}
    </div>` : '';
  const batchesHtml = s.batches?.length ? `
    <div class="datehead">Recent cashbook imports</div>
    <div class="card account-sub-card">
      ${s.batches.map((b) => `<div class="csv-batch-row">
        <span><b>${esc(b.file_name)}</b><small>${esc(b.list_name)} · ${b.imported_count} imported · ${new Date(b.created_at).toLocaleDateString('en-IN')}${b.status === 'importing' && !b.undone_at ? ' · Incomplete — upload the same file again to resume' : ''}</small></span>
        ${b.undone_at ? '<span class="account-pill">Undone</span>'
          : `<span class="csv-batch-actions"><button type="button" class="chipbtn" data-cash-csv-undo="${esc(b.id)}">Undo</button><button type="button" class="chipbtn" data-cash-csv-complete="${esc(b.id)}">Complete</button></span>`}
      </div>`).join('')}
    </div>` : '';
  return `
    <div class="card account-sub-card">
      <div class="account-info-row">
        <span class="account-row-main"><b>Import cashbook entries from CSV or PDF</b>
        <small>Upload a CSV or PDF, check the preview, then confirm.</small></span>
      </div>
      <a class="btn secondary csv-sample-btn" href="/SabkaSplit-Cashbook-CSV-Import-Sample.csv" download="SabkaSplit-Cashbook-CSV-Import-Sample.csv">Download sample Cashbook CSV</a>
      <p class="muted">INR only · CSV max 5 MB / 10,000 rows · PDF is read on your phone; scanned PDFs are not imported.</p>
      <label for="cash-csv-default-mode">If payment mode is missing, treat entries as</label>
      <select id="cash-csv-default-mode" class="csv-select">
        <option value="cash" ${s.defaultMode !== 'online' ? 'selected' : ''}>Cash</option>
        <option value="online" ${s.defaultMode === 'online' ? 'selected' : ''}>Online</option>
      </select>
    </div>
    <div class="datehead">1 · Choose cashbook</div>
    <div class="card account-sub-card">${targetHtml}</div>
    <div class="datehead">2 · Upload CSV or PDF</div>
    <div class="card account-sub-card">
      <label for="cash-csv-file">CSV or PDF file</label>
      <input id="cash-csv-file" type="file" accept=".csv,.pdf,text/csv,application/pdf,text/plain,application/octet-stream">
      ${s.fileName ? `<p class="muted">Selected: <b>${esc(s.fileName)}</b></p>` : ''}
      <button type="button" class="btn secondary csv-preview-btn" id="cash-csv-preview" ${s.csvText && !s.busy ? '' : 'disabled'}>
        ${s.busy ? esc(s.progress || 'Checking file…') : 'Preview import'}
      </button>
      ${s.error ? `<p class="csv-alert" role="alert">${esc(s.error)}</p>` : ''}
    </div>
    ${successHtml}${mappingHtml}${previewHtml}${batchesHtml}`;
}
function bindCashCsvImport() {
  const s = cashCsvImportState();
  loadCashCsvImportExtras();
  const refresh = () => { s.preview = null; s.previewError = null; s.success = null; s.columnMapping = null; s.openingAction = null;
    if (s.csvText) previewCashCsvImport(); else render(); };
  document.querySelectorAll('[data-cash-csv-mode]').forEach((btn) => {
    btn.onclick = () => { s.mode = btn.dataset.cashCsvMode; refresh(); };
  });
  const book = document.getElementById('cash-csv-book');
  if (book) book.onchange = () => { s.bookId = book.value; refresh(); };
  const newName = document.getElementById('cash-csv-new-name');
  if (newName) newName.onchange = () => { s.newName = newName.value; if (s.csvText) previewCashCsvImport(); };
  const opening = document.getElementById('cash-csv-opening');
  if (opening) opening.onchange = () => { s.opening = opening.value; if (s.csvText) previewCashCsvImport(); };
  const usePdfOpening = document.getElementById('cash-csv-use-pdf-opening');
  if (usePdfOpening) usePdfOpening.onchange = () => {
    s.usePdfOpening = usePdfOpening.checked; render();
    if (s.csvText) previewCashCsvImport();
  };
  const defaultMode = document.getElementById('cash-csv-default-mode');
  if (defaultMode) defaultMode.onchange = () => {
    s.defaultMode = defaultMode.value;
    if (s.csvText && s.source === 'csv') previewCashCsvImport();
  };
  document.querySelectorAll('[data-cash-csv-friend]').forEach((box) => {
    box.onchange = () => {
      s.friendIds = box.checked
        ? [...new Set([...s.friendIds, box.dataset.cashCsvFriend])]
        : s.friendIds.filter((id) => id !== box.dataset.cashCsvFriend);
      refresh();
    };
  });
  const file = document.getElementById('cash-csv-file');
  if (file) file.onchange = async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    s.error = ''; s.success = null; s.preview = null;
    s.columnMapping = null; s.pdfSummary = null; s.pdfWarnings = []; s.previewError = null; s.openingAction = null;
    s.fileName = chosen.name; s.csvText = '';
    s.busy = true; s.progress = 'Checking file…'; render();
    try {
      const kind = await detectImportFileKind(chosen);
      if (!kind) throw new Error('Choose one CSV or PDF file only.');
      if (kind === 'csv' && chosen.size > 5_000_000) {
        throw new Error('CSV file is too large. Import a file up to 5 MB and 10,000 rows at a time.');
      }
      if (kind === 'pdf' && chosen.size > 20_000_000) {
        throw new Error('PDF file is too large. Import a PDF up to 20 MB at a time.');
      }
      s.source = kind;
      if (kind === 'pdf') {
        const parsed = await parseCashbookPdfFile(chosen, (page, total) => {
          s.progress = `Reading PDF page ${page} of ${total}…`; render();
        });
        s.csvText = parsed.csvText;
        s.pdfSummary = parsed.summary;
        s.pdfWarnings = parsed.warnings || [];
        if (parsed.summary?.suggested_default_mode) {
          s.defaultMode = parsed.summary.suggested_default_mode;
        }
        if (s.mode === 'new' && !s.newName && parsed.summary?.book_name) {
          s.newName = parsed.summary.book_name;
        }
      } else {
        s.csvText = sanitizeImportText(await chosen.text());
      }
    } catch (e) {
      s.csvText = '';
      s.error = e.message || 'Could not read this file.';
      s.busy = false; s.progress = ''; render(); return;
    }
    s.busy = false; s.progress = '';
    render();
    previewCashCsvImport();
  };
  const previewBtn = document.getElementById('cash-csv-preview');
  if (previewBtn) previewBtn.onclick = previewCashCsvImport;
  document.querySelectorAll('[data-cash-csv-column]').forEach((select) => {
    select.onchange = () => {
      s.columnMapping = { ...(s.columnMapping || {}), [select.dataset.cashCsvColumn]: select.value };
      previewCashCsvImport();
    };
  });
  document.querySelectorAll('[data-cash-opening-action]').forEach((radio) => {
    radio.onchange = () => {
      s.openingAction = radio.dataset.cashOpeningAction;
      previewCashCsvImport();
    };
  });
  const confirmBtn = document.getElementById('cash-csv-confirm');
  if (confirmBtn) confirmBtn.onclick = () => saveCashCsvImport(confirmBtn);
  const openBtn = document.getElementById('cash-csv-open-book');
  if (openBtn) openBtn.onclick = async () => {
    try {
      state.openCashbookId = openBtn.dataset.bookId;
      state.tab = 'cashbook'; state.accountView = '';
      state.cashbookView = 'home'; state.cashSearch = ''; state.cashDateFilter = '';
      state.cashReport = null; state.cashReportDay = '';
      await loadCashbooks(true);
      render();
    } catch (e) { toast(e.message || 'Could not open the cashbook'); }
  };
  const undoSuccess = document.getElementById('cash-csv-undo-success');
  if (undoSuccess) undoSuccess.onclick = () => undoCashCsvImport(undoSuccess.dataset.batchId, undoSuccess);
  document.querySelectorAll('[data-cash-csv-undo]').forEach((btn) => {
    btn.onclick = () => undoCashCsvImport(btn.dataset.cashCsvUndo, btn);
  });
  const completeSuccess = document.getElementById('cash-csv-complete-success');
  if (completeSuccess) completeSuccess.onclick = () => completeCsvImport(completeSuccess.dataset.batchId, completeSuccess, s);
  document.querySelectorAll('[data-cash-csv-complete]').forEach((btn) => {
    btn.onclick = () => completeCsvImport(btn.dataset.cashCsvComplete, btn, s);
  });
}
