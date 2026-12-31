import { listsWithBalances } from './books.js';
import { CHAT_MAX_CHARS, CHAT_SELECT, attachReactions, buildChatCard, chatMessageShape, chatSummary, likePattern, markChatRead, toggleReaction } from './chat.js';
import { INVITE_TTL_MS, bad, json, now, parsePhoto, photoInsert, randomToken, rateLimit, uid } from './core.js';
import { CATEGORIES, computeBalances, computeSplits, minimizeSettlements, suggestCategory } from './money.js';
import { pushListMessage, queuePush } from './push.js';
import { cleanUsername, listEntries, listMembers, logHistory, makeFriends, requireMember } from './users.js';

export async function handleListRoutes({ request, env, url, ctx, path, method, body, me }) {
  // ----- lists -----
  if (path === '/api/lists' && method === 'GET') return json({ lists: await listsWithBalances(env, me.id) });

  if (path === '/api/lists' && method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (name.length < 2) return bad('Enter a list name');
    // Icon/colour from the New list sheet — allowlist only, defaults else.
    const LIST_ICONS = ['🧾', '✈️', '🏖️', '🏔️', '🏠', '🍽️', '🚗', '🎉', '💼', '❤️'];
    const LIST_COLORS = ['#2563eb', '#ea580c', '#7c3aed', '#db2777', '#17365d', '#16a34a', '#b45309', '#475569'];
    const icon = LIST_ICONS.includes(body.icon) ? body.icon : '🧾';
    const color = LIST_COLORS.includes(body.color) ? body.color : '#2563eb';
    // Optional friends chosen in the sheet: existing users only, deduped,
    // never self, capped. They become members and see the list at once.
    const friendIds = [...new Set((Array.isArray(body.friend_ids) ? body.friend_ids : [])
      .map((x) => String(x)).filter((x) => x && x !== me.id))].slice(0, 50);
    let friends = [];
    if (friendIds.length) {
      const ph = friendIds.map(() => '?').join(',');
      const { results } = await env.DB.prepare(
        `SELECT id, name FROM users WHERE id IN (${ph})`).bind(...friendIds).all();
      friends = results;
    }
    const listId = uid();
    const inviteToken = randomToken(18);
    const t = now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO lists (id, name, owner_id, invite_token, invite_expires_at, created_at, icon, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(listId, name, me.id, inviteToken, t + INVITE_TTL_MS, t, icon, color),
      env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(listId, me.id, 'owner', t),
      ...friends.map((f) => env.DB.prepare(
        'INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(listId, f.id, 'member', t)),
    ]);
    await logHistory(env, listId, me.id, 'list_create', `${me.name} created the list: ${name}`);
    for (const f of friends) {
      await logHistory(env, listId, me.id, 'member_join', `${me.name} added ${f.name} to the list`);
      await makeFriends(env, me.id, f.id);
    }
    return json({ list: { id: listId, name, icon, color, invite_token: inviteToken,
      invite_expires_at: t + INVITE_TTL_MS, member_count: friends.length + 1 } }, 201);
  }

  const joinMatch = path.match(/^\/api\/join\/([A-Za-z0-9_-]+)$/);
  if (joinMatch && method === 'POST') {
    const list = await env.DB.prepare('SELECT * FROM lists WHERE invite_token = ?').bind(joinMatch[1]).first();
    if (!list) return bad('This invite link is invalid or expired', 404);
    const already = await requireMember(env, list.id, me.id);
    if (!already && (!list.invite_expires_at || list.invite_expires_at <= now())) {
      return bad('This invite link has expired. Ask a member for a new link.', 410);
    }
    if (!already) {
      const { results: existingMembers } = await env.DB.prepare(
        'SELECT user_id FROM list_members WHERE list_id = ?').bind(list.id).all();
      await env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(list.id, me.id, 'member', now()).run();
      await logHistory(env, list.id, me.id, 'member_join', `${me.name} joined the list`);
      // Link/QR se juda = list ke logo ko jaanta hai, apne aap dost.
      for (const m of existingMembers) await makeFriends(env, me.id, m.user_id);
    }
    return json({ list: { id: list.id, name: list.name, kind: list.kind || 'split' } });
  }

  const listMatch = path.match(/^\/api\/lists\/([A-Za-z0-9-]+)(\/.*)?$/);
  if (listMatch) {
    const listId = listMatch[1];
    const sub = listMatch[2] || '';
    // GET detail: saari query ek saath parallel (pehle list -> member ->
    // members -> entries sequential the, 5-10 entry par bhi slow lagta tha).
    // Membership check data return hone se pehle hi hota hai.
    let list, membership, members, detailData = null;
    if (sub === '' && method === 'GET') {
      const [listRow, memberRow, memberRows, entries, settlementsRes, historyRes, chat] = await Promise.all([
        env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first(),
        requireMember(env, listId, me.id),
        listMembers(env, listId),
        listEntries(env, listId),
        env.DB.prepare('SELECT * FROM settlements WHERE list_id = ? ORDER BY created_at DESC').bind(listId).all(),
        env.DB.prepare("SELECT h.*, u.name AS actor_name, u.username AS actor_username FROM history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.list_id = ? AND h.action <> 'chat_message' ORDER BY h.created_at DESC LIMIT 100").bind(listId).all(),
        chatSummary(env, listId, me.id),
      ]);
      list = listRow; membership = memberRow; members = memberRows;
      detailData = { entries, settlements: settlementsRes.results, history: historyRes.results,
        chat: (list?.kind || 'split') === 'cashbook' ? null : chat };
    } else {
      list = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(listId).first();
      if (!list) return bad('List not found', 404);
      membership = await requireMember(env, listId, me.id);
      if (!membership) return bad('You are not a member of this list', 403);
      members = await listMembers(env, listId);
    }
    if (!list) return bad('List not found', 404);
    if (!membership) return bad('You are not a member of this list', 403);
    const memberIds = new Set(members.map((m) => m.id));
    if ((list.kind || 'split') === 'cashbook' && sub.startsWith('/messages')) {
      return bad('Chat is not available in cash books', 403);
    }
    if ((list.kind || 'split') === 'cashbook' && (sub.startsWith('/entries') || sub.startsWith('/settlements'))) {
      return bad('This is a cash book — use Cashbook entries, not split entries');
    }
    const nameOf = (id) => members.find((m) => m.id === id)?.name || '?';

    if (sub === '' && method === 'GET') {
      const { entries, settlements, history, chat } = detailData;
      const balances = computeBalances(members.map((m) => m.id), entries, settlements);
      const payments = minimizeSettlements(balances);
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const cat = url.searchParams.get('category') || '';
      const filtered = entries.filter((e) =>
        (!q || e.description.toLowerCase().includes(q)) && (!cat || e.category === cat));
      // Insights: category + member totals (expense only)
      const byCategory = {};
      const byMember = {};
      for (const e of entries) {
        if (e.type !== 'expense') continue;
        byCategory[e.category] = (byCategory[e.category] || 0) + e.amount_paise;
        byMember[e.payer_id] = (byMember[e.payer_id] || 0) + e.amount_paise;
      }
      return json({
        list: { id: list.id, name: list.name, owner_id: list.owner_id, invite_token: list.invite_token, invite_expires_at: list.invite_expires_at || null, icon: list.icon || null, color: list.color || null, kind: list.kind || 'split', opening_balance_paise: Number(list.opening_balance_paise || 0) },
        members, entries: filtered, settlements, history, chat,
        balances, payments,
        summary: {
          total_spent_paise: entries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount_paise, 0),
          spent_by_me_paise: entries.filter((e) => e.type === 'expense' && e.payer_id === me.id).reduce((s, e) => s + e.amount_paise, 0),
          my_net_paise: balances.find((b) => b.member_id === me.id)?.net_paise || 0,
          entry_count: entries.length,
        },
        insights: { by_category: byCategory, by_member: byMember },
        categories: CATEGORIES.map(({ key, label, icon }) => ({ key, label, icon })),
      });
    }

    if (sub === '' && method === 'DELETE') {
      // Delete poori list — sirf creator (owner). UI do warning dikhata hai
      // aur dusri me exact list name type karwata hai; server bhi wahi naam
      // maangta hai, taaki galti se / bina confirm kiye delete na ho.
      if (list.owner_id !== me.id || membership.role !== 'owner') {
        return bad('Only the list creator can delete this list', 403);
      }
      if (!(await rateLimit(env, `delete-list:${me.id}`, 10, 60 * 60 * 1000))) {
        return bad('Too many attempts. Try again in an hour.', 429);
      }
      if (String(body.confirm_name || '').trim() !== list.name) {
        return bad('Type the exact list name to confirm deletion');
      }
      // Explicit cascade in one batch (FK cascade par bharosa nahi):
      // splits -> settlements -> history -> entries -> members -> list
      // (invite token list row ke saath gaya). Friendships/other lists safe.
      await env.DB.batch([
        env.DB.prepare('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE list_id = ?)').bind(listId),
        env.DB.prepare('DELETE FROM chat_messages WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM chat_reads WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM chat_mutes WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM chat_pins WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM chat_clears WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM entry_photos WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM cash_entry_photos WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM cash_entries WHERE list_id = ?').bind(listId),
        env.DB.prepare(`DELETE FROM entry_splits WHERE entry_id IN
                        (SELECT id FROM entries WHERE list_id = ?)`).bind(listId),
        env.DB.prepare('DELETE FROM settlements WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM history WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM entries WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM import_batches WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM list_members WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(listId),
      ]);
      return json({ ok: true, deleted: true, list_id: listId });
    }

    if (sub === '/leave' && method === 'POST') {
      // Non-owner member list chhod sakta hai, par sirf hisaab barabar ho
      // tab — warna baaki logo ke balance bigad jayenge. Creator leave
      // nahi kar sakta; uske paas Delete list hai.
      if (list.owner_id === me.id || membership.role === 'owner') {
        return bad('The list creator cannot leave. Delete the list instead.', 403);
      }
      const [entries, { results: settlements }] = await Promise.all([
        listEntries(env, listId),
        env.DB.prepare('SELECT * FROM settlements WHERE list_id = ?').bind(listId).all(),
      ]);
      const pending = settlements.some((x) => x.status === 'paid' && (x.from_id === me.id || x.to_id === me.id));
      if (pending) return bad('A payment confirmation is pending for you. Finish that first, then leave.', 409);
      const myNet = computeBalances(members.map((m) => m.id), entries, settlements)
        .find((b) => b.member_id === me.id)?.net_paise || 0;
      if (myNet !== 0) {
        return bad(`Settle up first — your balance in this list is ₹${(Math.abs(myNet) / 100).toFixed(2)} ${myNet > 0 ? 'to receive' : 'to pay'}.`, 409);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM chat_reads WHERE list_id = ? AND user_id = ?').bind(listId, me.id),
        env.DB.prepare('DELETE FROM chat_mutes WHERE list_id = ? AND user_id = ?').bind(listId, me.id),
        env.DB.prepare('DELETE FROM chat_clears WHERE list_id = ? AND user_id = ?').bind(listId, me.id),
        env.DB.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?').bind(listId, me.id),
      ]);
      await logHistory(env, listId, me.id, 'member_leave', `${me.name} left the list`);
      return json({ ok: true, left: true, list_id: listId });
    }

    if (sub === '/members' && method === 'POST') {
      // Add a friend (or any user by exact username) directly to this list.
      // They see the list immediately; adder + added become friends.
      if (!(await rateLimit(env, `add-member:${me.id}`, 30, 60 * 60 * 1000))) {
        return bad('Too many additions. Try again in an hour.', 429);
      }
      const username = cleanUsername(body.username);
      const target = body.user_id
        ? await env.DB.prepare('SELECT id, name, username FROM users WHERE id = ?').bind(String(body.user_id)).first()
        : await env.DB.prepare('SELECT id, name, username FROM users WHERE username = ?').bind(username).first();
      if (!target) return bad('No user with that exact username', 404);
      if (memberIds.has(target.id)) return bad(`${target.name} is already in this list`, 409);
      await env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(listId, target.id, 'member', now()).run();
      await logHistory(env, listId, me.id, 'member_join', `${me.name} added ${target.name} to the list`);
      await makeFriends(env, me.id, target.id);
      return json({ member: target }, 201);
    }

    if (sub === '/invite/rotate' && method === 'POST') {
      if (membership.role !== 'owner') return bad('Only the list creator can change the invite link', 403);
      const token = randomToken(18);
      const expiresAt = now() + INVITE_TTL_MS;
      await env.DB.prepare('UPDATE lists SET invite_token = ?, invite_expires_at = ? WHERE id = ?')
        .bind(token, expiresAt, listId).run();
      return json({ invite_token: token, invite_expires_at: expiresAt });
    }

    if (sub === '/export.csv' && method === 'GET') {
      const entries = await listEntries(env, listId);
      const esc = (v) => `"${String(v).replaceAll('"', '""')}"`;
      const rows = [['Date', 'Type', 'Description', 'Category', 'Amount (Rs)', 'Paid by', 'Split type', 'Member shares'].join(',')];
      for (const e of entries) {
        rows.push([
          e.entry_date, e.type, esc(e.description), e.category,
          (e.amount_paise / 100).toFixed(2), esc(nameOf(e.payer_id)), e.split_type,
          esc(e.splits.map((s) => `${nameOf(s.member_id)}: ${(s.amount_paise / 100).toFixed(2)}`).join('; ')),
        ].join(','));
      }
      return new Response(rows.join('\n'), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="sabkasplit-${list.name.replace(/[^\w]+/g, '-')}.csv"`,
        },
      });
    }

    // ----- entry receipt photo (v1.12) -----
    // Membership already verified above; photo bytes only to members.
    const photoMatch = sub.match(/^\/entries\/([A-Za-z0-9-]+)\/photo$/);
    if (photoMatch && method === 'GET') {
      const row = await env.DB.prepare(
        `SELECT p.mime, p.data FROM entry_photos p
         JOIN entries e ON e.id = p.entry_id
         WHERE p.entry_id = ? AND p.list_id = ? AND e.deleted_at IS NULL`)
        .bind(photoMatch[1], listId).first();
      if (!row) return bad('No photo for this entry', 404);
      const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
      return new Response(bytes, { headers: {
        'content-type': row.mime, 'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-disposition': 'inline; filename="receipt"',
      } });
    }

    // ----- per-list text chat -----
    if (sub === '/messages' && method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
      const afterAt = Number(url.searchParams.get('after_created_at') || 0) || 0;
      const afterId = String(url.searchParams.get('after_id') || '');
      const beforeAt = Number(url.searchParams.get('before_created_at') || 0) || 0;
      const beforeId = String(url.searchParams.get('before_id') || '');
      let rows;
      if (q) {
        rows = (await env.DB.prepare(
          `${CHAT_SELECT} LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ? WHERE cm.list_id = ? AND (cm.created_at > COALESCE(cc.cleared_at, 0) OR (cm.created_at = COALESCE(cc.cleared_at, 0) AND cm.id > COALESCE(cc.cleared_message_id, ''))) AND cm.deleted_at IS NULL
             AND (cm.body LIKE ? ESCAPE char(92) OR cm.payload_json LIKE ? ESCAPE char(92))
           ORDER BY cm.created_at DESC, cm.id DESC LIMIT ?`)
          .bind(me.id, listId, likePattern(q), likePattern(q), limit).all()).results.reverse();
      } else if (afterAt) {
        rows = (await env.DB.prepare(
          `${CHAT_SELECT} LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ? WHERE cm.list_id = ? AND (cm.created_at > COALESCE(cc.cleared_at, 0) OR (cm.created_at = COALESCE(cc.cleared_at, 0) AND cm.id > COALESCE(cc.cleared_message_id, '')))
             AND (cm.created_at > ? OR (cm.created_at = ? AND cm.id > ?))
           ORDER BY cm.created_at ASC, cm.id ASC LIMIT ?`)
          .bind(me.id, listId, afterAt, afterAt, afterId, limit).all()).results;
      } else if (beforeAt) {
        rows = (await env.DB.prepare(
          `${CHAT_SELECT} LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ? WHERE cm.list_id = ? AND (cm.created_at > COALESCE(cc.cleared_at, 0) OR (cm.created_at = COALESCE(cc.cleared_at, 0) AND cm.id > COALESCE(cc.cleared_message_id, '')))
             AND (cm.created_at < ? OR (cm.created_at = ? AND cm.id < ?))
           ORDER BY cm.created_at DESC, cm.id DESC LIMIT ?`)
          .bind(me.id, listId, beforeAt, beforeAt, beforeId, limit).all()).results.reverse();
      } else {
        rows = (await env.DB.prepare(
          `${CHAT_SELECT} LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ? WHERE cm.list_id = ? AND (cm.created_at > COALESCE(cc.cleared_at, 0) OR (cm.created_at = COALESCE(cc.cleared_at, 0) AND cm.id > COALESCE(cc.cleared_message_id, '')))
           ORDER BY cm.created_at DESC, cm.id DESC LIMIT ?`)
          .bind(me.id, listId, limit).all()).results.reverse();
      }
      await attachReactions(env, 'chat_reactions', rows, me.id);
      const chat = await chatSummary(env, listId, me.id);
      return json({ messages: rows.map(chatMessageShape), chat, search: Boolean(q),
        has_more: !q && rows.length === limit });
    }
    if (sub === '/messages' && method === 'POST') {
      const card = await buildChatCard(env, me, body, { listId });
      if (card.error) return bad(card.error, card.status || 400);
      const text = card.body;
      if (!text) return bad('Write a message first');
      if (text.length > CHAT_MAX_CHARS) return bad(`Message is too long (maximum ${CHAT_MAX_CHARS} characters)`);
      const replyToId = body.reply_to_id ? String(body.reply_to_id) : null;
      if (replyToId) {
        const reply = await env.DB.prepare(
          'SELECT id FROM chat_messages WHERE id = ? AND list_id = ? AND deleted_at IS NULL')
          .bind(replyToId, listId).first();
        if (!reply) return bad('Reply message not found', 404);
      }
      const clientUuid = body.client_uuid ? String(body.client_uuid) : null;
      if (clientUuid && !/^[A-Za-z0-9-]{8,80}$/.test(clientUuid)) return bad('Invalid client_uuid');
      const fetchByUuid = async () => clientUuid ? env.DB.prepare(
        `${CHAT_SELECT} WHERE cm.client_uuid = ?`).bind(clientUuid).first() : null;
      if (clientUuid) {
        const dup = await fetchByUuid();
        if (dup) {
          if (dup.list_id === listId && dup.sender_id === me.id) {
            await attachReactions(env, 'chat_reactions', [dup], me.id);
            return json({ message: chatMessageShape(dup), deduped: true }, 200);
          }
          return bad('This message belongs to another list or user', 409);
        }
      }
      if (!(await rateLimit(env, `chat-send:${me.id}:${listId}`, 30, 60 * 1000))) {
        return bad('Too many messages. Wait a minute and try again.', 429);
      }
      const id = uid(); const t = now();
      try {
        await env.DB.prepare(
          `INSERT INTO chat_messages
             (id, list_id, sender_id, client_uuid, body, created_at,
              reply_to_id, kind, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, listId, me.id, clientUuid, text, t, replyToId, card.kind,
            card.payload ? JSON.stringify(card.payload) : null).run();
      } catch (err) {
        if (clientUuid && /unique|constraint/i.test(err.message || '')) {
          const dup = await fetchByUuid();
          if (dup && dup.list_id === listId && dup.sender_id === me.id) {
            return json({ message: chatMessageShape(dup), deduped: true }, 200);
          }
        }
        throw err;
      }
      const row = await env.DB.prepare(`${CHAT_SELECT} WHERE cm.id = ?`).bind(id).first();
      queuePush(ctx, pushListMessage(env, listId, me, row));
      return json({ message: chatMessageShape(row) }, 201);
    }
    if (sub === '/messages/read' && method === 'POST') {
      const chat = await markChatRead(env, listId, me.id,
        body.message_id ? String(body.message_id) : null);
      return json({ ok: true, chat });
    }
    if (sub === '/messages/mute' && method === 'POST') {
      // Same store as Settings push toggle: ON is default, so unmute deletes
      // the row; only an explicit OFF/mute is stored.
      if (body.muted === false) {
        await env.DB.prepare('DELETE FROM chat_mutes WHERE list_id = ? AND user_id = ?')
          .bind(listId, me.id).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO chat_mutes (list_id, user_id, muted, updated_at) VALUES (?, ?, 1, ?)
           ON CONFLICT(list_id, user_id) DO UPDATE SET muted = 1,
             updated_at = excluded.updated_at`)
          .bind(listId, me.id, now()).run();
      }
      return json({ ok: true, chat: await chatSummary(env, listId, me.id) });
    }
    if (sub === '/messages/pin' && method === 'POST') {
      const messageId = body.message_id ? String(body.message_id) : null;
      if (!messageId) {
        await env.DB.prepare('DELETE FROM chat_pins WHERE list_id = ?').bind(listId).run();
      } else {
        const msg = await env.DB.prepare(
          'SELECT id FROM chat_messages WHERE id = ? AND list_id = ? AND deleted_at IS NULL')
          .bind(messageId, listId).first();
        if (!msg) return bad('Message not found', 404);
        await env.DB.prepare(
          `INSERT INTO chat_pins (list_id, message_id, pinned_by, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(list_id) DO UPDATE SET message_id = excluded.message_id,
             pinned_by = excluded.pinned_by, created_at = excluded.created_at`)
          .bind(listId, messageId, me.id, now()).run();
      }
      return json({ ok: true, chat: await chatSummary(env, listId, me.id) });
    }
    if ((sub === '/messages/clear' || sub === '/messages/delete-chat') && method === 'POST') {
      const latest = await env.DB.prepare(
        `SELECT id, created_at FROM chat_messages WHERE list_id = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`).bind(listId).first();
      const hidden = sub === '/messages/delete-chat' ? 1 : 0;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO chat_clears (list_id, user_id, cleared_at, cleared_message_id, hidden, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(list_id, user_id) DO UPDATE SET
             cleared_at = MAX(cleared_at, excluded.cleared_at),
             cleared_message_id = CASE WHEN excluded.cleared_at >= cleared_at
               THEN excluded.cleared_message_id ELSE cleared_message_id END,
             hidden = excluded.hidden, updated_at = excluded.updated_at`)
          .bind(listId, me.id, latest?.created_at || now(), latest?.id || null, hidden, now()),
        env.DB.prepare(
          `INSERT INTO chat_reads (list_id, user_id, last_read_created_at, last_read_message_id, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(list_id, user_id) DO UPDATE SET
             last_read_created_at = MAX(last_read_created_at, excluded.last_read_created_at),
             last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at`)
          .bind(listId, me.id, latest?.created_at || now(), latest?.id || null, now()),
      ]);
      return json({ ok: true, cleared: true, deleted: Boolean(hidden),
        chat: await chatSummary(env, listId, me.id) });
    }
    if (sub === '/messages/unhide' && method === 'POST') {
      await env.DB.prepare('UPDATE chat_clears SET hidden = 0, updated_at = ? WHERE list_id = ? AND user_id = ?')
        .bind(now(), listId, me.id).run();
      return json({ ok: true, chat: await chatSummary(env, listId, me.id) });
    }
    const chatAction = sub.match(/^\/messages\/([A-Za-z0-9-]+)(\/react)?$/);
    if (chatAction) {
      const msg = await env.DB.prepare('SELECT * FROM chat_messages WHERE id = ? AND list_id = ?')
        .bind(chatAction[1], listId).first();
      if (!msg) return bad('Message not found', 404);
      if (chatAction[2] && method === 'POST') {
        if (msg.deleted_at) return bad('This message was deleted', 409);
        const out = await toggleReaction(env, 'chat_reactions', msg.id, me.id, String(body.emoji || ''));
        if (out.error) return bad(out.error);
        return json({ ok: true, message_id: msg.id, reactions: out.reactions });
      }
      if (!chatAction[2] && method === 'PATCH') {
        if (msg.sender_id !== me.id) return bad('You can edit only your own messages', 403);
        if (msg.deleted_at || (msg.kind || 'text') !== 'text') return bad('This message cannot be edited', 409);
        if (now() - msg.created_at > 15 * 60 * 1000) return bad('Messages can be edited only within 15 minutes', 409);
        const text = String(body.body || '').trim();
        if (!text) return bad('Write a message first');
        if (text.length > CHAT_MAX_CHARS) return bad(`Message is too long (maximum ${CHAT_MAX_CHARS} characters)`);
        await env.DB.prepare('UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?')
          .bind(text, now(), msg.id).run();
        const row = await env.DB.prepare(`${CHAT_SELECT} WHERE cm.id = ?`).bind(msg.id).first();
        await attachReactions(env, 'chat_reactions', [row], me.id);
        return json({ ok: true, message: chatMessageShape(row) });
      }
      if (!chatAction[2] && method === 'DELETE') {
        if (msg.sender_id !== me.id && list.owner_id !== me.id && membership.role !== 'owner') {
          return bad('Only the sender or list owner can delete this message', 403);
        }
        if (!msg.deleted_at) {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM chat_reactions WHERE message_id = ?').bind(msg.id),
            env.DB.prepare('DELETE FROM chat_pins WHERE message_id = ?').bind(msg.id),
            env.DB.prepare(`UPDATE chat_messages SET body = '', payload_json = NULL,
              deleted_at = ?, deleted_by = ? WHERE id = ?`).bind(now(), me.id, msg.id),
          ]);
        }
        return json({ ok: true, deleted: true, message_id: msg.id });
      }
    }

    // ----- entries -----
    const entryMatch = sub.match(/^\/entries(?:\/([A-Za-z0-9-]+))?$/);
    if (entryMatch) {
      const entryId = entryMatch[1];
      if (method === 'POST' && !entryId || method === 'PATCH' && entryId) {
        const parsed = parseEntry(body, memberIds);
        if (parsed.error) return bad(parsed.error);
        const photo = parsePhoto(body.photo);
        if (photo.error) return bad(photo.error);
        const { type, description, amount_paise, category, payer_id, entry_date, split_type, splits } = parsed;
        const t = now();
        if (method === 'POST') {
          // Offline sync idempotency: phone har entry ke saath client_uuid
          // bhejta hai. Net katne par dobara bhejne se duplicate nahi banta —
          // wahi purani entry return ho jati hai.
          const clientUuid = body.client_uuid ? String(body.client_uuid) : null;
          if (clientUuid && !/^[A-Za-z0-9-]{8,80}$/.test(clientUuid)) return bad('Invalid client_uuid');
          if (clientUuid) {
            const dup = await env.DB.prepare('SELECT id, list_id, created_by FROM entries WHERE client_uuid = ?')
              .bind(clientUuid).first();
            if (dup) {
              if (dup.list_id === listId && dup.created_by === me.id) {
                if (photo.present && !photo.remove) await photoInsert(env, dup.id, listId, photo, me.id, t).run();
                return json({ entry_id: dup.id, deduped: true, client_uuid: clientUuid }, 200);
              }
              return bad('This offline entry belongs to another list or user', 409);
            }
          }
          const id = uid();
          try {
            await env.DB.batch([
              env.DB.prepare(`INSERT INTO entries (id, list_id, type, description, amount_paise, category, payer_id, entry_date, split_type, created_by, created_at, updated_at, client_uuid)
                              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .bind(id, listId, type, description, amount_paise, category, payer_id, entry_date, split_type, me.id, t, t, clientUuid),
              ...splits.map((s) => env.DB.prepare(
                'INSERT INTO entry_splits (entry_id, member_id, amount_paise, shares) VALUES (?, ?, ?, ?)')
                .bind(id, s.member_id, s.amount_paise, s.shares_echo ?? null)),
              ...(photo.present && !photo.remove ? [photoInsert(env, id, listId, photo, me.id, t)] : []),
            ]);
          } catch (err) {
            // Race: do sync ek saath — unique index ne roka, purani entry do.
            if (clientUuid && /unique|constraint/i.test(err.message || '')) {
              const dup = await env.DB.prepare('SELECT id, list_id, created_by FROM entries WHERE client_uuid = ?')
                .bind(clientUuid).first();
              if (dup && dup.list_id === listId && dup.created_by === me.id) {
                return json({ entry_id: dup.id, deduped: true, client_uuid: clientUuid }, 200);
              }
            }
            throw err;
          }
          await logHistory(env, listId, me.id, 'entry_create',
            `${me.name} added: ${description} ₹${(amount_paise / 100).toFixed(2)} (${type}, paid by ${nameOf(payer_id)})`);
          return json({ entry_id: id, client_uuid: clientUuid }, 201);
        }
        const existing = await env.DB.prepare('SELECT * FROM entries WHERE id = ? AND list_id = ? AND deleted_at IS NULL')
          .bind(entryId, listId).first();
        if (!existing) return bad('Entry not found', 404);
        await env.DB.batch([
          env.DB.prepare(`UPDATE entries SET type = ?, description = ?, amount_paise = ?, category = ?, payer_id = ?,
                          entry_date = ?, split_type = ?, updated_at = ? WHERE id = ?`)
            .bind(type, description, amount_paise, category, payer_id, entry_date, split_type, t, entryId),
          env.DB.prepare('DELETE FROM entry_splits WHERE entry_id = ?').bind(entryId),
          ...splits.map((s) => env.DB.prepare(
            'INSERT INTO entry_splits (entry_id, member_id, amount_paise, shares) VALUES (?, ?, ?, ?)')
            .bind(entryId, s.member_id, s.amount_paise, s.shares_echo ?? null)),
          ...(photo.present
            ? [photo.remove
              ? env.DB.prepare('DELETE FROM entry_photos WHERE entry_id = ?').bind(entryId)
              : photoInsert(env, entryId, listId, photo, me.id, t)]
            : []),
        ]);
        await logHistory(env, listId, me.id, 'entry_update',
          `${me.name} changed: ${existing.description} ₹${(existing.amount_paise / 100).toFixed(2)} → ${description} ₹${(amount_paise / 100).toFixed(2)}`);
        return json({ ok: true });
      }
      if (method === 'DELETE' && entryId) {
        const existing = await env.DB.prepare('SELECT * FROM entries WHERE id = ? AND list_id = ? AND deleted_at IS NULL')
          .bind(entryId, listId).first();
        if (!existing) return bad('Entry not found', 404);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM entry_photos WHERE entry_id = ?').bind(entryId),
          env.DB.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').bind(now(), entryId),
        ]);
        await logHistory(env, listId, me.id, 'entry_delete',
          `${me.name} deleted: ${existing.description} ₹${(existing.amount_paise / 100).toFixed(2)}`);
        return json({ ok: true });
      }
    }

    // ----- settlements (UPI paid -> receiver confirm) -----
    // Cap: settlement kabhi asal bache hue hisaab se zyada nahi. Payer ka
    // kul dena aur receiver ka kul lena — dono se zyada mark/confirm band,
    // pending (paid, unconfirmed) rakam bhi reserved gin-ti hai taaki do
    // pending milkar overpay na kar dein.
    const settlementCap = async (fromId, toId, { reservePending = true } = {}) => {
      const [entries, { results: settlements }] = await Promise.all([
        listEntries(env, listId),
        env.DB.prepare('SELECT * FROM settlements WHERE list_id = ?').bind(listId).all(),
      ]);
      const balances = computeBalances(members.map((m) => m.id), entries, settlements);
      const fromNet = balances.find((b) => b.member_id === fromId)?.net_paise || 0;
      const toNet = balances.find((b) => b.member_id === toId)?.net_paise || 0;
      let payerLeft = Math.max(0, -fromNet);
      let receiverLeft = Math.max(0, toNet);
      if (reservePending) {
        payerLeft -= settlements.filter((x) => x.status === 'paid' && x.from_id === fromId)
          .reduce((sum, x) => sum + x.amount_paise, 0);
        receiverLeft -= settlements.filter((x) => x.status === 'paid' && x.to_id === toId)
          .reduce((sum, x) => sum + x.amount_paise, 0);
      }
      const cap = Math.min(payerLeft, receiverLeft);
      return Math.max(0, cap);
    };
    if (sub === '/settlements' && method === 'POST') {
      const { from_id, to_id, amount_paise } = body;
      if (!memberIds.has(from_id) || !memberIds.has(to_id) || from_id === to_id) return bad('Invalid member');
      if (!Number.isInteger(amount_paise) || amount_paise <= 0) return bad('Enter a valid amount');
      if (from_id !== me.id) return bad('Only the person paying can mark it as paid', 403);
      const cap = await settlementCap(from_id, to_id);
      if (amount_paise > cap) {
        return bad(cap > 0
          ? `That is more than the balance left. You can mark at most ₹${(cap / 100).toFixed(2)} paid to ${nameOf(to_id)}.`
          : `Nothing is left to pay ${nameOf(to_id)} in this list.`, 409);
      }
      const id = uid();
      await env.DB.prepare(
        'INSERT INTO settlements (id, list_id, from_id, to_id, amount_paise, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, listId, from_id, to_id, amount_paise, 'paid', now()).run();
      await logHistory(env, listId, me.id, 'settlement_paid',
        `${nameOf(from_id)} marked ₹${(amount_paise / 100).toFixed(2)} paid to ${nameOf(to_id)} (confirmation pending)`);
      return json({ settlement_id: id }, 201);
    }
    const settleMatch = sub.match(/^\/settlements\/([A-Za-z0-9-]+)\/(confirm|reject)$/);
    if (settleMatch && method === 'POST') {
      const s = await env.DB.prepare('SELECT * FROM settlements WHERE id = ? AND list_id = ?')
        .bind(settleMatch[1], listId).first();
      if (!s) return bad('Settlement not found', 404);
      if (s.to_id !== me.id) return bad('Only the person receiving can confirm', 403);
      if (s.status !== 'paid') return bad('This settlement is already closed');
      if (settleMatch[2] === 'confirm') {
        // Entries pending ke baad badal gayi hon to confirm par bhi cap:
        // bache hisaab se zyada confirm kabhi nahi, receiver reject kar sakta hai.
        const cap = await settlementCap(s.from_id, s.to_id, { reservePending: false });
        if (s.amount_paise > cap) {
          return bad('This payment is now more than the balance left in this list, so it cannot be confirmed. Reject it and ask for the correct amount.', 409);
        }
      }
      const status = settleMatch[2] === 'confirm' ? 'confirmed' : 'rejected';
      await env.DB.prepare('UPDATE settlements SET status = ?, confirmed_at = ? WHERE id = ?')
        .bind(status, now(), s.id).run();
      await logHistory(env, listId, me.id, `settlement_${settleMatch[2]}`,
        `${nameOf(s.to_id)} ${status === 'confirmed' ? 'confirmed receiving' : 'reported not receiving'} ₹${(s.amount_paise / 100).toFixed(2)} from ${nameOf(s.from_id)}`);
      return json({ ok: true });
    }
  }

  return bad('Not found', 404);

}

export function parseEntry(body, memberIds) {
  const type = body.type;
  if (!['expense', 'income', 'transfer'].includes(type)) return { error: 'Invalid type' };
  const description = String(body.description || '').trim();
  if (!description) return { error: 'Enter a description' };
  const amount_paise = body.amount_paise;
  if (!Number.isInteger(amount_paise) || amount_paise <= 0) return { error: 'Enter a valid amount' };
  if (amount_paise > 100_000_000_00) return { error: 'Amount is too large' }; // ₹10 crore cap
  const payer_id = body.payer_id;
  if (!memberIds.has(payer_id)) return { error: 'The payer is not a member of this list' };
  const entry_date = String(body.entry_date || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry_date)) return { error: 'Invalid date' };
  const split_type = body.split_type || 'equal';
  const parts = Array.isArray(body.parts) ? body.parts : [];
  if (!parts.length) return { error: 'Choose members for the split' };
  for (const p of parts) if (!memberIds.has(p.member_id)) return { error: 'A split member is not in this list' };
  let splits;
  try {
    splits = computeSplits(amount_paise, split_type, parts);
  } catch (err) {
    return { error: err.message };
  }
  const echo = new Map(parts.map((p) => [p.member_id, split_type === 'shares' ? p.shares : split_type === 'percent' ? p.percent : null]));
  splits = splits.map((s) => ({ ...s, shares_echo: echo.get(s.member_id) ?? null }));
  const category = CATEGORIES.some((c) => c.key === body.category) ? body.category : suggestCategory(description);
  return { type, description, amount_paise, category, payer_id, entry_date, split_type, splits };
}
