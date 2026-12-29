import { now } from './core.js';
import { friendshipBetween, isBlockedEither } from './users.js';

// ---------- per-list chat ----------
export const CHAT_MAX_CHARS = 1000;
export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
export const parseChatPayload = (m) => {
  if (m.deleted_at || !m.payload_json) return null;
  try { return JSON.parse(m.payload_json); } catch { return null; }
};
export const chatReplyShape = (m) => m.reply_to_id ? {
  id: m.reply_to_id,
  sender_id: m.reply_sender_id || null,
  sender_name: m.reply_sender_name || 'Deleted user',
  body: m.reply_deleted_at ? '' : (m.reply_body || ''),
  deleted: Boolean(m.reply_deleted_at),
} : null;
export const chatMessageShape = (m) => ({
  id: m.id, list_id: m.list_id, sender_id: m.sender_id,
  sender_name: m.sender_name || 'Deleted user', sender_username: m.sender_username || null,
  client_uuid: m.client_uuid || null,
  body: m.deleted_at ? '' : m.body,
  kind: m.deleted_at ? 'text' : (m.kind || 'text'),
  payload: parseChatPayload(m),
  reply_to_id: m.reply_to_id || null, reply: chatReplyShape(m),
  reactions: m.reactions || [],
  edited_at: m.edited_at || null,
  deleted: Boolean(m.deleted_at), deleted_at: m.deleted_at || null,
  created_at: m.created_at,
});
export const CHAT_SELECT = `SELECT cm.*, u.name AS sender_name, u.username AS sender_username,
  rm.sender_id AS reply_sender_id, rm.body AS reply_body,
  rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name
  FROM chat_messages cm LEFT JOIN users u ON u.id = cm.sender_id
  LEFT JOIN chat_messages rm ON rm.id = cm.reply_to_id AND rm.list_id = cm.list_id
  LEFT JOIN users ru ON ru.id = rm.sender_id`;
export const DM_SELECT = `SELECT dm.*, u.name AS sender_name, u.username AS sender_username,
  rm.sender_id AS reply_sender_id, rm.body AS reply_body,
  rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name
  FROM dm_messages dm LEFT JOIN users u ON u.id = dm.sender_id
  LEFT JOIN dm_messages rm ON rm.id = dm.reply_to_id
    AND rm.user_a = dm.user_a AND rm.user_b = dm.user_b
  LEFT JOIN users ru ON ru.id = rm.sender_id`;
