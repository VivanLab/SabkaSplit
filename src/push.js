import { parseChatPayload, rupeesText } from './chat.js';
import { GOOGLE_ONLY, now, verifyPassword } from './core.js';
import { sendWebPush, vapidConfigured } from './webpush.js';

// ---------- Web Push ----------
export const pushText = (value, max = 120) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 3) + '…' : text;
};
export const pushPreview = (row, senderName = '', { inList = false } = {}) => {
  const card = parseChatPayload(row) || {};
  let text;
  if (row.kind === 'expense') {
    const detail = [pushText(card.description || 'Expense', 70),
      card.amount_paise ? rupeesText(card.amount_paise) : ''].filter(Boolean).join(' · ');
    text = inList ? `${senderName} shared an expense: ${detail}` : `Shared an expense: ${detail}`;
  } else if (row.kind === 'payment_request') {
    const detail = [card.amount_paise ? rupeesText(card.amount_paise) : '',
      pushText(card.note || '', 60)].filter(Boolean).join(' · ');
    text = inList ? `${senderName} requested payment: ${detail}` : `Payment request: ${detail}`;
  } else {
    text = inList ? `${senderName}: ${pushText(row.body || 'New message')}` : pushText(row.body || 'New message');
  }
  return pushText(text, 140);
};
export async function deliverPush(env, userIds, payload) {
  if (!vapidConfigured(env) || !userIds.length) return 0;
  const marks = userIds.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${marks})`)
    .bind(...userIds).all();
  const outcomes = await Promise.allSettled(results.map(async (sub) => {
    const sent = await sendWebPush(env,
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
    if (sent.gone) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
    }
    return sent.status >= 200 && sent.status < 300 ? 1 : 0;
  }));
  return outcomes.reduce((n, o) => n + (o.status === 'fulfilled' ? o.value : 0), 0);
}
// Push preferences: master is account-level (users.push_notifications_enabled,
// default ON). Individual list/DM OFF is exactly the existing Safe Chat mute
// (chat_mutes/dm_mutes), so Settings and in-chat Mute can never disagree.
// No mute row = ON, including every newly created/joined list or DM.
export async function getPushPreferences(env, userId) {
  const [user, { results: lists }, { results: dms }] = await Promise.all([
    env.DB.prepare('SELECT push_notifications_enabled FROM users WHERE id = ?')
      .bind(userId).first(),
    env.DB.prepare(
      `SELECT l.id, l.name, l.icon, l.color,
              CASE WHEN EXISTS (SELECT 1 FROM chat_mutes mu
                WHERE mu.list_id = l.id AND mu.user_id = ? AND mu.muted = 1)
                THEN 1 ELSE 0 END AS muted
       FROM lists l JOIN list_members lm ON lm.list_id = l.id
       WHERE lm.user_id = ? AND COALESCE(l.kind, 'split') = 'split'
       ORDER BY l.created_at DESC, l.name`).bind(userId, userId).all(),
    env.DB.prepare(
      `SELECT u.id AS friend_id, u.name, u.username,
              CASE WHEN EXISTS (SELECT 1 FROM dm_mutes mu
                WHERE mu.user_id = ? AND mu.friend_id = u.id AND mu.muted = 1)
                THEN 1 ELSE 0 END AS muted
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ?
         THEN f.addressee_id ELSE f.requester_id END
       WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
         AND NOT EXISTS (SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
              OR (b.blocker_id = u.id AND b.blocked_id = ?))
       ORDER BY u.name`).bind(userId, userId, userId, userId, userId, userId).all(),
  ]);
  return {
    master_enabled: user?.push_notifications_enabled !== 0,
    lists: lists.map((l) => ({ ...l, muted: Boolean(l.muted), enabled: !l.muted })),
    dms: dms.map((d) => ({ ...d, muted: Boolean(d.muted), enabled: !d.muted })),
  };
}

export async function updatePushPreference(env, userId, body) {
  const hasMaster = typeof body?.master_enabled === 'boolean';
  const hasList = typeof body?.list_id === 'string' && typeof body?.enabled === 'boolean';
  const hasDm = typeof body?.friend_id === 'string' && typeof body?.enabled === 'boolean';
  if ([hasMaster, hasList, hasDm].filter(Boolean).length !== 1) {
    return { error: 'Choose one notification setting to change' };
  }
  if (hasMaster) {
    await env.DB.prepare(
      'UPDATE users SET push_notifications_enabled = ? WHERE id = ?')
      .bind(body.master_enabled ? 1 : 0, userId).run();
  } else if (hasList) {
    const member = await env.DB.prepare(
      `SELECT 1 AS ok FROM list_members lm JOIN lists l ON l.id = lm.list_id
       WHERE lm.list_id = ? AND lm.user_id = ? AND COALESCE(l.kind, 'split') = 'split'`)
      .bind(body.list_id, userId).first();
    if (!member) return { error: 'You are not a member of this list', status: 403 };
    if (body.enabled) {
      // ON is the default: store nothing.
      await env.DB.prepare('DELETE FROM chat_mutes WHERE list_id = ? AND user_id = ?')
        .bind(body.list_id, userId).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO chat_mutes (list_id, user_id, muted, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(list_id, user_id) DO UPDATE SET muted = 1,
           updated_at = excluded.updated_at`)
        .bind(body.list_id, userId, now()).run();
    }
  } else {
    const friend = await env.DB.prepare(
      `SELECT 1 AS ok FROM friendships
       WHERE status = 'accepted'
         AND ((requester_id = ? AND addressee_id = ?)
           OR (addressee_id = ? AND requester_id = ?))`)
      .bind(userId, body.friend_id, userId, body.friend_id).first();
    if (!friend) return { error: 'This person is not in your friends', status: 403 };
    if (body.enabled) {
      await env.DB.prepare('DELETE FROM dm_mutes WHERE user_id = ? AND friend_id = ?')
        .bind(userId, body.friend_id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO dm_mutes (user_id, friend_id, muted, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(user_id, friend_id) DO UPDATE SET muted = 1,
           updated_at = excluded.updated_at`)
        .bind(userId, body.friend_id, now()).run();
    }
  }
  return { preferences: await getPushPreferences(env, userId) };
}

export async function pushListMessage(env, listId, sender, row) {
  const { results } = await env.DB.prepare(
    `SELECT lm.user_id, l.name AS list_name FROM list_members lm
     JOIN lists l ON l.id = lm.list_id
     JOIN users recipient ON recipient.id = lm.user_id
     WHERE lm.list_id = ? AND lm.user_id <> ?
       AND COALESCE(recipient.push_notifications_enabled, 1) = 1
       AND NOT EXISTS (SELECT 1 FROM chat_mutes mu WHERE mu.list_id = lm.list_id
         AND mu.user_id = lm.user_id AND mu.muted = 1)
       AND NOT EXISTS (SELECT 1 FROM chat_clears cc WHERE cc.list_id = lm.list_id
         AND cc.user_id = lm.user_id AND cc.hidden = 1)`)
    .bind(listId, sender.id).all();
  if (!results.length) return;
  await deliverPush(env, results.map((r) => r.user_id), {
    title: results[0].list_name,
    body: pushPreview(row, sender.name, { inList: true }), tag: 'list-' + listId, renotify: true,
    url: `/?chat=list&list=${encodeURIComponent(listId)}`,
  });
}
export async function pushDmMessage(env, friendId, sender, row) {
  const allowed = await env.DB.prepare(
    `SELECT 1 AS ok FROM friendships f
     JOIN users recipient ON recipient.id = ?
     WHERE COALESCE(recipient.push_notifications_enabled, 1) = 1
       AND f.status = 'accepted'
       AND ((f.requester_id = ? AND f.addressee_id = ?)
         OR (f.addressee_id = ? AND f.requester_id = ?))
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = ?)
            OR (b.blocker_id = ? AND b.blocked_id = ?))
       AND NOT EXISTS (SELECT 1 FROM dm_mutes mu
         WHERE mu.user_id = ? AND mu.friend_id = ? AND mu.muted = 1)
       AND NOT EXISTS (SELECT 1 FROM dm_clears dc
         WHERE dc.user_id = ? AND dc.friend_id = ? AND dc.hidden = 1)`)
    .bind(friendId, sender.id, friendId, sender.id, friendId,
      friendId, sender.id, sender.id, friendId,
      friendId, sender.id, friendId, sender.id).first();
  if (!allowed) return;
  await deliverPush(env, [friendId], {
    title: sender.name, body: pushPreview(row, sender.name), tag: 'dm-' + sender.id, renotify: true,
    url: `/?chat=dm&friend=${encodeURIComponent(sender.id)}`,
  });
}
// Settlement events are not chat messages: no Safe Chat card is created.
// Recipients are chosen by the settlement route (payer/receiver/marker/
// objectors as appropriate, never the actor). This helper only enforces the
// account master switch and the per-list switch/mute before delivery. It
// deliberately does not respect chat clear/hidden state, because clearing a
// chat must not hide a money objection.
export async function settlementPushRecipientIds(env, listId, recipientIds) {
  const wanted = [...new Set((recipientIds || []).filter(Boolean))];
  if (!listId || !wanted.length) return [];
  const marks = wanted.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT lm.user_id, l.name AS list_name FROM list_members lm
     JOIN lists l ON l.id = lm.list_id
     JOIN users recipient ON recipient.id = lm.user_id
     WHERE lm.list_id = ? AND lm.user_id IN (${marks})
       AND COALESCE(recipient.push_notifications_enabled, 1) = 1
       AND NOT EXISTS (SELECT 1 FROM chat_mutes mu WHERE mu.list_id = lm.list_id
         AND mu.user_id = lm.user_id AND mu.muted = 1)`)
    .bind(listId, ...wanted).all();
  return results;
}
export async function pushSettlementEvent(env, {
  listId, listName, recipientIds, title, body, tag,
} = {}) {
  const results = await settlementPushRecipientIds(env, listId, recipientIds);
  if (!results.length) return 0;
  return deliverPush(env, results.map((r) => r.user_id), {
    title: pushText(title || listName || results[0].list_name || 'SabkaSplit', 80),
    body: pushText(body || 'Settlement updated', 140),
    tag: tag || ('settlement-' + listId),
    renotify: true,
    url: `/?settlement=list&list=${encodeURIComponent(listId)}`,
  });
}
export const queuePush = (ctx, promise) => {
  const safe = Promise.resolve(promise).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(safe);
  return safe;
};

