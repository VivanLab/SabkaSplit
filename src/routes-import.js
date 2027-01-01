// Import API (Settings -> Import Split Data / Import Cashbook Data).
// Preview and save both parse and validate on the server; save is
// idempotent by file hash + per-row hash. PDF browser me padha jata hai,
// server sirf converted rows + printed totals validate karta hai.
import { INVITE_TTL_MS, bad, json, now, randomToken, rateLimit, sha256Hex, uid } from './core.js';
import { computeBalances } from './money.js';
import { listEntries, listMembers, requireMember } from './users.js';
import {
  CASH_CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_BYTES, cashImportSignature,
  entryImportSignature, normalizeCashCsvImport, normalizeCsvImport,
  settlementImportSignature,
} from './csv-import.js';

const cleanFileName = (value) => String(value || 'import.csv')
  .replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160) || 'import.csv';


async function importBatchForAction(env, me, batchId, action) {
  const batch = await env.DB.prepare(
    `SELECT b.*, l.name AS list_name, l.owner_id, l.opening_balance_paise AS current_opening_paise FROM import_batches b
     JOIN lists l ON l.id = b.list_id WHERE b.id = ?`)
    .bind(batchId).first();
  if (!batch) return { error: bad('Import not found', 404) };
  const membership = await requireMember(env, batch.list_id, me.id);
  if (!membership || (batch.user_id !== me.id && batch.owner_id !== me.id)) {
    return { error: bad(`Only the person who imported this file or the list owner can ${action} it`, 403) };
  }
  return { batch };
}

// Complete se pehle exact check: kitni imported rows abhi present hain,
// kitni edited/objected hain, kitni missing/deleted hain. Edited rows
// user ke check karne par Complete ho sakti hain; missing rows block.
async function importCompletionCheck(env, batch) {
  const imported = Number(batch.imported_count || 0);
  let present = 0, edited = 0;
  if ((batch.kind || 'split') === 'cashbook') {
    const row = await env.DB.prepare(
      `SELECT
         SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS present,
         SUM(CASE WHEN deleted_at IS NULL AND (updated_at <> created_at
           OR EXISTS (SELECT 1 FROM cash_entry_photos p WHERE p.entry_id = cash_entries.id))
           THEN 1 ELSE 0 END) AS edited
       FROM cash_entries WHERE import_batch_id = ?`).bind(batch.id).first();
    present = Number(row?.present || 0); edited = Number(row?.edited || 0);
  } else {
    const [entryRow, settlementRow] = await Promise.all([
      env.DB.prepare(
        `SELECT
           SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS present,
           SUM(CASE WHEN deleted_at IS NULL AND updated_at <> created_at THEN 1 ELSE 0 END) AS edited
         FROM entries WHERE import_batch_id = ?`).bind(batch.id).first(),
      env.DB.prepare(
        `SELECT COUNT(*) AS present,
           SUM(CASE WHEN status <> 'confirmed' OR confirmed_at IS NULL
             OR confirmed_at <> created_at OR replaces_settlement_id IS NOT NULL
             OR EXISTS (SELECT 1 FROM settlement_objections o WHERE o.settlement_id = settlements.id)
             OR EXISTS (SELECT 1 FROM settlements corrected
                        WHERE corrected.replaces_settlement_id = settlements.id)
             THEN 1 ELSE 0 END) AS edited
         FROM settlements WHERE import_batch_id = ?`).bind(batch.id).first(),
    ]);
    present = Number(entryRow?.present || 0) + Number(settlementRow?.present || 0);
    edited = Number(entryRow?.edited || 0) + Number(settlementRow?.edited || 0);
  }
  return {
    batch_id: batch.id, kind: batch.kind || 'split',
    file_name: batch.file_name, list_id: batch.list_id,
    list_name: batch.list_name, imported_count: imported,
    present_count: present, edited_count: edited,
    missing_count: Math.max(0, imported - present),
    already_completed: Boolean(batch.completed_at),
    completed_at: batch.completed_at || null,
    undone: Boolean(batch.undone_at),
    incomplete: batch.status === 'importing',
  };
}