export async function attachReactions(env, table, rows, userId) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT message_id, emoji, COUNT(*) AS count,
       MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
     FROM ${table} WHERE message_id IN (${marks})
     GROUP BY message_id, emoji ORDER BY MIN(created_at)`)
    .bind(userId, ...ids).all();
  const byMessage = new Map();
  for (const r of results) {
    if (!byMessage.has(r.message_id)) byMessage.set(r.message_id, []);
    byMessage.get(r.message_id).push({ emoji: r.emoji, count: Number(r.count), mine: Boolean(r.mine) });
  }
  for (const row of rows) row.reactions = byMessage.get(row.id) || [];
  return rows;
}
export const rupeesText = (paise) => '₹' + (Number(paise || 0) / 100)
  .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export async function buildChatCard(env, me, body, { listId = null, friendId = null } = {}) {
  const kind = String(body.kind || 'text');
  if (kind === 'text') return { kind, body: String(body.body || '').trim(), payload: null };
  if (kind === 'expense') {
    const entryId = String(body.entry_id || '');
    const cardListId = listId || String(body.list_id || '');
    if (!entryId || !cardListId) return { error: 'Choose an expense to share' };
    const entry = await env.DB.prepare(
      `SELECT e.*, l.name AS list_name, payer.name AS payer_name
       FROM entries e JOIN lists l ON l.id = e.list_id
       LEFT JOIN users payer ON payer.id = e.payer_id
       WHERE e.id = ? AND e.list_id = ? AND e.deleted_at IS NULL`)
      .bind(entryId, cardListId).first();
    if (!entry) return { error: 'Expense not found', status: 404 };
    const memberIds = friendId ? [me.id, friendId] : [me.id];
    for (const memberId of memberIds) {
      const member = await env.DB.prepare(
        'SELECT 1 AS ok FROM list_members WHERE list_id = ? AND user_id = ?')
        .bind(cardListId, memberId).first();
      if (!member) return { error: 'This expense can be shared only with members of its list', status: 403 };
    }
    const payload = { entry_id: entry.id, list_id: cardListId, list_name: entry.list_name,
      description: entry.description, amount_paise: entry.amount_paise,
      category: entry.category, type: entry.type, payer_id: entry.payer_id,
      payer_name: entry.payer_name || 'Deleted user', entry_date: entry.entry_date };
    return { kind, payload,
      body: `Expense · ${entry.description} · ${rupeesText(entry.amount_paise)}` };
  }
  if (kind === 'payment_request') {
    const amount = Number(body.amount_paise);
    const targetId = friendId || String(body.target_user_id || '');
    const cardListId = listId || (body.list_id ? String(body.list_id) : null);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1000000000) {
      return { error: 'Enter a valid payment amount' };
    }
    if (!targetId || targetId === me.id) return { error: 'Choose who should pay' };
    const target = await env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(targetId).first();
    if (!target) return { error: 'User not found', status: 404 };
    if (cardListId) {
      for (const memberId of [me.id, targetId]) {
        const member = await env.DB.prepare(
          'SELECT 1 AS ok FROM list_members WHERE list_id = ? AND user_id = ?')
          .bind(cardListId, memberId).first();
        if (!member) return { error: 'Payment request can go only to a member of this list', status: 403 };
      }
    }
    const list = cardListId
      ? await env.DB.prepare('SELECT name FROM lists WHERE id = ?').bind(cardListId).first() : null;
    const payload = { amount_paise: amount, target_user_id: target.id,
      target_name: target.name, requester_id: me.id, requester_name: me.name,
      list_id: cardListId, list_name: list?.name || null,
      note: String(body.note || '').trim().slice(0, 200) };
    return { kind, payload, body: `Payment request · ${rupeesText(amount)}` };
  }
  return { error: 'Unsupported message type' };
}
export async function toggleReaction(env, table, messageId, userId, emoji) {
  if (!CHAT_REACTIONS.includes(emoji)) return { error: 'Choose a valid reaction' };
  const existing = await env.DB.prepare(
    `SELECT emoji FROM ${table} WHERE message_id = ? AND user_id = ?`)
    .bind(messageId, userId).first();
  if (existing?.emoji === emoji) {
    await env.DB.prepare(`DELETE FROM ${table} WHERE message_id = ? AND user_id = ?`)
      .bind(messageId, userId).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO ${table} (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji,
         created_at = excluded.created_at`)
      .bind(messageId, userId, emoji, now()).run();
  }
  const rows = [{ id: messageId }];
  await attachReactions(env, table, rows, userId);
  return { reactions: rows[0].reactions };
}
export const likePattern = (q) => '%' + q.replace(/[\%_]/g, (c) => '\\' + c) + '%';
export async function chatSummary(env, listId, userId) {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM chat_messages cm
         LEFT JOIN chat_reads cr ON cr.list_id = cm.list_id AND cr.user_id = ?
         LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
         WHERE cm.list_id = ? AND cm.deleted_at IS NULL AND cm.sender_id <> ?
           AND (cm.created_at > COALESCE(cr.last_read_created_at, 0)
             OR (cm.created_at = COALESCE(cr.last_read_created_at, 0)
               AND cm.id > COALESCE(cr.last_read_message_id, '')))
           AND (cm.created_at > COALESCE(cc.cleared_at, 0)
             OR (cm.created_at = COALESCE(cc.cleared_at, 0)
               AND cm.id > COALESCE(cc.cleared_message_id, '')))) AS unread_count,
       (SELECT cr2.last_read_created_at FROM chat_reads cr2
         WHERE cr2.list_id = ? AND cr2.user_id = ?) AS last_read_created_at,
       (SELECT CASE WHEN COUNT(*) = 0 THEN 0
          ELSE MIN(COALESCE(cr3.last_read_created_at, 0)) END
        FROM list_members lm3
        LEFT JOIN chat_reads cr3 ON cr3.list_id = lm3.list_id AND cr3.user_id = lm3.user_id
        WHERE lm3.list_id = ? AND lm3.user_id <> ?) AS seen_up_to_created_at,
       (SELECT COALESCE(mu.muted, 0) FROM chat_mutes mu WHERE mu.list_id = ? AND mu.user_id = ?) AS muted,
       (SELECT COALESCE(cc.hidden, 0) FROM chat_clears cc WHERE cc.list_id = ? AND cc.user_id = ?) AS hidden,
       lm.id AS last_message_id, lm.body AS last_message_body,
       lm.sender_id AS last_message_sender_id, lm.created_at AS last_message_at,
       lu.name AS last_message_sender_name,
       pm.id AS pin_id, pm.list_id AS pin_list_id, pm.sender_id AS pin_sender_id,
       pm.body AS pin_body, pm.kind AS pin_kind, pm.payload_json AS pin_payload_json,
       pm.reply_to_id AS pin_reply_to_id, pm.edited_at AS pin_edited_at,
       pm.created_at AS pin_created_at, pu.name AS pin_sender_name,
       pu.username AS pin_sender_username, prm.sender_id AS pin_reply_sender_id,
       prm.body AS pin_reply_body, prm.deleted_at AS pin_reply_deleted_at,
       pru.name AS pin_reply_sender_name
     FROM lists l
     LEFT JOIN chat_messages lm ON lm.id = (
       SELECT cm.id FROM chat_messages cm
       LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
       WHERE cm.list_id = ? AND cm.deleted_at IS NULL
         AND (cm.created_at > COALESCE(cc.cleared_at, 0)
           OR (cm.created_at = COALESCE(cc.cleared_at, 0)
             AND cm.id > COALESCE(cc.cleared_message_id, '')))
       ORDER BY cm.created_at DESC, cm.id DESC LIMIT 1)
     LEFT JOIN users lu ON lu.id = lm.sender_id
     LEFT JOIN chat_pins pin ON pin.list_id = l.id
     LEFT JOIN chat_clears pcc ON pcc.list_id = l.id AND pcc.user_id = ?
     LEFT JOIN chat_messages pm ON pm.id = pin.message_id AND pm.deleted_at IS NULL
       AND (pm.created_at > COALESCE(pcc.cleared_at, 0)
         OR (pm.created_at = COALESCE(pcc.cleared_at, 0)
           AND pm.id > COALESCE(pcc.cleared_message_id, '')))
     LEFT JOIN users pu ON pu.id = pm.sender_id
     LEFT JOIN chat_messages prm ON prm.id = pm.reply_to_id AND prm.list_id = pm.list_id
     LEFT JOIN users pru ON pru.id = prm.sender_id
     WHERE l.id = ?`)
    .bind(userId, userId, listId, userId, listId, userId, listId, userId,
      listId, userId, listId, userId, userId, listId, userId, listId).first();
  const pinned = row?.pin_id ? {
    id: row.pin_id, list_id: row.pin_list_id, sender_id: row.pin_sender_id,
    sender_name: row.pin_sender_name, sender_username: row.pin_sender_username,
    body: row.pin_body, kind: row.pin_kind, payload_json: row.pin_payload_json,
    reply_to_id: row.pin_reply_to_id, edited_at: row.pin_edited_at,
    created_at: row.pin_created_at, reply_sender_id: row.pin_reply_sender_id,
    reply_body: row.pin_reply_body, reply_deleted_at: row.pin_reply_deleted_at,
    reply_sender_name: row.pin_reply_sender_name,
  } : null;
  if (pinned) await attachReactions(env, 'chat_reactions', [pinned], userId);
  return {
    unread_count: Number(row?.unread_count || 0),
    last_read_created_at: Number(row?.last_read_created_at || 0),
    seen_up_to_created_at: Number(row?.seen_up_to_created_at || 0),
    muted: Boolean(row?.muted),
    hidden: Boolean(row?.hidden) && !row?.last_message_id,
    pinned_message: pinned ? chatMessageShape(pinned) : null,
    last_message: row?.last_message_id ? {
      id: row.last_message_id, body: row.last_message_body,
      sender_id: row.last_message_sender_id,
      sender_name: row.last_message_sender_name || 'Deleted user',
      created_at: row.last_message_at,
    } : null,
  };
}
export async function markChatRead(env, listId, userId, messageId = null) {
  const target = messageId
    ? await env.DB.prepare('SELECT id, created_at FROM chat_messages WHERE id = ? AND list_id = ?')
      .bind(messageId, listId).first()
    : await env.DB.prepare(`SELECT id, created_at FROM chat_messages WHERE list_id = ?
        ORDER BY created_at DESC, id DESC LIMIT 1`).bind(listId).first();
  const createdAt = target?.created_at || now();
  const id = target?.id || null;
  await env.DB.prepare(
    `INSERT INTO chat_reads (list_id, user_id, last_read_created_at, last_read_message_id, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(list_id, user_id) DO UPDATE SET
       last_read_created_at = MAX(last_read_created_at, excluded.last_read_created_at),
       last_read_message_id = CASE
         WHEN excluded.last_read_created_at > last_read_created_at THEN excluded.last_read_message_id
         WHEN excluded.last_read_created_at = last_read_created_at
           AND COALESCE(excluded.last_read_message_id, '') > COALESCE(last_read_message_id, '')
           THEN excluded.last_read_message_id
         ELSE last_read_message_id END,
       updated_at = excluded.updated_at`)
    .bind(listId, userId, createdAt, id, now()).run();
  return chatSummary(env, listId, userId);
}


// ---------- friend 1-on-1 DM ----------
export const dmPair = (a, b) => (a < b ? [a, b] : [b, a]);
export const dmMessageShape = (m) => ({
  id: m.id, sender_id: m.sender_id,
  sender_name: m.sender_name || 'Deleted user', sender_username: m.sender_username || null,
  client_uuid: m.client_uuid || null,
  body: m.deleted_at ? '' : m.body,
  kind: m.deleted_at ? 'text' : (m.kind || 'text'),
  payload: parseChatPayload(m),
  reply_to_id: m.reply_to_id || null, reply: chatReplyShape(m),
  reactions: m.reactions || [], edited_at: m.edited_at || null,
  deleted: Boolean(m.deleted_at), deleted_at: m.deleted_at || null,
  created_at: m.created_at,
});
export async function dmSummary(env, meId, friendId) {
  const [a, b] = dmPair(meId, friendId);
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM dm_messages dm
         LEFT JOIN dm_reads dr ON dr.user_id = ? AND dr.friend_id = ?
         LEFT JOIN dm_clears dc ON dc.user_id = ? AND dc.friend_id = ?
         WHERE dm.user_a = ? AND dm.user_b = ? AND dm.deleted_at IS NULL AND dm.sender_id <> ?
           AND (dm.created_at > COALESCE(dr.last_read_created_at, 0)
             OR (dm.created_at = COALESCE(dr.last_read_created_at, 0)
               AND dm.id > COALESCE(dr.last_read_message_id, '')))
           AND (dm.created_at > COALESCE(dc.cleared_at, 0)
             OR (dm.created_at = COALESCE(dc.cleared_at, 0)
               AND dm.id > COALESCE(dc.cleared_message_id, '')))) AS unread_count,
       (SELECT dr2.last_read_created_at FROM dm_reads dr2
         WHERE dr2.user_id = ? AND dr2.friend_id = ?) AS last_read_created_at,
       (SELECT dr3.last_read_created_at FROM dm_reads dr3
         WHERE dr3.user_id = ? AND dr3.friend_id = ?) AS seen_up_to_created_at,
       (SELECT COALESCE(mu.muted, 0) FROM dm_mutes mu WHERE mu.user_id = ? AND mu.friend_id = ?) AS muted,
       (SELECT COALESCE(dc.hidden, 0) FROM dm_clears dc WHERE dc.user_id = ? AND dc.friend_id = ?) AS hidden,
       lm.id AS last_message_id, lm.body AS last_message_body,
       lm.sender_id AS last_message_sender_id, lm.created_at AS last_message_at,
       lu.name AS last_message_sender_name,
       pm.id AS pin_id, pm.sender_id AS pin_sender_id, pm.body AS pin_body,
       pm.kind AS pin_kind, pm.payload_json AS pin_payload_json,
       pm.reply_to_id AS pin_reply_to_id, pm.edited_at AS pin_edited_at,
       pm.created_at AS pin_created_at, pu.name AS pin_sender_name,
       pu.username AS pin_sender_username, prm.sender_id AS pin_reply_sender_id,
       prm.body AS pin_reply_body, prm.deleted_at AS pin_reply_deleted_at,
       pru.name AS pin_reply_sender_name
     FROM users u
     LEFT JOIN dm_messages lm ON lm.id = (
       SELECT dm.id FROM dm_messages dm
       LEFT JOIN dm_clears dc ON dc.user_id = ? AND dc.friend_id = ?
       WHERE dm.user_a = ? AND dm.user_b = ? AND dm.deleted_at IS NULL
         AND (dm.created_at > COALESCE(dc.cleared_at, 0)
           OR (dm.created_at = COALESCE(dc.cleared_at, 0)
             AND dm.id > COALESCE(dc.cleared_message_id, '')))
       ORDER BY dm.created_at DESC, dm.id DESC LIMIT 1)
     LEFT JOIN users lu ON lu.id = lm.sender_id
     LEFT JOIN dm_pins pin ON pin.user_a = ? AND pin.user_b = ?
     LEFT JOIN dm_clears pdc ON pdc.user_id = ? AND pdc.friend_id = ?
     LEFT JOIN dm_messages pm ON pm.id = pin.message_id AND pm.deleted_at IS NULL
       AND (pm.created_at > COALESCE(pdc.cleared_at, 0)
         OR (pm.created_at = COALESCE(pdc.cleared_at, 0)
           AND pm.id > COALESCE(pdc.cleared_message_id, '')))
     LEFT JOIN users pu ON pu.id = pm.sender_id
     LEFT JOIN dm_messages prm ON prm.id = pm.reply_to_id
       AND prm.user_a = pm.user_a AND prm.user_b = pm.user_b
     LEFT JOIN users pru ON pru.id = prm.sender_id
     WHERE u.id = ?`)
    .bind(meId, friendId, meId, friendId, a, b, meId, meId, friendId,
      friendId, meId, meId, friendId, meId, friendId,
      meId, friendId, a, b, a, b, meId, friendId, friendId).first();
  const pinned = row?.pin_id ? {
    id: row.pin_id, sender_id: row.pin_sender_id, sender_name: row.pin_sender_name,
    sender_username: row.pin_sender_username, body: row.pin_body, kind: row.pin_kind,
    payload_json: row.pin_payload_json, reply_to_id: row.pin_reply_to_id,
    edited_at: row.pin_edited_at, created_at: row.pin_created_at,
    reply_sender_id: row.pin_reply_sender_id, reply_body: row.pin_reply_body,
    reply_deleted_at: row.pin_reply_deleted_at, reply_sender_name: row.pin_reply_sender_name,
  } : null;
  if (pinned) await attachReactions(env, 'dm_reactions', [pinned], meId);
  return {
    friend_id: friendId,
    unread_count: Number(row?.unread_count || 0),
    last_read_created_at: Number(row?.last_read_created_at || 0),
    seen_up_to_created_at: Number(row?.seen_up_to_created_at || 0),
    muted: Boolean(row?.muted),
    hidden: Boolean(row?.hidden) && !row?.last_message_id,
    pinned_message: pinned ? dmMessageShape(pinned) : null,
    last_message: row?.last_message_id ? {
      id: row.last_message_id, body: row.last_message_body,
      sender_id: row.last_message_sender_id,
      sender_name: row.last_message_sender_name || 'Deleted user',
      created_at: row.last_message_at,
    } : null,
  };
}
export async function markDmRead(env, meId, friendId, messageId = null) {
  const [a, b] = dmPair(meId, friendId);
  const target = messageId
    ? await env.DB.prepare('SELECT id, created_at FROM dm_messages WHERE id = ? AND user_a = ? AND user_b = ?')
      .bind(messageId, a, b).first()
    : await env.DB.prepare(`SELECT id, created_at FROM dm_messages WHERE user_a = ? AND user_b = ?
        ORDER BY created_at DESC, id DESC LIMIT 1`).bind(a, b).first();
  const createdAt = target?.created_at || now();
  await env.DB.prepare(
    `INSERT INTO dm_reads (user_id, friend_id, last_read_created_at, last_read_message_id, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, friend_id) DO UPDATE SET
       last_read_created_at = MAX(last_read_created_at, excluded.last_read_created_at),
       last_read_message_id = CASE
         WHEN excluded.last_read_created_at > last_read_created_at THEN excluded.last_read_message_id
         WHEN excluded.last_read_created_at = last_read_created_at
           AND COALESCE(excluded.last_read_message_id, '') > COALESCE(last_read_message_id, '')
           THEN excluded.last_read_message_id
         ELSE last_read_message_id END,
       updated_at = excluded.updated_at`)
    .bind(meId, friendId, createdAt, target?.id || null, now()).run();
  return dmSummary(env, meId, friendId);
}
export async function dmAccess(env, meId, friendId) {
  if (!friendId || friendId === meId) return null;
  const friend = await env.DB.prepare('SELECT id, name, username FROM users WHERE id = ?').bind(friendId).first();
  if (!friend) return null;
  const [f, blocked] = await Promise.all([
    friendshipBetween(env, meId, friendId), isBlockedEither(env, meId, friendId)]);
  if (!f || f.status !== 'accepted' || blocked) return null;
  return friend;
}
export async function deleteDmBetween(env, a, b) {
  const [x, y] = dmPair(a, b);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM dm_reactions WHERE message_id IN (SELECT id FROM dm_messages WHERE user_a = ? AND user_b = ?)').bind(x, y),
    env.DB.prepare('DELETE FROM dm_pins WHERE user_a = ? AND user_b = ?').bind(x, y),
    env.DB.prepare(`DELETE FROM dm_clears WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`).bind(a, b, b, a),
    env.DB.prepare('DELETE FROM dm_messages WHERE user_a = ? AND user_b = ?').bind(x, y),
    env.DB.prepare(`DELETE FROM dm_mutes WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`).bind(a, b, b, a),
    env.DB.prepare(`DELETE FROM dm_reads
      WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`).bind(a, b, b, a),
  ]);
}