// ---------- API ----------
// ---------- Safe Chat PIN lock ----------
// Optional 4-digit PIN (Account -> Safe Chat lock). Hash only at rest
// (PBKDF2, same as password). Wrong tries: 5 in 15 minutes, then locked
// out for the rest of the window. Forgot PIN: account password or
// recovery code clears it; Google-only accounts clear it only within
// 10 minutes of a fresh sign-in (log out, sign in again, then reset).
export const PIN_RE = /^\d{4}$/;
export const PIN_MAX_WRONG = 5;
export const PIN_WINDOW_MS = 15 * 60 * 1000;
export const PIN_SCOPES = { 'safe-chat': 'safe_chat_pin_hash', app: 'app_pin_hash' };
export async function pinWrongState(env, userId, scope = 'safe-chat') {
  const row = await env.DB.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?')
    .bind(`${scope}-pin:${userId}`).first();
  if (!row || now() - row.window_start > PIN_WINDOW_MS) return { wrong: 0, retryAfter: 0 };
  return { wrong: row.count,
    retryAfter: row.count >= PIN_MAX_WRONG
      ? Math.max(1, Math.ceil((row.window_start + PIN_WINDOW_MS - now()) / 1000)) : 0 };
}
export async function recordPinWrong(env, userId, scope = 'safe-chat') {
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ? - window_start > ? THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN ? - window_start > ? THEN ? ELSE window_start END
     RETURNING count`)
    .bind(`${scope}-pin:${userId}`, t, t, PIN_WINDOW_MS, t, PIN_WINDOW_MS, t).first();
  return row.count;
}
export const clearPinWrong = (env, userId, scope = 'safe-chat') => env.DB.prepare(
  'DELETE FROM rate_limits WHERE key = ?').bind(`${scope}-pin:${userId}`).run();
// Returns true when the supplied current PIN (or account password) proves
// ownership for change/remove. Wrong PIN tries count toward the lockout.
export async function provePinOwnership(env, me, body, scope = 'safe-chat') {
  const column = PIN_SCOPES[scope] || PIN_SCOPES['safe-chat'];
  const user = await env.DB.prepare(
    `SELECT password_hash, ${column} AS pin_hash FROM users WHERE id = ?`).bind(me.id).first();
  if (!user?.pin_hash) return { ok: true, user };
  const currentPin = String(body.current_pin || '');
  if (PIN_RE.test(currentPin)) {
    if (await verifyPassword(currentPin, user.pin_hash)) return { ok: true, user };
    const wrong = await recordPinWrong(env, me.id, scope);
    return { ok: false, user, error: 'Current PIN is wrong', attemptsLeft: Math.max(0, PIN_MAX_WRONG - wrong) };
  }
  const password = String(body.password || '');
  if (password && user.password_hash !== GOOGLE_ONLY
    && await verifyPassword(password, user.password_hash)) return { ok: true, user };
  return { ok: false, user, error: 'Enter your current PIN or account password' };
}

