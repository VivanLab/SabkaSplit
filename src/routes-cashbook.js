import { cashBooks, cashDayDetailSql, cashEntriesPage, cashEntryShape, cashPhotoInsert, cashReportSql, cashSummarySql, validCashDate, validateCashEntry } from './books.js';
import { INVITE_TTL_MS, bad, json, now, parsePhoto, randomToken, rateLimit, uid } from './core.js';
import { listMembers, logHistory, makeFriends, requireMember } from './users.js';

const historyStmt = (env, listId, actorId, action, summary) => env.DB.prepare(
  `INSERT INTO history (id, list_id, actor_id, action, summary, created_at, settlement_id, objection_id)
   VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`)
  .bind(uid(), listId, actorId, action, summary, now());

export async function handleCashbookRoutes({ request, env, url, ctx, path, method, body, me }) {
  // ----- cashbooks -----
  if (path === '/api/cashbooks' && method === 'GET') {
    const today = validCashDate(url.searchParams.get('today') || '')
      ? url.searchParams.get('today') : new Date().toISOString().slice(0, 10);
    return json({ cashbooks: await cashBooks(env, me.id, today) });
  }
  if (path === '/api/cashbooks' && method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (name.length < 2) return bad('Enter a cash book name');
    const opening = body.opening_balance_paise ?? 0;
    if (!Number.isInteger(opening) || Math.abs(opening) > 100_000_000_00) return bad('Enter a valid opening balance');
    if (!(await rateLimit(env, `create-cashbook:${me.id}`, 20, 60 * 60 * 1000))) return bad('Too many cash books. Try again later.', 429);
    const friendIds = [...new Set((Array.isArray(body.friend_ids) ? body.friend_ids : [])
      .map((x) => String(x)).filter((x) => x && x !== me.id))].slice(0, 50);
    let friends = [];
    if (friendIds.length) {
      const ph = friendIds.map(() => '?').join(',');
      friends = (await env.DB.prepare(`SELECT id, name FROM users WHERE id IN (${ph})`).bind(...friendIds).all()).results;
    }
    const id = uid(), inviteToken = randomToken(18), t = now();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO lists (id, name, owner_id, invite_token, invite_expires_at, created_at, icon, color, kind, opening_balance_paise)
        VALUES (?, ?, ?, ?, ?, ?, '📒', '#1769c2', 'cashbook', ?)`).bind(id, name, me.id, inviteToken, t + INVITE_TTL_MS, t, opening),
      env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(id, me.id, 'owner', t),
      ...friends.map((f) => env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(id, f.id, 'member', t)),
    ]);
    await logHistory(env, id, me.id, 'cashbook_create', `${me.name} created the cash book: ${name}`);
    for (const f of friends) { await logHistory(env, id, me.id, 'member_join', `${me.name} added ${f.name} to the cash book`); await makeFriends(env, me.id, f.id); }
    const books = await cashBooks(env, me.id, new Date().toISOString().slice(0, 10));
    return json({ cashbook: books.find((b) => b.id === id) }, 201);
  }
  const cashMatch = path.match(/^\/api\/cashbooks\/([A-Za-z0-9-]+)(\/.*)?$/);
  if (cashMatch) {
    const bookId = cashMatch[1], sub = cashMatch[2] || '';
    // Book + membership ek hi query (entry save par ek D1 round-trip kam).
    const book = await env.DB.prepare(
      `SELECT l.*, m.role AS member_role FROM lists l
       LEFT JOIN list_members m ON m.list_id = l.id AND m.user_id = ?
       WHERE l.id = ? AND COALESCE(l.kind,'split')='cashbook'`).bind(me.id, bookId).first();
    if (!book) return bad('Cash book not found', 404);
    const membership = book.member_role ? { role: book.member_role } : null;
    if (!membership) return bad('You are not a member of this cash book', 403);
    const today = validCashDate(url.searchParams.get('today') || '')
      ? url.searchParams.get('today') : new Date().toISOString().slice(0, 10);
    if (sub === '' && method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
      const date = validCashDate(url.searchParams.get('date') || '') ? url.searchParams.get('date') : '';
      const [members, page, summary] = await Promise.all([
        listMembers(env, bookId),
        cashEntriesPage(env, bookId, { limit: url.searchParams.get('limit'), cursor: url.searchParams.get('cursor') || '', q, date }),
        cashSummarySql(env, bookId, book.opening_balance_paise, today)]);
      return json({
        cashbook: { id: book.id, name: book.name, owner_id: book.owner_id, invite_token: book.invite_token, invite_expires_at: book.invite_expires_at || null,
          icon: book.icon || '📒', color: book.color || '#1769c2', kind: 'cashbook',
          opening_balance_paise: Number(book.opening_balance_paise || 0) },
        members, entries: page.entries, day_totals: page.day_totals,
        has_more: page.has_more, next_cursor: page.next_cursor, summary,
      });
    }
    if (sub === '' && method === 'PATCH') {
      if (book.owner_id !== me.id) return bad('Only the cash book creator can change book settings', 403);
      const name = String(body.name ?? book.name).trim().slice(0, 80);
      const opening = body.opening_balance_paise ?? Number(book.opening_balance_paise || 0);
      if (name.length < 2) return bad('Enter a cash book name');
      if (!Number.isInteger(opening) || Math.abs(opening) > 100_000_000_00) return bad('Enter a valid opening balance');
      await env.DB.prepare('UPDATE lists SET name = ?, opening_balance_paise = ? WHERE id = ?').bind(name, opening, bookId).run();
      await logHistory(env, bookId, me.id, 'cashbook_update', `${me.name} updated cash book settings`);
      return json({ ok: true, cashbook: { id: bookId, name, opening_balance_paise: opening } });
    }
    if (sub === '' && method === 'DELETE') {
      if (book.owner_id !== me.id) return bad('Only the cash book creator can delete this cash book', 403);
      if (String(body.confirm_name || '').trim() !== book.name) return bad('Type the exact cash book name to confirm deletion');
      if (!(await rateLimit(env, `delete-cashbook:${me.id}`, 10, 60 * 60 * 1000))) return bad('Too many attempts. Try again later.', 429);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE list_id = ?)').bind(bookId),
        env.DB.prepare('DELETE FROM chat_messages WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM chat_reads WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM chat_mutes WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM chat_pins WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM chat_clears WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM cash_entry_photos WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM cash_entries WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM import_batches WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM history WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM list_members WHERE list_id = ?').bind(bookId),
        env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(bookId),
      ]);
      return json({ ok: true, deleted: true, cashbook_id: bookId });
    }
    if (sub === '/day' && method === 'GET') {
      const date = url.searchParams.get('date') || today;
      if (!validCashDate(date)) return bad('Choose a valid date');
      const day = await cashDayDetailSql(env, bookId, book.opening_balance_paise, date);
      return json({ day });
    }
    if (sub === '/report' && method === 'GET') {
      const from = url.searchParams.get('from') || today.slice(0, 8) + '01';
      const to = url.searchParams.get('to') || today;
      if (!validCashDate(from) || !validCashDate(to) || from > to) return bad('Choose a valid date range');
      const report = await cashReportSql(env, bookId, book.opening_balance_paise, from, to,
        url.searchParams.get('entries') === '1');
      return json({ report });
    }
    if (sub === '/entries' && method === 'POST') {
      const v = validateCashEntry(body);
      if (v.error) return bad(v.error);
      const photo = parsePhoto(body.photo);
      if (photo.error) return bad(photo.error);
      const clientUuid = String(body.client_uuid || '').trim().slice(0, 80) || null;
      if (clientUuid) {
        const existing = await env.DB.prepare(
          `SELECT ce.*, u.name AS creator_name, p.mime AS photo_mime FROM cash_entries ce
           LEFT JOIN users u ON u.id=ce.created_by LEFT JOIN cash_entry_photos p ON p.entry_id=ce.id
           WHERE ce.client_uuid = ?`).bind(clientUuid).first();
        if (existing) {
          if (existing.list_id !== bookId) return bad('This offline entry belongs to another cash book', 409);
          return json({ entry: cashEntryShape(existing), deduped: true });
        }
      }
      const id = uid(), t = now();
      const stmts = [env.DB.prepare(
        `INSERT INTO cash_entries (id, list_id, type, amount_paise, mode, note, entry_date, created_by, client_uuid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, bookId, v.type, v.amount_paise, v.mode, v.note, v.entry_date, me.id, clientUuid, t, t)];
      if (photo.present && !photo.remove) stmts.push(cashPhotoInsert(env, id, bookId, photo, me.id, t));
      stmts.push(historyStmt(env, bookId, me.id, 'cash_entry_create',
        `${me.name} added Cash ${v.type.toUpperCase()} ₹${(v.amount_paise / 100).toFixed(2)}${v.note ? ': ' + v.note : ''}`));
      await env.DB.batch(stmts);
      return json({ entry: cashEntryShape({ id, list_id: bookId, ...v, created_by: me.id,
        creator_name: me.name, client_uuid: clientUuid,
        photo_mime: photo.present && !photo.remove ? photo.mime : null,
        created_at: t, updated_at: t }) }, 201);
    }
    const entryMatch = sub.match(/^\/entries\/([A-Za-z0-9-]+)(\/photo|\/share-chat)?$/);
    if (entryMatch) {
      const entryId = entryMatch[1], action = entryMatch[2] || '';
      const existing = await env.DB.prepare(
        `SELECT ce.*, u.name AS creator_name, p.mime AS photo_mime FROM cash_entries ce
         LEFT JOIN users u ON u.id = ce.created_by
         LEFT JOIN cash_entry_photos p ON p.entry_id = ce.id
         WHERE ce.id = ? AND ce.list_id = ?`)
        .bind(entryId, bookId).first();
      if (!existing) return bad('Cash entry not found', 404);
      // Delete retry/double-sync idempotent: pehle se deleted entry par
      // dobara DELETE success hai, 404 par client rollback karke entry
      // wapas dikha deta tha.
      if (existing.deleted_at) {
        if (action === '' && method === 'DELETE')
          return json({ ok: true, deleted: true, deduped: true, entry_id: entryId });
        return bad('Cash entry not found', 404);
      }
      if (action === '/photo' && method === 'GET') {
        const row = await env.DB.prepare(
          'SELECT mime, data FROM cash_entry_photos WHERE entry_id = ? AND list_id = ?')
          .bind(entryId, bookId).first();
        if (!row) return bad('No bill photo for this entry', 404);
        const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
        return new Response(bytes, { headers: { 'content-type': row.mime,
          'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline; filename="bill"' } });
      }
      if (action === '/share-chat') return bad('Chat is not available in cash books', 403);
      if (action === '' && method === 'PATCH') {
        const v = validateCashEntry(body);
        if (v.error) return bad(v.error);
        const photo = parsePhoto(body.photo);
        if (photo.error) return bad(photo.error);
        const t = now();
        const stmts = [env.DB.prepare(
          `UPDATE cash_entries SET type=?, amount_paise=?, mode=?, note=?, entry_date=?, updated_at=?
           WHERE id=? AND list_id=? AND deleted_at IS NULL`)
          .bind(v.type, v.amount_paise, v.mode, v.note, v.entry_date, t, entryId, bookId)];
        if (photo.present && photo.remove) stmts.push(env.DB.prepare('DELETE FROM cash_entry_photos WHERE entry_id=?').bind(entryId));
        else if (photo.present) stmts.push(cashPhotoInsert(env, entryId, bookId, photo, me.id, t));
        stmts.push(historyStmt(env, bookId, me.id, 'cash_entry_update',
          `${me.name} changed Cash ${v.type.toUpperCase()} ₹${(v.amount_paise / 100).toFixed(2)}${v.note ? ': ' + v.note : ''}`));
        await env.DB.batch(stmts);
        const creator = existing.creator_name || me.name;
        return json({ entry: cashEntryShape({ ...existing, ...v, creator_name: creator,
          photo_mime: photo.present ? (photo.remove ? null : photo.mime)
            : (existing.photo_mime || null), updated_at: t }) });
      }
      if (action === '' && method === 'DELETE') {
        const t = now();
        await env.DB.batch([
          env.DB.prepare('DELETE FROM cash_entry_photos WHERE entry_id = ?').bind(entryId),
          env.DB.prepare('UPDATE cash_entries SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(t, t, entryId),
          historyStmt(env, bookId, me.id, 'cash_entry_delete',
            `${me.name} deleted Cash ${existing.type.toUpperCase()} ₹${(existing.amount_paise / 100).toFixed(2)}${existing.note ? ': ' + existing.note : ''}`),
        ]);
        return json({ ok: true, deleted: true, entry_id: entryId });
      }
    }
    return bad('Cash book route not found', 404);
  }

}