async function resolveTarget(env, me, target) {
  if (!target || typeof target !== 'object') return { error: 'Choose a list for this import' };
  if (target.mode === 'existing') {
    const listId = String(target.list_id || '');
    const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first();
    if (!list) return { error: 'List not found', status: 404 };
    if ((list.kind || 'split') !== 'split') return { error: 'CSV import is for split lists, not cash books' };
    const membership = await requireMember(env, listId, me.id);
    if (!membership) return { error: 'You are not a member of this list', status: 403 };
    const members = await listMembers(env, listId, { includeMobile: false });
    return { mode: 'existing', list, membership, members };
  }
  if (target.mode === 'new') {
    const name = String(target.name || '').trim().slice(0, 80);
    if (name.length < 2) return { error: 'Enter a name for the new list' };
    const friendIds = [...new Set((Array.isArray(target.friend_ids) ? target.friend_ids : [])
      .map(String).filter((id) => id && id !== me.id))].slice(0, 50);
    let friends = [];
    if (friendIds.length) {
      const marks = friendIds.map(() => '?').join(',');
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.name, u.username, 'member' AS role FROM users u
         WHERE u.id IN (${marks})
           AND EXISTS (SELECT 1 FROM friendships f WHERE f.status = 'accepted'
             AND ((f.requester_id = ? AND f.addressee_id = u.id)
               OR (f.addressee_id = ? AND f.requester_id = u.id)))
           AND NOT EXISTS (SELECT 1 FROM user_blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
                OR (b.blocker_id = u.id AND b.blocked_id = ?))`)
        .bind(...friendIds, me.id, me.id, me.id, me.id).all();
      friends = results;
      if (friends.length !== friendIds.length) {
        return { error: 'Only accepted friends can be added to the new import list', status: 403 };
      }
    }
    const members = [
      { id: me.id, name: me.name, username: me.username || null, role: 'owner' },
      ...friends,
    ];
    return { mode: 'new', name, members };
  }
  return { error: 'Choose an existing list or create a new list' };
}

async function buildPreview(env, me, body) {
  const fileName = cleanFileName(body.file_name);
  const source = body.source === 'pdf' ? 'pdf' : 'csv';
  // File naam par bharosa nahi: iOS naam/MIME badal sakta hai, browser
  // %PDF magic se source tay karke bhejta hai. Server csv_text ko khud
  // validate karta hai (raw PDF text yahan reject hota hai).
  const csvText = typeof body.csv_text === 'string' ? body.csv_text : '';
  if (!csvText) return { error: 'Choose a CSV or PDF file first' };
  if (new TextEncoder().encode(csvText).length > CSV_IMPORT_MAX_BYTES) {
    return { error: 'CSV file is too large. Import a file up to 1 MB and 500 rows at a time.' };
  }
  const target = await resolveTarget(env, me, body.target);
  if (target.error) return target;
  const fileHash = await sha256Hex(csvText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  let existingSignatures = new Set();
  let existingBalances = new Map(target.members.map((m) => [m.id, 0]));
  let existingBatch = null;
  if (target.mode === 'existing') {
    const [entries, { results: settlements }, batch] = await Promise.all([
      listEntries(env, target.list.id),
      env.DB.prepare(
        "SELECT * FROM settlements WHERE list_id = ? AND status IN ('confirmed', 'disputed', 'cancelled')")
        .bind(target.list.id).all(),
      env.DB.prepare(
        `SELECT * FROM import_batches WHERE list_id = ? AND file_hash = ?
          AND undone_at IS NULL ORDER BY created_at DESC LIMIT 1`)
        .bind(target.list.id, fileHash).first(),
    ]);
    existingBatch = batch || null;
    existingSignatures = new Set([
      ...entries.map(entryImportSignature),
      ...settlements.map(settlementImportSignature),
    ]);
    existingBalances = new Map(computeBalances(
      target.members.map((m) => m.id), entries, settlements)
      .map((b) => [b.member_id, b.net_paise]));
  }
  const preview = normalizeCsvImport({
    csvText,
    columnMapping: body.column_mapping || null,
    memberMapping: body.member_mapping || {},
    members: target.members,
    existingSignatures,
    existingBalances,
    alreadyImported: Boolean(existingBatch),
    defaults: body.defaults && typeof body.defaults === 'object' ? {
      payer_id: String(body.defaults.payer_id || ''),
      participant_ids: Array.isArray(body.defaults.participant_ids)
        ? body.defaults.participant_ids.map(String).slice(0, 50) : [],
      split_type: ['equal', 'shares', 'percent'].includes(body.defaults.split_type)
        ? body.defaults.split_type : 'equal',
    } : null,
  });
  if (preview.error) return { ...preview, status: 400 };
  let pdfCheck = null;
  if (source === 'pdf') {
    const expected = Number.isInteger(body.pdf_summary?.total_amount_paise)
      ? body.pdf_summary.total_amount_paise : null;
    const mismatches = expected !== null && preview.skipped_count === 0
        && expected !== preview.parsed_total_amount_paise
      ? [{ label: 'Grand total', expected_paise: expected,
          actual_paise: preview.parsed_total_amount_paise }] : [];
    pdfCheck = { ok: mismatches.length === 0, mismatches,
      warnings: expected !== null && preview.skipped_count > 0
        ? ['Some rows are skipped, so the PDF grand total check will apply once they are fixed or mapped.'] : [] };
    if (!pdfCheck.ok) preview.can_save = false;
  }
  return { target, fileName, fileHash, existingBatch, preview, source, pdfCheck };
}

const publicPreview = (built) => {
  const { rows, ...preview } = built.preview;
  return {
    ...preview,
    file_name: built.fileName,
    target: built.target.mode === 'existing'
      ? { mode: 'existing', list_id: built.target.list.id, list_name: built.target.list.name }
      : { mode: 'new', list_name: built.target.name },
    existing_batch_id: built.existingBatch?.id || null,
    source: built.source || 'csv',
    pdf_check: built.pdfCheck || null,
  };
};


// ---------- Cashbook CSV import (alag page/flow) ----------
async function acceptedFriends(env, me, friendIds) {
  if (!friendIds.length) return { friends: [] };
  const marks = friendIds.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.username, 'member' AS role FROM users u
     WHERE u.id IN (${marks})
       AND EXISTS (SELECT 1 FROM friendships f WHERE f.status = 'accepted'
         AND ((f.requester_id = ? AND f.addressee_id = u.id)
           OR (f.addressee_id = ? AND f.requester_id = u.id)))
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
            OR (b.blocker_id = u.id AND b.blocked_id = ?))`)
    .bind(...friendIds, me.id, me.id, me.id, me.id).all();
  if (results.length !== friendIds.length) {
    return { error: 'Only accepted friends can be added to the new cashbook', status: 403 };
  }
  return { friends: results };
}

async function resolveCashTarget(env, me, target) {
  if (!target || typeof target !== 'object') return { error: 'Choose a cashbook for this import' };
  if (target.mode === 'existing') {
    const listId = String(target.list_id || target.book_id || '');
    const list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first();
    if (!list) return { error: 'Cashbook not found', status: 404 };
    if ((list.kind || 'split') !== 'cashbook') {
      return { error: 'Cashbook CSV import needs a cashbook, not a split list' };
    }
    const membership = await requireMember(env, listId, me.id);
    if (!membership) return { error: 'You are not a member of this cashbook', status: 403 };
    return { mode: 'existing', list, membership };
  }
  if (target.mode === 'new') {
    const name = String(target.name || '').trim().slice(0, 80);
    if (name.length < 2) return { error: 'Enter a name for the new cashbook' };
    const opening = target.opening_balance_paise ?? 0;
    if (!Number.isInteger(opening) || Math.abs(opening) > 100_000_000_00) {
      return { error: 'Enter a valid opening balance' };
    }
    const friendIds = [...new Set((Array.isArray(target.friend_ids) ? target.friend_ids : [])
      .map(String).filter((id) => id && id !== me.id))].slice(0, 50);
    const { friends, error, status } = await acceptedFriends(env, me, friendIds);
    if (error) return { error, status };
    return { mode: 'new', name, opening_balance_paise: opening, friends };
  }
  return { error: 'Choose an existing cashbook or create a new cashbook' };
}

async function buildCashPreview(env, me, body) {
  const fileName = cleanFileName(body.file_name);
  const source = body.source === 'pdf' ? 'pdf' : 'csv';
  // File naam par bharosa nahi: iOS naam/MIME badal sakta hai, browser
  // %PDF magic se source tay karke bhejta hai. Server csv_text ko khud
  // validate karta hai (raw PDF text yahan reject hota hai).
  const csvText = typeof body.csv_text === 'string' ? body.csv_text : '';
  if (!csvText) return { error: 'Choose a CSV or PDF file first' };
  if (new TextEncoder().encode(csvText).length > CASH_CSV_IMPORT_MAX_BYTES) {
    return { error: 'CSV file is too large. Import a file up to 5 MB and 10,000 rows at a time.' };
  }
  const target = await resolveCashTarget(env, me, body.target);
  if (target.error) return target;
  const fileHash = await sha256Hex(csvText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  let existingBatch = null;
  const signatureCounts = new Map();
  let cashBefore = 0, onlineBefore = 0, existingEntryCount = 0;
  if (target.mode === 'existing') {
    existingBatch = await env.DB.prepare(
      `SELECT * FROM import_batches WHERE list_id = ? AND file_hash = ?
        AND kind = 'cashbook' AND undone_at IS NULL
        ORDER BY created_at DESC LIMIT 1`)
      .bind(target.list.id, fileHash).first() || null;
    const { results } = await env.DB.prepare(
      `SELECT type, amount_paise, mode, note, entry_date, import_batch_id
       FROM cash_entries WHERE list_id = ? AND deleted_at IS NULL`)
      .bind(target.list.id).all();
    cashBefore = Number(target.list.opening_balance_paise || 0);
    for (const e of results) {
      // Resume par is batch ki partial rows preview me dobara ready dikhti
      // hain; save INSERT OR IGNORE se unhe duplicate nahi karega.
      if (existingBatch?.status === 'importing'
          && e.import_batch_id === existingBatch.id) continue;
      existingEntryCount++;
      const sig = cashImportSignature(e);
      signatureCounts.set(sig, (signatureCounts.get(sig) || 0) + 1);
      const signed = e.type === 'in' ? Number(e.amount_paise) : -Number(e.amount_paise);
      if (e.mode === 'online') onlineBefore += signed; else cashBefore += signed;
    }
  } else {
    cashBefore = target.opening_balance_paise;
  }
  const preview = normalizeCashCsvImport({
    csvText,
    columnMapping: body.column_mapping || null,
    existingSignatureCounts: signatureCounts,
    balanceBeforePaise: cashBefore + onlineBefore,
    cashBeforePaise: cashBefore,
    onlineBeforePaise: onlineBefore,
    alreadyImported: existingBatch?.status === 'complete',
    resumeImport: existingBatch?.status === 'importing',
    defaultMode: body.default_mode === 'online' ? 'online' : 'cash',
  });
  if (preview.error) return { ...preview, status: 400 };
  // PDF statement ke printed totals se reconciliation: parsed rows (duplicate
  // samet) summary se match na karein to save block — galat data nahi jayega.
  let pdfCheck = null;
  if (source === 'pdf') {
    const sum = body.pdf_summary && typeof body.pdf_summary === 'object' ? body.pdf_summary : {};
    const int = (v) => Number.isInteger(v) ? v : null;
    const summary = {
      book_name: cleanFileName(sum.book_name || '').slice(0, 80),
      date_from: typeof sum.date_from === 'string' ? sum.date_from : null,
      date_to: typeof sum.date_to === 'string' ? sum.date_to : null,
      entry_count: int(sum.entry_count),
      total_in_paise: int(sum.total_in_paise),
      total_out_paise: int(sum.total_out_paise),
      cash_in_paise: int(sum.cash_in_paise),
      cash_out_paise: int(sum.cash_out_paise),
      online_in_paise: int(sum.online_in_paise),
      online_out_paise: int(sum.online_out_paise),
      opening_balance_paise: int(sum.opening_balance_paise),
      closing_balance_paise: int(sum.closing_balance_paise)
        ?? int(sum.closing_cash_paise),
      closing_cash_paise: int(sum.closing_cash_paise),
      balance_formula: ['cash', 'total', 'online'].includes(sum.balance_formula)
        ? sum.balance_formula : 'cash',
      balance_formula_label: typeof sum.balance_formula_label === 'string'
        ? sum.balance_formula_label.slice(0, 40) : 'Cash only',
      balance_matched_days: int(sum.balance_matched_days),
      balance_day_count: int(sum.balance_day_count),
      balance_offset_discontinuity: sum.balance_offset_discontinuity === true,
    };
    const mismatches = [];
    const check = (label, expected, actual) => {
      if (expected !== null && expected !== actual) {
        mismatches.push({ label, expected_paise: expected, actual_paise: actual });
      }
    };
    check('Total IN', summary.total_in_paise, preview.parsed_total_in_paise);
    check('Total OUT', summary.total_out_paise, preview.parsed_total_out_paise);
    check('Cash IN', summary.cash_in_paise, preview.parsed_cash_in_paise);
    check('Cash OUT', summary.cash_out_paise, preview.parsed_cash_out_paise);
    check('Online IN', summary.online_in_paise, preview.parsed_online_in_paise);
    check('Online OUT', summary.online_out_paise, preview.parsed_online_out_paise);
    if (summary.entry_count !== null && summary.entry_count !== preview.parsed_count) {
      mismatches.push({ label: 'Entry count', expected_paise: summary.entry_count,
        actual_paise: preview.parsed_count, count: true });
    }
    // Total Balance offset discontinuity (PDF khud inconsistent) par
    // closing printed balance se alag hoga; entries/summary totals exact
    // hon to sirf closing check import nahi rokega (ek note preview me hai).
    if (!summary.balance_offset_discontinuity
        && summary.opening_balance_paise !== null
        && summary.closing_balance_paise !== null) {
      const formulaNet = summary.balance_formula === 'total'
        ? preview.parsed_total_in_paise - preview.parsed_total_out_paise
        : summary.balance_formula === 'online'
          ? preview.parsed_online_in_paise - preview.parsed_online_out_paise
          : preview.parsed_cash_in_paise - preview.parsed_cash_out_paise;
      check(`Closing balance (${summary.balance_formula_label})`,
        summary.closing_balance_paise,
        summary.opening_balance_paise + formulaNet);
    }
    if (preview.skipped_count > 0) {
      mismatches.push({ label: 'Skipped rows in PDF', expected_paise: 0,
        actual_paise: preview.skipped_count, count: true });
    }
    pdfCheck = { ok: mismatches.length === 0, mismatches, warnings: [], summary };
    if (!pdfCheck.ok) preview.can_save = false;
  }
  // File/PDF opening ek hi jagah: statement PDF summary ya generic
  // Balance column se inferred opening. Existing book ka opening kabhi
  // chup-chaap nahi badlega; empty book me ek saaf choice milegi.
  const fileCheck = pdfCheck?.summary?.opening_balance_paise !== null
      && pdfCheck?.summary?.opening_balance_paise !== undefined
    ? { opening_balance_paise: pdfCheck.summary.opening_balance_paise,
        closing_balance_paise: pdfCheck.summary.closing_balance_paise,
        balance_formula: pdfCheck.summary.balance_formula,
        balance_formula_label: pdfCheck.summary.balance_formula_label,
        matched_rows: pdfCheck.summary.balance_matched_days,
        row_count: pdfCheck.summary.balance_day_count }
    : preview.file_balance_check || null;
  const currentOpening = target.mode === 'existing'
    ? Number(target.list.opening_balance_paise || 0)
    : target.opening_balance_paise;
  const bookEmpty = target.mode === 'existing' && existingEntryCount === 0;
  const resumeOpeningAlreadySet = existingBatch?.status === 'importing'
    && Number.isInteger(existingBatch.opening_after_paise)
    && currentOpening === existingBatch.opening_after_paise;
  const canSetOpening = Boolean(fileCheck && target.mode === 'existing'
    && (bookEmpty || resumeOpeningAlreadySet));
  const defaultAction = canSetOpening && currentOpening === 0
    && fileCheck.opening_balance_paise !== 0 ? 'set_file' : 'keep';
  const requestedAction = body.opening_action === 'set_file'
    || body.opening_action === 'keep' ? body.opening_action : null;
  const selectedAction = canSetOpening
    ? (requestedAction || defaultAction) : 'keep';
  preview.opening_choice = fileCheck ? {
    file_opening_paise: fileCheck.opening_balance_paise,
    file_closing_paise: fileCheck.closing_balance_paise ?? null,
    balance_formula: fileCheck.balance_formula || 'total',
    balance_formula_label: fileCheck.balance_formula_label || 'Cash + Online',
    matched_rows: fileCheck.matched_rows ?? null,
    row_count: fileCheck.row_count ?? null,
    current_opening_paise: currentOpening,
    book_empty: bookEmpty,
    can_set_opening: canSetOpening,
    default_action: defaultAction,
    selected_action: selectedAction,
  } : null;
  if (selectedAction === 'set_file' && fileCheck
      && !resumeOpeningAlreadySet) {
    const delta = fileCheck.opening_balance_paise - currentOpening;
    preview.balance_before_paise += delta;
    preview.cash_before_paise += delta;
    preview.balance_after_paise += delta;
    preview.cash_after_paise += delta;
  }
  if (fileCheck && target.mode === 'existing'
      && fileCheck.opening_balance_paise !== currentOpening
      && selectedAction !== 'set_file') {
    const warning = bookEmpty
      ? 'File opening balance is different from this empty cashbook. Choose below whether to keep the current opening or set it to the file opening.'
      : 'File opening balance is different, so only the entries will be imported and this cashbook opening will stay unchanged.';
    if (pdfCheck) pdfCheck.warnings.push(warning);
    else preview.warnings = [...(preview.warnings || []), warning];
  }
  return { target, fileName, fileHash, existingBatch, preview, source, pdfCheck };
}

const publicCashPreview = (built) => {
  const { rows, ...preview } = built.preview;
  return {
    ...preview,
    file_name: built.fileName,
    target: built.target.mode === 'existing'
      ? { mode: 'existing', list_id: built.target.list.id,
          book_id: built.target.list.id, list_name: built.target.list.name }
      : { mode: 'new', list_name: built.target.name },
    existing_batch_id: built.existingBatch?.id || null,
    source: built.source || 'csv',
    pdf_check: built.pdfCheck || null,
  };
};

export async function handleImportRoutes({ env, url, path, method, body, me }) {
  if (path === '/api/import/csv/preview' && method === 'POST') {
    if (!(await rateLimit(env, `csv-import-preview:${me.id}`, 60, 60 * 60 * 1000))) {
      return bad('Too many CSV previews. Try again in an hour.', 429);
    }
    const built = await buildPreview(env, me, body);
    if (built.error) {
      return json({ error: built.error, preview: built.headers ? {
        headers: built.headers, mapping: built.mapping, format: built.format,
        mapping_meta: built.mapping_meta || null,
      } : null }, built.status || 400);
    }
    return json({ preview: publicPreview(built) });
  }

  if (path === '/api/import/csv' && method === 'POST') {
    if (body.confirm !== true) return bad('Preview the CSV and confirm the import first');
    if (!(await rateLimit(env, `csv-import-save:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many CSV imports. Try again in an hour.', 429);
    }
    const built = await buildPreview(env, me, body);
    if (built.error) return bad(built.error, built.status || 400);
    const { target, preview, fileName, fileHash, existingBatch } = built;
    if (existingBatch) {
      return json({
        ok: true, deduped: true, batch_id: existingBatch.id,
        list_id: existingBatch.list_id,
        imported_count: 0,
        duplicate_count: preview.row_count,
        skipped_count: preview.skipped_count,
        message: 'This exact CSV file was already imported into this list, so nothing was saved again.',
      });
    }
    if (!preview.can_save) {
      if (built.pdfCheck && !built.pdfCheck.ok) {
        return bad('PDF grand total does not match the parsed entries, so nothing was saved. Check the preview first.');
      }
      return bad(preview.unresolved_used_names.length
        ? `Match these CSV members first: ${preview.unresolved_used_names.join(', ')}`
        : 'No valid rows are ready to import. Check the preview first.');
    }

    const t = now();
    const batchId = uid();
    const listId = target.mode === 'existing' ? target.list.id : uid();
    const listName = target.mode === 'existing' ? target.list.name : target.name;
    const statements = [];
    if (target.mode === 'new') {
      statements.push(
        env.DB.prepare(
          `INSERT INTO lists (id, name, owner_id, invite_token, invite_expires_at, created_at, icon, color, kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'split')`)
          .bind(listId, listName, me.id, randomToken(18), t + INVITE_TTL_MS, t, '🧾', '#2563eb'),
        ...target.members.map((m) => env.DB.prepare(
          'INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
          .bind(listId, m.id, m.id === me.id ? 'owner' : 'member', t)),
      );
    }
    statements.push(env.DB.prepare(
      `INSERT INTO import_batches
         (id, list_id, user_id, file_name, file_hash, source_format, row_count,
          imported_count, duplicate_count, skipped_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(batchId, listId, me.id, fileName, fileHash,
            built.source === 'pdf' ? 'Cashbook PDF statement' : preview.format,
        preview.row_count, preview.ready_count, preview.duplicate_count,
        preview.skipped_count, t));

    for (let i = 0; i < preview.rows.length; i++) {
      const row = preview.rows[i];
      const rowHash = await sha256Hex(row.signature);
      if (row.kind === 'settlement') {
        const createdAt = Date.parse(`${row.entry_date}T12:00:00Z`) + i;
        statements.push(env.DB.prepare(
          `INSERT INTO settlements
             (id, list_id, from_id, to_id, amount_paise, status, created_at,
              confirmed_at, import_batch_id, import_row_hash, marked_by_id,
              settled_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, ?)`)
          .bind(uid(), listId, row.from_id, row.to_id, row.amount_paise,
            createdAt, createdAt, batchId, rowHash, me.id, createdAt, createdAt));
      } else {
        const entryId = uid();
        const createdAt = t + i;
        statements.push(
          env.DB.prepare(
            `INSERT INTO entries
               (id, list_id, type, description, amount_paise, category, payer_id,
                entry_date, split_type, created_by, created_at, updated_at,
                client_uuid, import_batch_id, import_row_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(entryId, listId, row.type, row.description, row.amount_paise,
              row.category, row.payer_id, row.entry_date, row.split_type, me.id,
              createdAt, createdAt, `csv-${batchId}-${rowHash.slice(0, 24)}`,
              batchId, rowHash),
          ...row.splits.map((s) => env.DB.prepare(
            'INSERT INTO entry_splits (entry_id, member_id, amount_paise, shares) VALUES (?, ?, ?, ?)')
            .bind(entryId, s.member_id, s.amount_paise, s.shares_echo ?? null)),
        );
      }
    }
    statements.push(env.DB.prepare(
      'INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid(), listId, me.id, 'csv_import',
        `${me.name} imported ${preview.ready_count} row${preview.ready_count === 1 ? '' : 's'} from CSV (${fileName})`, t));
    try {
      await env.DB.batch(statements);
    } catch (err) {
      // A simultaneous save of the same file wins through the unique batch
      // index; report it as already imported instead of double-saving.
      if (/unique|constraint/i.test(err.message || '')) {
        const batch = await env.DB.prepare(
          `SELECT * FROM import_batches WHERE list_id = ? AND file_hash = ?
            AND undone_at IS NULL ORDER BY created_at DESC LIMIT 1`)
          .bind(listId, fileHash).first();
        if (batch) {
          return json({ ok: true, deduped: true, batch_id: batch.id, list_id: listId,
            imported_count: 0, duplicate_count: preview.row_count,
            skipped_count: preview.skipped_count,
            message: 'This exact CSV file was already imported into this list, so nothing was saved again.' });
        }
      }
      throw err;
    }
    return json({
      ok: true, batch_id: batchId, list_id: listId, list_name: listName,
      imported_count: preview.ready_count,
      duplicate_count: preview.duplicate_count,
      skipped_count: preview.skipped_count,
    }, 201);
  }


  if (path === '/api/import/cashbook-csv/preview' && method === 'POST') {
    if (!(await rateLimit(env, `cash-csv-import-preview:${me.id}`, 60, 60 * 60 * 1000))) {
      return bad('Too many CSV previews. Try again in an hour.', 429);
    }
    const built = await buildCashPreview(env, me, body);
    if (built.error) {
      return json({ error: built.error, preview: built.headers ? {
        headers: built.headers, mapping: built.mapping, format: built.format,
        mapping_meta: built.mapping_meta || null,
      } : null }, built.status || 400);
    }
    return json({ preview: publicCashPreview(built) });
  }

  if (path === '/api/import/cashbook-csv' && method === 'POST') {
    if (body.confirm !== true) return bad('Preview the CSV and confirm the import first');
    if (!(await rateLimit(env, `cash-csv-import-save:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many CSV imports. Try again in an hour.', 429);
    }
    const built = await buildCashPreview(env, me, body);
    if (built.error) return bad(built.error, built.status || 400);
    const { target, preview, fileName, fileHash, existingBatch } = built;
    if (existingBatch?.status === 'complete') {
      return json({
        ok: true, deduped: true, batch_id: existingBatch.id,
        list_id: existingBatch.list_id, book_id: existingBatch.list_id,
        imported_count: 0, duplicate_count: preview.row_count,
        skipped_count: preview.skipped_count,
        message: 'This exact CSV file was already imported into this cashbook, so nothing was saved again.',
      });
    }
    if (!preview.can_save) {
      return bad(built.pdfCheck && !built.pdfCheck.ok
        ? 'PDF totals do not match the parsed entries, so nothing was saved. Check the preview first.'
        : 'No valid rows are ready to import. Check the preview first.');
    }
    const t = now();
    const resume = existingBatch?.status === 'importing';
    const batchId = resume ? existingBatch.id : uid();
    const listId = target.mode === 'existing' ? target.list.id : uid();
    const listName = target.mode === 'existing' ? target.list.name : target.name;
    // Row hashes pehle parallel chunks me (10,000 rows par sequential
    // WebCrypto slow hota).
    const rowHashes = [];
    for (let i = 0; i < preview.rows.length; i += 500) {
      rowHashes.push(...await Promise.all(preview.rows.slice(i, i + 500)
        .map((row) => sha256Hex(`${row.signature}#${row.occurrence}`))));
    }
    try {
      const first = [];
      if (target.mode === 'new') {
        first.push(
          env.DB.prepare(
            `INSERT INTO lists (id, name, owner_id, invite_token, invite_expires_at,
               created_at, icon, color, kind, opening_balance_paise)
             VALUES (?, ?, ?, ?, ?, ?, '📒', '#1769c2', 'cashbook', ?)`)
            .bind(listId, listName, me.id, randomToken(18), t + INVITE_TTL_MS, t,
              target.opening_balance_paise),
          env.DB.prepare(
            'INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
            .bind(listId, me.id, 'owner', t),
          ...target.friends.map((f) => env.DB.prepare(
            'INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
            .bind(listId, f.id, 'member', t)),
        );
      }
      const openingChoice = preview.opening_choice;
      const setFileOpening = target.mode === 'existing'
        && openingChoice?.selected_action === 'set_file'
        && openingChoice.can_set_opening;
      if (setFileOpening && !resume) {
        first.push(env.DB.prepare(
          'UPDATE lists SET opening_balance_paise = ? WHERE id = ?')
          .bind(openingChoice.file_opening_paise, listId));
      }
      if (!resume) {
        first.push(env.DB.prepare(
          `INSERT INTO import_batches
             (id, list_id, user_id, file_name, file_hash, source_format, row_count,
              imported_count, duplicate_count, skipped_count, created_at, kind, status,
              opening_before_paise, opening_after_paise)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'cashbook', 'importing', ?, ?)`)
          .bind(batchId, listId, me.id, fileName, fileHash,
            built.source === 'pdf' ? 'Cashbook PDF statement' : preview.format,
            preview.row_count, preview.duplicate_count, preview.skipped_count, t,
            setFileOpening ? openingChoice.current_opening_paise : null,
            setFileOpening ? openingChoice.file_opening_paise
              : target.mode === 'new' ? target.opening_balance_paise : null));
      }
      if (first.length) await env.DB.batch(first);
      // Entries chunked: D1 batch limit se safe, aur beech me fail ho to
      // batch 'importing' rehta hai — wahi file dobara confirm karne par
      // INSERT OR IGNORE se resume hota hai, duplicate nahi banta.
      for (let i = 0; i < preview.rows.length; i += 200) {
        const statements = preview.rows.slice(i, i + 200).map((row, j) => {
          const index = i + j;
          const rowHash = rowHashes[index];
          const createdAt = row.time_seconds !== null && row.time_seconds !== undefined
            ? Date.parse(`${row.entry_date}T00:00:00Z`)
              + (row.time_seconds - 19800) * 1000 + (index % 900)
            : Date.parse(`${row.entry_date}T12:00:00Z`) + index;
          return env.DB.prepare(
            `INSERT OR IGNORE INTO cash_entries
               (id, list_id, type, amount_paise, mode, note, entry_date,
                created_by, client_uuid, created_at, updated_at,
                import_batch_id, import_row_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(uid(), listId, row.type, row.amount_paise, row.mode, row.note,
              row.entry_date, me.id, `csv-cash-${batchId}-${rowHash.slice(0, 24)}`,
              createdAt, createdAt, batchId, rowHash);
        });
        await env.DB.batch(statements);
      }
      const counted = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM cash_entries
         WHERE import_batch_id = ? AND deleted_at IS NULL`).bind(batchId).first();
      const importedCount = Number(counted?.n || 0);
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE import_batches SET status = 'complete', imported_count = ?,
             duplicate_count = ?, skipped_count = ?, row_count = ?
           WHERE id = ?`)
          .bind(importedCount, preview.duplicate_count, preview.skipped_count,
            preview.row_count, batchId),
        env.DB.prepare(
          'INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(uid(), listId, me.id, 'cashbook_csv_import',
            `${me.name} imported ${importedCount} cashbook entr${importedCount === 1 ? 'y' : 'ies'} from CSV (${fileName})`, t),
      ]);
      return json({
        ok: true, batch_id: batchId, list_id: listId, book_id: listId,
        list_name: listName, book_name: listName,
        imported_count: importedCount,
        duplicate_count: preview.duplicate_count,
        skipped_count: preview.skipped_count,
      }, 201);
    } catch (err) {
      if (/unique|constraint/i.test(err.message || '')) {
        const batch = await env.DB.prepare(
          `SELECT * FROM import_batches WHERE list_id = ? AND file_hash = ?
            AND kind = 'cashbook' AND undone_at IS NULL
            ORDER BY created_at DESC LIMIT 1`).bind(listId, fileHash).first();
        if (batch?.status === 'complete') {
          return json({ ok: true, deduped: true, batch_id: batch.id,
            list_id: listId, book_id: listId, imported_count: 0,
            duplicate_count: preview.row_count,
            skipped_count: preview.skipped_count,
            message: 'This exact CSV file was already imported into this cashbook, so nothing was saved again.' });
        }
      }
      throw err;
    }
  }

  if (path === '/api/import/csv/batches' && method === 'GET') {
    // Dono pages ke recent imports alag: ?kind=split (default) / cashbook.
    const kind = url?.searchParams?.get('kind');
    const wantKind = kind === 'cashbook' ? 'cashbook' : 'split';
    const { results } = await env.DB.prepare(
      `SELECT b.id, b.list_id, l.name AS list_name, b.file_name, b.source_format,
              b.row_count, b.imported_count, b.duplicate_count, b.skipped_count,
              b.created_at, b.undone_at, b.kind, b.status, b.completed_at, b.completed_by_id
       FROM import_batches b JOIN lists l ON l.id = b.list_id
       WHERE b.user_id = ? AND COALESCE(b.kind, 'split') = ?
         AND b.completed_at IS NULL
       ORDER BY b.created_at DESC LIMIT 20`)
      .bind(me.id, wantKind).all();
    return json({ batches: results });
  }


  const completeCheckMatch = path.match(/^\/api\/import\/csv\/([A-Za-z0-9-]+)\/complete-check$/);
  if (completeCheckMatch && method === 'GET') {
    const { batch, error } = await importBatchForAction(env, me, completeCheckMatch[1], 'complete');
    if (error) return error;
    return json({ ok: true, check: await importCompletionCheck(env, batch) });
  }

  const completeMatch = path.match(/^\/api\/import\/csv\/([A-Za-z0-9-]+)\/complete$/);
  if (completeMatch && method === 'POST') {
    if (!(await rateLimit(env, `csv-import-complete:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many complete attempts. Try again in an hour.', 429);
    }
    const { batch, error } = await importBatchForAction(env, me, completeMatch[1], 'complete');
    if (error) return error;
    if (batch.completed_at) {
      return json({ ok: true, deduped: true, completed: true, batch_id: batch.id,
        list_id: batch.list_id, book_id: batch.list_id,
        completed_at: batch.completed_at,
        check: await importCompletionCheck(env, batch) });
    }
    if (batch.undone_at) return bad('This import was already undone, so it cannot be completed.', 409);
    if (batch.status === 'importing') {
      return bad('This import did not finish. Upload the same file again to resume it before completing.', 409);
    }
    const check = await importCompletionCheck(env, batch);
    if (check.missing_count > 0) {
      return bad(`Cannot complete yet: ${check.missing_count} of ${check.imported_count} imported entries are missing or deleted. Restore/check them first, or undo the import instead.`, 409);
    }
    const t = now();
    const kind = batch.kind || 'split';
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE import_batches SET completed_at = ?, completed_by_id = ?
         WHERE id = ? AND completed_at IS NULL AND undone_at IS NULL`)
        .bind(t, me.id, batch.id),
      env.DB.prepare(
        'INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uid(), batch.list_id, me.id,
          kind === 'cashbook' ? 'cashbook_csv_import_complete' : 'csv_import_complete',
          `${me.name} completed the ${kind === 'cashbook' ? 'cashbook ' : ''}import (${batch.file_name}); undo is no longer available`, t),
    ]);
    return json({ ok: true, completed: true, batch_id: batch.id,
      list_id: batch.list_id, book_id: batch.list_id,
      list_name: batch.list_name, completed_at: t, check });
  }

  const undoMatch = path.match(/^\/api\/import\/csv\/([A-Za-z0-9-]+)\/undo$/);
  if (undoMatch && method === 'POST') {
    if (!(await rateLimit(env, `csv-import-undo:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many undo attempts. Try again in an hour.', 429);
    }
    const batch = await env.DB.prepare(
      `SELECT b.*, l.name AS list_name, l.owner_id, l.opening_balance_paise AS current_opening_paise FROM import_batches b
       JOIN lists l ON l.id = b.list_id WHERE b.id = ?`)
      .bind(undoMatch[1]).first();
    if (!batch) return bad('Import not found', 404);
    const membership = await requireMember(env, batch.list_id, me.id);
    if (!membership || (batch.user_id !== me.id && batch.owner_id !== me.id)) {
      return bad('Only the person who imported this file or the list owner can undo it', 403);
    }
    if (batch.undone_at) {
      return json({ ok: true, deduped: true, batch_id: batch.id, list_id: batch.list_id });
    }
    if (batch.completed_at) {
      return bad('This import is already completed, so it cannot be undone. Edit the entries manually instead.', 409);
    }
    if ((batch.kind || 'split') === 'cashbook') {
      const changed = await env.DB.prepare(
        `SELECT ce.id FROM cash_entries ce WHERE ce.import_batch_id = ?
          AND (ce.deleted_at IS NOT NULL OR ce.updated_at <> ce.created_at
            OR EXISTS (SELECT 1 FROM cash_entry_photos p WHERE p.entry_id = ce.id))
          LIMIT 1`).bind(batch.id).first();
      if (changed) {
        return bad('This import cannot be undone because an imported cashbook entry was edited or deleted after import. Edit the cashbook manually instead.', 409);
      }
      if (Number.isInteger(batch.opening_before_paise)
          && Number(batch.current_opening_paise || 0)
            !== Number(batch.opening_after_paise)) {
        return bad('This import cannot be undone because the cashbook opening balance was changed after import. Edit the cashbook manually instead.', 409);
      }
      const t = now();
      await env.DB.batch([
        ...(Number.isInteger(batch.opening_before_paise)
          ? [env.DB.prepare(
              'UPDATE lists SET opening_balance_paise = ? WHERE id = ?')
              .bind(batch.opening_before_paise, batch.list_id)] : []),
        env.DB.prepare(
          `UPDATE cash_entries SET deleted_at = ?, import_row_hash = NULL
           WHERE import_batch_id = ? AND deleted_at IS NULL`).bind(t, batch.id),
        env.DB.prepare('UPDATE import_batches SET undone_at = ? WHERE id = ?').bind(t, batch.id),
        env.DB.prepare(
          'INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(uid(), batch.list_id, me.id, 'cashbook_csv_import_undo',
            `${me.name} undid the cashbook CSV import (${batch.file_name})`, t),
      ]);
      return json({ ok: true, batch_id: batch.id, list_id: batch.list_id,
        book_id: batch.list_id, list_name: batch.list_name });
    }
    const [changedEntry, changedSettlement] = await Promise.all([
      env.DB.prepare(
        `SELECT id FROM entries WHERE import_batch_id = ?
          AND (deleted_at IS NOT NULL OR updated_at <> created_at) LIMIT 1`)
        .bind(batch.id).first(),
      env.DB.prepare(
        `SELECT s.id FROM settlements s WHERE s.import_batch_id = ?
          AND (s.status <> 'confirmed' OR s.confirmed_at IS NULL
            OR s.confirmed_at <> s.created_at OR s.replaces_settlement_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM settlement_objections o
                       WHERE o.settlement_id = s.id)
            OR EXISTS (SELECT 1 FROM settlements corrected
                       WHERE corrected.replaces_settlement_id = s.id))
          LIMIT 1`)
        .bind(batch.id).first(),
    ]);
    if (changedEntry || changedSettlement) {
      return bad('This import cannot be undone because an imported entry or settlement was edited, deleted or objected to after import. Edit the list manually instead.', 409);
    }
    const t = now();
    await env.DB.batch([
      env.DB.prepare('UPDATE entries SET deleted_at = ? WHERE import_batch_id = ? AND deleted_at IS NULL')
        .bind(t, batch.id),
      env.DB.prepare('DELETE FROM settlements WHERE import_batch_id = ?').bind(batch.id),
      env.DB.prepare('UPDATE import_batches SET undone_at = ? WHERE id = ?').bind(t, batch.id),
      env.DB.prepare(
        'INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(uid(), batch.list_id, me.id, 'csv_import_undo',
          `${me.name} undid the CSV import (${batch.file_name})`, t),
    ]);
    return json({ ok: true, batch_id: batch.id, list_id: batch.list_id, list_name: batch.list_name });
  }

  return null;
}
