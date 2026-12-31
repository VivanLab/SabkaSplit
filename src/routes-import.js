// CSV import API (Settings -> Import CSV). Preview and save both parse and
// validate on the server; save is one D1 batch and idempotent by file hash
// + per-row hash. No other-app login, scraping, Excel/JSON/PDF handling.
import { INVITE_TTL_MS, bad, json, now, randomToken, rateLimit, sha256Hex, uid } from './core.js';
import { computeBalances } from './money.js';
import { listEntries, listMembers, requireMember } from './users.js';
import {
  CSV_IMPORT_MAX_BYTES, entryImportSignature, normalizeCsvImport,
  settlementImportSignature,
} from './csv-import.js';

const cleanFileName = (value) => String(value || 'import.csv')
  .replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160) || 'import.csv';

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
  if (!/\.csv$/i.test(fileName)) return { error: 'Choose one .csv file only' };
  const csvText = typeof body.csv_text === 'string' ? body.csv_text : '';
  if (!csvText) return { error: 'Choose a CSV file first' };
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
  });
  if (preview.error) return { ...preview, status: 400 };
  return { target, fileName, fileHash, existingBatch, preview };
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
  };
};

export async function handleImportRoutes({ env, path, method, body, me }) {
  if (path === '/api/import/csv/preview' && method === 'POST') {
    if (!(await rateLimit(env, `csv-import-preview:${me.id}`, 60, 60 * 60 * 1000))) {
      return bad('Too many CSV previews. Try again in an hour.', 429);
    }
    const built = await buildPreview(env, me, body);
    if (built.error) return bad(built.error, built.status || 400);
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
      .bind(batchId, listId, me.id, fileName, fileHash, preview.format,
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

  if (path === '/api/import/csv/batches' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT b.id, b.list_id, l.name AS list_name, b.file_name, b.source_format,
              b.row_count, b.imported_count, b.duplicate_count, b.skipped_count,
              b.created_at, b.undone_at
       FROM import_batches b JOIN lists l ON l.id = b.list_id
       WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 20`)
      .bind(me.id).all();
    return json({ batches: results });
  }

  const undoMatch = path.match(/^\/api\/import\/csv\/([A-Za-z0-9-]+)\/undo$/);
  if (undoMatch && method === 'POST') {
    if (!(await rateLimit(env, `csv-import-undo:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many undo attempts. Try again in an hour.', 429);
    }
    const batch = await env.DB.prepare(
      `SELECT b.*, l.name AS list_name, l.owner_id FROM import_batches b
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
