import { listsWithBalances } from './books.js';
import { CHAT_MAX_CHARS, DM_SELECT, attachReactions, buildChatCard, chatMessageShape, deleteDmBetween, dmAccess, dmMessageShape, dmPair, dmSummary, likePattern, markDmRead, toggleReaction } from './chat.js';
import { bad, json, now, rateLimit, uid } from './core.js';
import { pushDmMessage, queuePush } from './push.js';
import { cleanUsername, friendBalances, friendshipBetween, isBlockedEither, makeFriends, validUsername } from './users.js';

export async function handleSocialRoutes({ request, env, url, ctx, path, method, body, me }) {
  // ----- chat in-app notifications -----
  // Badge/home summary + app khula ho tab banner ke liye naye unread.
  // Polling client-side adaptive hai; yahan sirf member lists ka data.
  if (path === '/api/chat/notifications' && method === 'GET') {
    const after = Math.max(0, Number(url.searchParams.get('after') || 0) || 0);
    const [lists, { results: fresh }, { results: freshDm }, { results: friendRows }] = await Promise.all([
      listsWithBalances(env, me.id),
      env.DB.prepare(
        `SELECT cm.*, u.name AS sender_name, u.username AS sender_username,
                l.name AS list_name
         FROM chat_messages cm
         JOIN list_members mine ON mine.list_id = cm.list_id AND mine.user_id = ?
         JOIN lists l ON l.id = cm.list_id AND COALESCE(l.kind, 'split') = 'split'
         LEFT JOIN users u ON u.id = cm.sender_id
         LEFT JOIN chat_reads cr ON cr.list_id = cm.list_id AND cr.user_id = ?
         LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
         WHERE cm.deleted_at IS NULL AND cm.sender_id <> ? AND cm.created_at > ?
           AND NOT EXISTS (SELECT 1 FROM chat_mutes mu WHERE mu.list_id = cm.list_id AND mu.user_id = ? AND mu.muted = 1)
           AND (cm.created_at > COALESCE(cr.last_read_created_at, 0)
             OR (cm.created_at = COALESCE(cr.last_read_created_at, 0)
               AND cm.id > COALESCE(cr.last_read_message_id, '')))
           AND (cm.created_at > COALESCE(cc.cleared_at, 0)
             OR (cm.created_at = COALESCE(cc.cleared_at, 0)
               AND cm.id > COALESCE(cc.cleared_message_id, '')))
         ORDER BY cm.created_at DESC, cm.id DESC LIMIT 20`)
        .bind(me.id, me.id, me.id, me.id, after, me.id).all(),
      env.DB.prepare(
        `SELECT dm.*, u.name AS sender_name, u.username AS sender_username
         FROM dm_messages dm
         JOIN friendships f ON f.status = 'accepted'
           AND ((f.requester_id = ? AND f.addressee_id = dm.sender_id)
             OR (f.addressee_id = ? AND f.requester_id = dm.sender_id))
         LEFT JOIN users u ON u.id = dm.sender_id
         LEFT JOIN dm_reads dr ON dr.user_id = ? AND dr.friend_id = dm.sender_id
         LEFT JOIN dm_clears dc ON dc.user_id = ? AND dc.friend_id = dm.sender_id
         WHERE (dm.user_a = ? OR dm.user_b = ?) AND dm.deleted_at IS NULL
           AND dm.sender_id <> ? AND dm.created_at > ?
           AND NOT EXISTS (SELECT 1 FROM dm_mutes mu WHERE mu.user_id = ? AND mu.friend_id = dm.sender_id AND mu.muted = 1)
           AND (dm.created_at > COALESCE(dr.last_read_created_at, 0)
             OR (dm.created_at = COALESCE(dr.last_read_created_at, 0)
               AND dm.id > COALESCE(dr.last_read_message_id, '')))
           AND (dm.created_at > COALESCE(dc.cleared_at, 0)
             OR (dm.created_at = COALESCE(dc.cleared_at, 0)
               AND dm.id > COALESCE(dc.cleared_message_id, '')))
         ORDER BY dm.created_at DESC, dm.id DESC LIMIT 20`)
        .bind(me.id, me.id, me.id, me.id, me.id, me.id, me.id, after, me.id).all(),
      env.DB.prepare(
        `SELECT u.id FROM friendships f JOIN users u
           ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
         WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)`)
        .bind(me.id, me.id, me.id).all(),
    ]);
    const dmSummaries = await Promise.all(friendRows.map((r) => dmSummary(env, me.id, r.id)));
    const summaries = lists.map((l) => ({
      list_id: l.id, list_name: l.name,
      unread_count: l.chat_unread_count || 0,
      last_read_created_at: l.chat_last_read_created_at || 0,
      last_message: l.chat_last_message || null, muted: Boolean(l.chat_muted), hidden: Boolean(l.chat_hidden),
    }));
    return json({
      total_unread: summaries.reduce((sum, x) => sum + (x.muted || x.hidden ? 0 : x.unread_count), 0),
      lists: summaries,
      new_messages: fresh.map((m) => ({ ...chatMessageShape(m), list_name: m.list_name })),
      dm_total_unread: dmSummaries.reduce((sum, x) => sum + (x.muted || x.hidden ? 0 : x.unread_count), 0),
      dm: dmSummaries,
      new_dm_messages: freshDm.map((m) => ({ ...dmMessageShape(m), friend_id: m.sender_id })),
      server_time: now(),
    });
  }

  // ----- activity (v1.11.8) -----
  // Pehle Activity har list ka poora detail alag mangta tha (2 list = ~18
  // query). Ab ek endpoint, 3 parallel query: history + members + entry
  // pehchan (category/link ke liye sirf halke column).
  if (path === '/api/activity' && method === 'GET') {
    const [{ results: rows }, { results: members }, { results: entries }] = await Promise.all([
      env.DB.prepare(
        `SELECT h.*, u.name AS actor_name, u.username AS actor_username,
                l.name AS list_name, l.icon AS list_icon, l.color AS list_color,
                st.status AS settlement_status, st.from_id AS settlement_from_id,
                st.to_id AS settlement_to_id,
                st.amount_paise AS settlement_amount_paise,
                st.marked_by_id AS settlement_marked_by_id,
                st.created_at AS settlement_created_at,
                (SELECT COUNT(*) FROM settlement_objections so
                 WHERE so.settlement_id = st.id AND so.status = 'active')
                  AS active_objection_count,
                (SELECT so.reason FROM settlement_objections so
                 WHERE so.settlement_id = st.id AND so.status = 'active'
                 ORDER BY so.created_at DESC LIMIT 1) AS active_objection_reason
         FROM history h
         JOIN list_members mine ON mine.list_id = h.list_id AND mine.user_id = ?
         JOIN lists l ON l.id = h.list_id AND COALESCE(l.kind, 'split') = 'split'
         LEFT JOIN users u ON u.id = h.actor_id
         LEFT JOIN settlements st ON st.id = h.settlement_id
         WHERE h.action <> 'chat_message'
         ORDER BY h.created_at DESC LIMIT 80`).bind(me.id).all(),
      env.DB.prepare(
        `SELECT m.list_id, u.id, u.name, u.username FROM list_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.list_id IN (SELECT list_id FROM list_members WHERE user_id = ?)
         ORDER BY m.joined_at`).bind(me.id).all(),
      env.DB.prepare(
        `SELECT e.id, e.list_id, e.description, e.amount_paise, e.category
         FROM entries e
         WHERE e.deleted_at IS NULL
           AND e.list_id IN (SELECT list_id FROM list_members WHERE user_id = ?)`).bind(me.id).all(),
    ]);
    return json({ rows, members, entries });
  }

  // ----- friends -----
  if (path === '/api/friends' && method === 'GET') {
    const { results: rows } = await env.DB.prepare(
      `SELECT f.requester_id, f.addressee_id, f.status,
              u.id, u.name, u.username
       FROM friendships f JOIN users u
         ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE f.requester_id = ? OR f.addressee_id = ?
       ORDER BY f.updated_at DESC`).bind(me.id, me.id, me.id).all();
    const friends = rows.filter((r) => r.status === 'accepted');
    const [balances, dmSummaries] = await Promise.all([
      friendBalances(env, me.id, friends.map((r) => r.id)),
      Promise.all(friends.map((r) => dmSummary(env, me.id, r.id))),
    ]);
    const dmByFriend = new Map(dmSummaries.map((x) => [x.friend_id, x]));
    const shape = (r) => ({ id: r.id, name: r.name, username: r.username });
    return json({
      friends: friends.map((r) => ({ ...shape(r), net_paise: balances.get(r.id) || 0,
        dm_unread_count: dmByFriend.get(r.id)?.unread_count || 0,
        dm_last_read_created_at: dmByFriend.get(r.id)?.last_read_created_at || 0,
        dm_last_message: dmByFriend.get(r.id)?.last_message || null,
        dm_muted: Boolean(dmByFriend.get(r.id)?.muted),
        dm_hidden: Boolean(dmByFriend.get(r.id)?.hidden) })),
      incoming: rows.filter((r) => r.status === 'pending' && r.addressee_id === me.id).map(shape),
      outgoing: rows.filter((r) => r.status === 'pending' && r.requester_id === me.id).map(shape),
    });
  }

  if (path === '/api/friends/search' && method === 'GET') {
    // Exact username only — no directory browsing (privacy).
    if (!(await rateLimit(env, `friend-search:${me.id}`, 30, 60 * 60 * 1000))) {
      return bad('Too many searches. Try again in an hour.', 429);
    }
    const username = cleanUsername(url.searchParams.get('username'));
    if (!validUsername(username)) return bad('Enter a username (3-20 characters: small letters, numbers or _)');
    const user = await env.DB.prepare('SELECT id, name, username FROM users WHERE username = ?').bind(username).first();
    if (!user) return bad('No user with that exact username', 404);
    let relation = 'none';
    if (user.id === me.id) relation = 'self';
    else {
      if (await isBlockedEither(env, me.id, user.id)) relation = 'blocked';
      else {
        const f = await friendshipBetween(env, me.id, user.id);
        if (f) relation = f.status === 'accepted' ? 'friend' : (f.requester_id === me.id ? 'pending_out' : 'pending_in');
      }
    }
    return json({ user, relation });
  }

  if (path === '/api/friends/request' && method === 'POST') {
    if (!(await rateLimit(env, `friend-request:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many friend requests. Try again in an hour.', 429);
    }
    const username = cleanUsername(body.username);
    const target = body.user_id
      ? await env.DB.prepare('SELECT id, name, username FROM users WHERE id = ?').bind(String(body.user_id)).first()
      : await env.DB.prepare('SELECT id, name, username FROM users WHERE username = ?').bind(username).first();
    if (!target) return bad('No user with that exact username', 404);
    if (target.id === me.id) return bad('You cannot add yourself as a friend');
    if (await isBlockedEither(env, me.id, target.id)) return bad('You cannot add this user', 403);
    const existing = await friendshipBetween(env, me.id, target.id);
    if (existing?.status === 'accepted') return bad('You are already friends', 409);
    if (existing?.status === 'pending') {
      if (existing.requester_id === me.id) return bad('Request already sent', 409);
      // They already asked me — sending back = accept.
      await makeFriends(env, me.id, target.id);
      return json({ status: 'accepted', user: target });
    }
    const t = now();
    await env.DB.prepare(
      'INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(me.id, target.id, 'pending', t, t).run();
    return json({ status: 'pending', user: target }, 201);
  }

  const friendAction = path.match(/^\/api\/friends\/([A-Za-z0-9-]+)\/(accept|reject)$/);
  if (friendAction && method === 'POST') {
    const otherId = friendAction[1];
    const f = await friendshipBetween(env, me.id, otherId);
    if (!f || f.status !== 'pending' || f.addressee_id !== me.id) return bad('No pending request from this user', 404);
    if (friendAction[2] === 'accept') {
      await env.DB.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE requester_id = ? AND addressee_id = ?')
        .bind('accepted', now(), otherId, me.id).run();
      return json({ status: 'accepted' });
    }
    await env.DB.prepare('DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ?')
      .bind(otherId, me.id).run();
    return json({ status: 'rejected' });
  }


  const dmMatch = path.match(/^\/api\/friends\/([A-Za-z0-9-]+)\/messages(?:\/(read|mute|pin|clear|delete-chat|unhide|[A-Za-z0-9-]+(?:\/react)?))?$/);
  if (dmMatch) {
    const friendId = dmMatch[1];
    const friend = await dmAccess(env, me.id, friendId);
    if (!friend) return bad('Direct messages are available only between friends', 403);
    const [a, b] = dmPair(me.id, friendId);
    if (!dmMatch[2] && method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
      const afterAt = Number(url.searchParams.get('after_created_at') || 0) || 0;
      const afterId = String(url.searchParams.get('after_id') || '');
      const beforeAt = Number(url.searchParams.get('before_created_at') || 0) || 0;
      const beforeId = String(url.searchParams.get('before_id') || '');
      let rows;
      const base = `${DM_SELECT}
        LEFT JOIN dm_clears dc ON dc.user_id = ? AND dc.friend_id = ?
        WHERE dm.user_a = ? AND dm.user_b = ?
          AND (dm.created_at > COALESCE(dc.cleared_at, 0)
            OR (dm.created_at = COALESCE(dc.cleared_at, 0)
              AND dm.id > COALESCE(dc.cleared_message_id, '')))`;
      if (q) {
        rows = (await env.DB.prepare(`${base} AND dm.deleted_at IS NULL
          AND (dm.body LIKE ? ESCAPE char(92) OR dm.payload_json LIKE ? ESCAPE char(92))
          ORDER BY dm.created_at DESC, dm.id DESC LIMIT ?`)
          .bind(me.id, friendId, a, b, likePattern(q), likePattern(q), limit).all()).results.reverse();
      } else if (afterAt) {
        rows = (await env.DB.prepare(`${base}
          AND (dm.created_at > ? OR (dm.created_at = ? AND dm.id > ?))
          ORDER BY dm.created_at ASC, dm.id ASC LIMIT ?`)
          .bind(me.id, friendId, a, b, afterAt, afterAt, afterId, limit).all()).results;
      } else if (beforeAt) {
        rows = (await env.DB.prepare(`${base}
          AND (dm.created_at < ? OR (dm.created_at = ? AND dm.id < ?))
          ORDER BY dm.created_at DESC, dm.id DESC LIMIT ?`)
          .bind(me.id, friendId, a, b, beforeAt, beforeAt, beforeId, limit).all()).results.reverse();
      } else {
        rows = (await env.DB.prepare(`${base}
          ORDER BY dm.created_at DESC, dm.id DESC LIMIT ?`)
          .bind(me.id, friendId, a, b, limit).all()).results.reverse();
      }
      await attachReactions(env, 'dm_reactions', rows, me.id);
      return json({ friend, messages: rows.map(dmMessageShape), search: Boolean(q),
        dm: await dmSummary(env, me.id, friendId), has_more: !q && rows.length === limit });
    }
    if (!dmMatch[2] && method === 'POST') {
      const card = await buildChatCard(env, me, body, { friendId });
      if (card.error) return bad(card.error, card.status || 400);
      const text = card.body;
      if (!text) return bad('Write a message first');
      if (text.length > CHAT_MAX_CHARS) return bad(`Message is too long (maximum ${CHAT_MAX_CHARS} characters)`);
      const replyToId = body.reply_to_id ? String(body.reply_to_id) : null;
      if (replyToId) {
        const reply = await env.DB.prepare(
          'SELECT id FROM dm_messages WHERE id = ? AND user_a = ? AND user_b = ? AND deleted_at IS NULL')
          .bind(replyToId, a, b).first();
        if (!reply) return bad('Reply message not found', 404);
      }
      const clientUuid = body.client_uuid ? String(body.client_uuid) : null;
      if (clientUuid && !/^[A-Za-z0-9-]{8,80}$/.test(clientUuid)) return bad('Invalid client_uuid');
      const fetchByUuid = async () => clientUuid ? env.DB.prepare(
        `${DM_SELECT} WHERE dm.client_uuid = ?`).bind(clientUuid).first() : null;
      if (clientUuid) {
        const dup = await fetchByUuid();
        if (dup) {
          if (dup.user_a === a && dup.user_b === b && dup.sender_id === me.id) {
            await attachReactions(env, 'dm_reactions', [dup], me.id);
            return json({ message: dmMessageShape(dup), deduped: true }, 200);
          }
          return bad('This message belongs to another conversation or user', 409);
        }
      }
      if (!(await rateLimit(env, `dm-send:${me.id}:${friendId}`, 30, 60 * 1000))) {
        return bad('Too many messages. Wait a minute and try again.', 429);
      }
      const id = uid(); const t = now();
      try {
        await env.DB.prepare(
          `INSERT INTO dm_messages
             (id, user_a, user_b, sender_id, client_uuid, body, created_at,
              reply_to_id, kind, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, a, b, me.id, clientUuid, text, t, replyToId, card.kind,
            card.payload ? JSON.stringify(card.payload) : null).run();
      } catch (err) {
        if (clientUuid && /unique|constraint/i.test(err.message || '')) {
          const dup = await fetchByUuid();
          if (dup && dup.user_a === a && dup.user_b === b && dup.sender_id === me.id) {
            return json({ message: dmMessageShape(dup), deduped: true }, 200);
          }
        }
        throw err;
      }
      const row = await env.DB.prepare(`${DM_SELECT} WHERE dm.id = ?`).bind(id).first();
      queuePush(ctx, pushDmMessage(env, friendId, me, row));
      return json({ message: dmMessageShape(row) }, 201);
    }
    if (dmMatch[2] === 'read' && method === 'POST') {
      return json({ ok: true, dm: await markDmRead(env, me.id, friendId,
        body.message_id ? String(body.message_id) : null) });
    }
    if (dmMatch[2] === 'mute' && method === 'POST') {
      // Same store as Settings push toggle: ON is default, so unmute deletes
      // the row; only an explicit OFF/mute is stored.
      if (body.muted === false) {
        await env.DB.prepare('DELETE FROM dm_mutes WHERE user_id = ? AND friend_id = ?')
          .bind(me.id, friendId).run();
      } else {
        await env.DB.prepare(
          `INSERT INTO dm_mutes (user_id, friend_id, muted, updated_at) VALUES (?, ?, 1, ?)
           ON CONFLICT(user_id, friend_id) DO UPDATE SET muted = 1,
             updated_at = excluded.updated_at`)
          .bind(me.id, friendId, now()).run();
      }
      return json({ ok: true, dm: await dmSummary(env, me.id, friendId) });
    }
    if (dmMatch[2] === 'pin' && method === 'POST') {
      const messageId = body.message_id ? String(body.message_id) : null;
      if (!messageId) {
        await env.DB.prepare('DELETE FROM dm_pins WHERE user_a = ? AND user_b = ?').bind(a, b).run();
      } else {
        const msg = await env.DB.prepare(
          'SELECT id FROM dm_messages WHERE id = ? AND user_a = ? AND user_b = ? AND deleted_at IS NULL')
          .bind(messageId, a, b).first();
        if (!msg) return bad('Message not found', 404);
        await env.DB.prepare(
          `INSERT INTO dm_pins (user_a, user_b, message_id, pinned_by, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_a, user_b) DO UPDATE SET message_id = excluded.message_id,
             pinned_by = excluded.pinned_by, created_at = excluded.created_at`)
          .bind(a, b, messageId, me.id, now()).run();
      }
      return json({ ok: true, dm: await dmSummary(env, me.id, friendId) });
    }
    if ((dmMatch[2] === 'clear' || dmMatch[2] === 'delete-chat') && method === 'POST') {
      const latest = await env.DB.prepare(
        `SELECT id, created_at FROM dm_messages WHERE user_a = ? AND user_b = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`).bind(a, b).first();
      const hidden = dmMatch[2] === 'delete-chat' ? 1 : 0;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO dm_clears (user_id, friend_id, cleared_at, cleared_message_id, hidden, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, friend_id) DO UPDATE SET
             cleared_at = MAX(cleared_at, excluded.cleared_at),
             cleared_message_id = CASE WHEN excluded.cleared_at >= cleared_at
               THEN excluded.cleared_message_id ELSE cleared_message_id END,
             hidden = excluded.hidden, updated_at = excluded.updated_at`)
          .bind(me.id, friendId, latest?.created_at || now(), latest?.id || null, hidden, now()),
        env.DB.prepare(
          `INSERT INTO dm_reads (user_id, friend_id, last_read_created_at, last_read_message_id, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, friend_id) DO UPDATE SET
             last_read_created_at = MAX(last_read_created_at, excluded.last_read_created_at),
             last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at`)
          .bind(me.id, friendId, latest?.created_at || now(), latest?.id || null, now()),
      ]);
      return json({ ok: true, cleared: true, deleted: Boolean(hidden),
        dm: await dmSummary(env, me.id, friendId) });
    }
    if (dmMatch[2] === 'unhide' && method === 'POST') {
      await env.DB.prepare('UPDATE dm_clears SET hidden = 0, updated_at = ? WHERE user_id = ? AND friend_id = ?')
        .bind(now(), me.id, friendId).run();
      return json({ ok: true, dm: await dmSummary(env, me.id, friendId) });
    }
    const dmAction = dmMatch[2]?.match(/^([A-Za-z0-9-]+)(\/react)?$/);
    if (dmAction) {
      const msg = await env.DB.prepare(
        'SELECT * FROM dm_messages WHERE id = ? AND user_a = ? AND user_b = ?')
        .bind(dmAction[1], a, b).first();
      if (!msg) return bad('Message not found', 404);
      if (dmAction[2] && method === 'POST') {
        if (msg.deleted_at) return bad('This message was deleted', 409);
        const out = await toggleReaction(env, 'dm_reactions', msg.id, me.id, String(body.emoji || ''));
        if (out.error) return bad(out.error);
        return json({ ok: true, message_id: msg.id, reactions: out.reactions });
      }
      if (!dmAction[2] && method === 'PATCH') {
        if (msg.sender_id !== me.id) return bad('You can edit only your own messages', 403);
        if (msg.deleted_at || (msg.kind || 'text') !== 'text') return bad('This message cannot be edited', 409);
        if (now() - msg.created_at > 15 * 60 * 1000) return bad('Messages can be edited only within 15 minutes', 409);
        const text = String(body.body || '').trim();
        if (!text) return bad('Write a message first');
        if (text.length > CHAT_MAX_CHARS) return bad(`Message is too long (maximum ${CHAT_MAX_CHARS} characters)`);
        await env.DB.prepare('UPDATE dm_messages SET body = ?, edited_at = ? WHERE id = ?')
          .bind(text, now(), msg.id).run();
        const row = await env.DB.prepare(`${DM_SELECT} WHERE dm.id = ?`).bind(msg.id).first();
        await attachReactions(env, 'dm_reactions', [row], me.id);
        return json({ ok: true, message: dmMessageShape(row) });
      }
      if (!dmAction[2] && method === 'DELETE') {
        if (msg.sender_id !== me.id) return bad('You can delete only your own messages', 403);
        if (!msg.deleted_at) {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM dm_reactions WHERE message_id = ?').bind(msg.id),
            env.DB.prepare('DELETE FROM dm_pins WHERE message_id = ?').bind(msg.id),
            env.DB.prepare(`UPDATE dm_messages SET body = '', payload_json = NULL,
              deleted_at = ?, deleted_by = ? WHERE id = ?`).bind(now(), me.id, msg.id),
          ]);
        }
        return json({ ok: true, deleted: true, message_id: msg.id });
      }
    }
    return bad('Not found', 404);
  }

  const friendBlock = path.match(/^\/api\/friends\/([A-Za-z0-9-]+)\/block$/);
  if (friendBlock && method === 'POST') {
    const otherId = friendBlock[1];
    if (otherId === me.id) return bad('You cannot block yourself');
    const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(otherId).first();
    if (!target) return bad('User not found', 404);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)
        ON CONFLICT(blocker_id, blocked_id) DO NOTHING`).bind(me.id, otherId, now()),
      env.DB.prepare(`DELETE FROM friendships
        WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`)
        .bind(me.id, otherId, otherId, me.id),
    ]);
    await deleteDmBetween(env, me.id, otherId);
    return json({ ok: true, blocked: true });
  }

  const friendRemove = path.match(/^\/api\/friends\/([A-Za-z0-9-]+)$/);
  if (friendRemove && method === 'DELETE') {
    // Removing a friend never touches list memberships or history.
    await env.DB.prepare(
      `DELETE FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`)
      .bind(me.id, friendRemove[1], friendRemove[1], me.id).run();
    await deleteDmBetween(env, me.id, friendRemove[1]);
    return json({ ok: true });
  }


}
