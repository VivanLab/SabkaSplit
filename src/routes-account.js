import { appConfig } from './config.js';
import { cashBooks, cashEntries, listsWithBalances } from './books.js';
import { chatMessageShape, dmMessageShape } from './chat.js';
import { GOOGLE_ONLY, b64, bad, createSession, eraseAccount, hashPassword, isAdminUser, json, now, publicUser, rateLimit, sha256Hex, uid, verifyPassword } from './core.js';
import { PIN_MAX_WRONG, PIN_RE, PIN_SCOPES, clearPinWrong, deliverPush, getPushPreferences, pinWrongState, provePinOwnership, recordPinWrong, updatePushPreference } from './push.js';
import { RESERVED_USERNAMES, cleanUsername, listEntries, listMembers, logHistory, normalizeMobileNumber, usernameTaken, validUpi, validUsername } from './users.js';
import { unb64url, vapidConfigured } from './webpush.js';

export async function handleAccountRoutes({ request, env, url, ctx, path, method, body, me }) {
  if (path === '/api/logout' && method === 'POST') {
    const cookie = request.headers.get('cookie') || '';
    const match = cookie.match(/tk_session=([^;]+)/);
    if (match) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(match[1])).run();
    return json({ ok: true }, 200, { 'set-cookie': 'tk_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
  }
  if (path === '/api/me' && method === 'GET') return json({ user: publicUser(me, env) });
  // One call for app boot: config + user + lists (was 3 sequential calls).
  if (path === '/api/bootstrap' && method === 'GET') {
    const lists = await listsWithBalances(env, me.id);
    return json({ ...appConfig(env),
      user: publicUser(me, env), lists,
      // Additive (old clients ignore it): viewer's net across all lists.
      // Client still sums merged lists so offline pending entries adjust it.
      overall_net_paise: lists.reduce((sum, l) => sum + l.my_net_paise, 0) });
  }
  // Owner-only Admin: account counts/details only. Password/hash, recovery,
  // UPI ID and hisaab amounts kabhi return nahi hote. ADMIN_EMAILS secret
  // set na ho to koi admin nahi; non-admin ko seedha 403.
  if (path === '/api/admin/accounts' && method === 'GET') {
    if (!isAdminUser(env, me)) return bad('Admin access only', 403);
    if (!(await rateLimit(env, `admin-accounts:${me.id}`, 60, 60 * 60 * 1000))) {
      return bad('Too many admin requests. Try again in an hour.', 429);
    }
    const t = now();
    const day = 24 * 60 * 60 * 1000;
    const notDeleted = "email NOT LIKE 'deleted-%@deleted.travelkhata.invalid'";
    const [stats, accountsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS total_accounts,
           COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS new_today,
           COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS new_7_days,
           COALESCE(SUM(CASE WHEN last_active_at >= ? THEN 1 ELSE 0 END), 0) AS active_30_days
         FROM users WHERE ${notDeleted}`)
        .bind(t - day, t - 7 * day, t - 30 * day).first(),
      env.DB.prepare(
        `SELECT u.id, u.name, u.username, u.email, u.created_at, u.last_active_at,
           CASE WHEN u.google_sub IS NOT NULL THEN 1 ELSE 0 END AS google,
           CASE WHEN u.password_hash = '${'GOOGLE_ONLY'}' THEN 0 ELSE 1 END AS pw_login,
           CASE WHEN u.email_verified_at IS NOT NULL THEN 1 ELSE 0 END AS email_verified,
           CASE WHEN u.app_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS app_lock,
           CASE WHEN u.safe_chat_pin_hash IS NOT NULL THEN 1 ELSE 0 END AS safe_chat_lock,
           (SELECT COUNT(*) FROM list_members m JOIN lists l ON l.id = m.list_id
             WHERE m.user_id = u.id AND COALESCE(l.kind,'split') <> 'cashbook') AS lists_count,
           (SELECT COUNT(*) FROM list_members m JOIN lists l ON l.id = m.list_id
             WHERE m.user_id = u.id AND l.kind = 'cashbook') AS cashbooks_count,
           (SELECT COUNT(*) FROM entries e WHERE e.created_by = u.id AND e.deleted_at IS NULL) AS entries_count,
           (SELECT COUNT(*) FROM cash_entries c WHERE c.created_by = u.id AND c.deleted_at IS NULL) AS cash_entries_count
         FROM users u WHERE u.${notDeleted}
         ORDER BY u.created_at DESC, u.id DESC LIMIT 500`).all(),
    ]);
    return json({
      stats: {
        total_accounts: Number(stats?.total_accounts || 0),
        new_today: Number(stats?.new_today || 0),
        new_7_days: Number(stats?.new_7_days || 0),
        active_30_days: Number(stats?.active_30_days || 0),
      },
      accounts: accountsRes.results.map((u) => ({
        id: u.id, name: u.name, username: u.username || null, email: u.email,
        created_at: u.created_at, last_active_at: u.last_active_at || null,
        google: Boolean(u.google), pw_login: Boolean(u.pw_login),
        email_verified: Boolean(u.email_verified),
        app_lock: Boolean(u.app_lock), safe_chat_lock: Boolean(u.safe_chat_lock),
        lists_count: Number(u.lists_count || 0),
        cashbooks_count: Number(u.cashbooks_count || 0),
        entries_count: Number(u.entries_count || 0),
        cash_entries_count: Number(u.cash_entries_count || 0),
      })),
      generated_at: t,
    });
  }

  const adminDeleteMatch = path.match(/^\/api\/admin\/accounts\/([^/]+)$/);
  if (adminDeleteMatch && method === 'DELETE') {
    if (!isAdminUser(env, me)) return bad('Admin access only', 403);
    if (!(await rateLimit(env, `admin-delete:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many admin deletes. Try again in an hour.', 429);
    }
    const targetId = decodeURIComponent(adminDeleteMatch[1]);
    const target = await env.DB.prepare('SELECT id, name, email FROM users WHERE id = ?').bind(targetId).first();
    if (!target || target.email.startsWith('deleted-')) return bad('Account not found', 404);
    if (target.id === me.id) return bad('You cannot delete your own admin account', 400);
    if (isAdminUser(env, target)) return bad('Admin accounts cannot be deleted here', 400);
    if (String(body.confirm_email || '').trim().toLowerCase() !== target.email.toLowerCase()) {
      return bad('Type the exact email to confirm deletion', 400);
    }
    // Audit: shared lists me history row (solo lists erase ke saath jayengi).
    const { results: shared } = await env.DB.prepare(
      `SELECT m.list_id FROM list_members m WHERE m.user_id = ?
       AND (SELECT COUNT(*) FROM list_members x WHERE x.list_id = m.list_id) > 1`).bind(target.id).all();
    for (const m of shared) {
      await logHistory(env, m.list_id, me.id, 'member', `Admin deleted account ${target.name}`);
    }
    await eraseAccount(env, target.id);
    return json({ ok: true, deleted: target.id });
  }

  if (path === '/api/me' && method === 'PATCH') {
    const name = String(body.name ?? me.name).trim();
    const upiId = body.upi_id === undefined ? me.upi_id : (String(body.upi_id).trim() || null);
    const mobileNumber = body.mobile_number === undefined ? (me.mobile_number || null) : normalizeMobileNumber(body.mobile_number);
    const username = body.username === undefined ? me.username : cleanUsername(body.username);
    if (name.length < 2) return bad('Enter your name');
    if (!validUpi(upiId)) return bad('That UPI ID does not look right (e.g. name@okaxis)');
    if (mobileNumber === undefined) return bad('That mobile number does not look right (e.g. 98765 43210 or +91 98765 43210)');
    if (!validUsername(username || '')) return bad('Username must be 3-20 characters: small letters, numbers or _');
    if (RESERVED_USERNAMES.has(username)) return bad('That username is not available', 409);
    if (await usernameTaken(env, username, me.id)) return bad('That username is taken. Try another one.', 409);
    await env.DB.prepare('UPDATE users SET name = ?, upi_id = ?, mobile_number = ?, username = ? WHERE id = ?').bind(name, upiId, mobileNumber, username, me.id).run();
    return json({ user: { ...publicUser(me, env), name, upi_id: upiId, mobile_number: mobileNumber, username } });
  }

  if (path === '/api/me/password' && method === 'POST') {
    const user = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(me.id).first();
    if (!user || user.password_hash === GOOGLE_ONLY) {
      return bad('This account uses Google sign-in, so there is no password to change');
    }
    if (!(await rateLimit(env, `password-change:${me.id}`, 10, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const current = String(body.current_password || '');
    const next = String(body.new_password || '');
    if (next.length < 8) return bad('New password must be at least 8 characters');
    if (!(await verifyPassword(current, user.password_hash))) return bad('Current password is wrong', 401);
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(await hashPassword(next), me.id).run();
    // Sign out everywhere else; this device gets a fresh session.
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(me.id).run();
    const cookie = await createSession(env, me.id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }


  // ----- PIN locks: Safe Chat + Full app (independent PINs) -----
  const pinMatch = path.match(/^\/api\/me\/(safe-chat|app)-pin(\/verify|\/reset)?$/);
  if (pinMatch) {
    const scope = pinMatch[1]; const column = PIN_SCOPES[scope];
    const flag = scope === 'app' ? 'app_lock' : 'safe_chat_lock';
    const sub = pinMatch[2] || '';
    if (sub === '/verify' && method === 'POST') {
      const user = await env.DB.prepare(
        `SELECT ${column} AS pin_hash FROM users WHERE id = ?`).bind(me.id).first();
      if (!user?.pin_hash) return json({ ok: true, [flag]: false });
      const state = await pinWrongState(env, me.id, scope);
      if (state.retryAfter) {
        return json({ error: 'Too many wrong PIN attempts. Try again later.',
          retry_after_seconds: state.retryAfter }, 429, { 'retry-after': String(state.retryAfter) });
      }
      const pin = String(body.pin || '');
      if (!PIN_RE.test(pin) || !(await verifyPassword(pin, user.pin_hash))) {
        const wrong = await recordPinWrong(env, me.id, scope);
        return json({ error: 'Wrong PIN', attempts_left: Math.max(0, PIN_MAX_WRONG - wrong) }, 401);
      }
      await clearPinWrong(env, me.id, scope);
      return json({ ok: true, [flag]: true });
    }
    if (sub === '' && method === 'POST') {
      if (!(await rateLimit(env, `${scope}-pin-set:${me.id}`, 10, 60 * 60 * 1000))) {
        return bad('Too many attempts. Try again in an hour.', 429);
      }
      const pin = String(body.pin || '');
      if (!PIN_RE.test(pin)) return bad('PIN must be exactly 4 digits');
      const proof = await provePinOwnership(env, me, body, scope);
      if (!proof.ok) return json({ error: proof.error, attempts_left: proof.attemptsLeft }, 401);
      await env.DB.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`)
        .bind(await hashPassword(pin), me.id).run();
      await clearPinWrong(env, me.id, scope);
      return json({ ok: true, [flag]: true });
    }
    if (sub === '' && method === 'DELETE') {
      if (!(await rateLimit(env, `${scope}-pin-set:${me.id}`, 10, 60 * 60 * 1000))) {
        return bad('Too many attempts. Try again in an hour.', 429);
      }
      const proof = await provePinOwnership(env, me, body, scope);
      if (!proof.ok) return json({ error: proof.error, attempts_left: proof.attemptsLeft }, 401);
      await env.DB.prepare(`UPDATE users SET ${column} = NULL WHERE id = ?`).bind(me.id).run();
      await clearPinWrong(env, me.id, scope);
      return json({ ok: true, [flag]: false });
    }
    if (sub === '/reset' && method === 'POST') {
      // Forgot PIN: account password or recovery code clears it.
      // Google-only: only within 10 minutes of a fresh sign-in.
      if (!(await rateLimit(env, `${scope}-pin-reset:${me.id}`, 5, 60 * 60 * 1000))) {
        return bad('Too many attempts. Try again in an hour.', 429);
      }
      const user = await env.DB.prepare(
        `SELECT password_hash, recovery_hash, ${column} AS pin_hash FROM users WHERE id = ?`)
        .bind(me.id).first();
      if (!user?.pin_hash) return json({ ok: true, [flag]: false });
      let proved = false;
      const password = String(body.password || '');
      const code = String(body.recovery_code || '').trim().toUpperCase();
      if (password && user.password_hash !== GOOGLE_ONLY) {
        proved = await verifyPassword(password, user.password_hash);
      } else if (code && user.recovery_hash !== GOOGLE_ONLY) {
        proved = await verifyPassword(code, user.recovery_hash);
      } else if (user.password_hash === GOOGLE_ONLY) {
        const cookie = request.headers.get('cookie') || '';
        const match = cookie.match(/tk_session=([^;]+)/);
        if (match) {
          const sess = await env.DB.prepare(
            'SELECT created_at FROM sessions WHERE token_hash = ? AND user_id = ?')
            .bind(await sha256Hex(match[1]), me.id).first();
          proved = Boolean(sess && now() - sess.created_at < 10 * 60 * 1000);
        }
      }
      if (!proved) {
        return bad(user.password_hash === GOOGLE_ONLY
          ? 'For safety, log out, sign in with Google again, then reset the PIN within 10 minutes'
          : 'Enter your account password or recovery code to reset the PIN', 401);
      }
      await env.DB.prepare(`UPDATE users SET ${column} = NULL WHERE id = ?`).bind(me.id).run();
      await clearPinWrong(env, me.id, scope);
      return json({ ok: true, [flag]: false });
    }
  }

  if (path === '/api/me/export.json' && method === 'GET') {
    const lists = await listsWithBalances(env, me.id);
    const outLists = [];
    for (const l of lists) {
      const [members, entries, { results: photos },
        { results: settlements }, { results: settlementObjections }, { results: history }, { results: chatMessages },
        { results: importBatches }] = await Promise.all([
        listMembers(env, l.id, { includeMobile: false }), listEntries(env, l.id),
        env.DB.prepare('SELECT entry_id, mime, byte_size, width, height, data FROM entry_photos WHERE list_id = ?').bind(l.id).all(),
        env.DB.prepare('SELECT * FROM settlements WHERE list_id = ? ORDER BY created_at').bind(l.id).all(),
        env.DB.prepare('SELECT * FROM settlement_objections WHERE list_id = ? ORDER BY created_at').bind(l.id).all(),
        env.DB.prepare("SELECT h.*, u.name AS actor_name, u.username AS actor_username FROM history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.list_id = ? AND h.action <> 'chat_message' ORDER BY h.created_at").bind(l.id).all(),
        env.DB.prepare(`SELECT cm.*, u.name AS sender_name, u.username AS sender_username,
            rm.sender_id AS reply_sender_id, rm.body AS reply_body,
            rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name
          FROM chat_messages cm LEFT JOIN users u ON u.id = cm.sender_id
          LEFT JOIN chat_messages rm ON rm.id = cm.reply_to_id AND rm.list_id = cm.list_id
          LEFT JOIN users ru ON ru.id = rm.sender_id
          LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
          WHERE cm.list_id = ?
            AND (cm.created_at > COALESCE(cc.cleared_at, 0)
              OR (cm.created_at = COALESCE(cc.cleared_at, 0)
                AND cm.id > COALESCE(cc.cleared_message_id, '')))
          ORDER BY cm.created_at, cm.id`).bind(me.id, l.id).all(),
        env.DB.prepare('SELECT id, file_name, source_format, row_count, imported_count, duplicate_count, skipped_count, created_at, undone_at, kind, status, completed_at, completed_by_id FROM import_batches WHERE list_id = ? ORDER BY created_at').bind(l.id).all(),
      ]);
      const photoByEntry = new Map(photos.map((p) => [p.entry_id, {
        mime: p.mime, byte_size: p.byte_size, width: p.width, height: p.height,
        data_base64: b64(p.data instanceof Uint8Array ? p.data : new Uint8Array(p.data)),
      }]));
      for (const e of entries) if (photoByEntry.has(e.id)) e.photo = photoByEntry.get(e.id);
      outLists.push({ ...l, members, entries, settlements, settlement_objections: settlementObjections, history, import_batches: importBatches, chat_messages: chatMessages.map(chatMessageShape) });
    }
    const { results: dmRows } = await env.DB.prepare(
      `SELECT dm.*, u.name AS sender_name, u.username AS sender_username,
              rm.sender_id AS reply_sender_id, rm.body AS reply_body,
              rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name,
              CASE WHEN dm.user_a = ? THEN dm.user_b ELSE dm.user_a END AS friend_id
       FROM dm_messages dm LEFT JOIN users u ON u.id = dm.sender_id
       LEFT JOIN dm_messages rm ON rm.id = dm.reply_to_id
         AND rm.user_a = dm.user_a AND rm.user_b = dm.user_b
       LEFT JOIN users ru ON ru.id = rm.sender_id
       LEFT JOIN dm_clears dc ON dc.user_id = ?
         AND dc.friend_id = CASE WHEN dm.user_a = ? THEN dm.user_b ELSE dm.user_a END
       WHERE (dm.user_a = ? OR dm.user_b = ?)
         AND (dm.created_at > COALESCE(dc.cleared_at, 0)
           OR (dm.created_at = COALESCE(dc.cleared_at, 0)
             AND dm.id > COALESCE(dc.cleared_message_id, '')))
       ORDER BY dm.created_at, dm.id`)
      .bind(me.id, me.id, me.id, me.id, me.id).all();
    const payload = {
      app: 'SabkaSplit', exported_at: new Date().toISOString(),
      user: publicUser(me, env), lists: outLists,
      direct_messages: dmRows.map((m) => ({ ...dmMessageShape(m), friend_id: m.friend_id })),
      cashbooks: await Promise.all((await cashBooks(env, me.id, new Date().toISOString().slice(0, 10))).map(async (b) => {
        const [members, entries, { results: photos }, { results: history }, { results: importBatches }] = await Promise.all([
          listMembers(env, b.id, { includeMobile: false }), cashEntries(env, b.id),
          env.DB.prepare('SELECT entry_id, mime, byte_size, width, height, data FROM cash_entry_photos WHERE list_id = ?').bind(b.id).all(),
          env.DB.prepare('SELECT h.*, u.name AS actor_name FROM history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.list_id=? ORDER BY h.created_at').bind(b.id).all(),
          env.DB.prepare('SELECT id, file_name, source_format, row_count, imported_count, duplicate_count, skipped_count, created_at, undone_at, kind, status, completed_at, completed_by_id FROM import_batches WHERE list_id = ? ORDER BY created_at').bind(b.id).all(),
        ]);
        const byEntry = new Map(photos.map((ph) => [ph.entry_id, { mime: ph.mime, byte_size: ph.byte_size, width: ph.width, height: ph.height, data_base64: b64(ph.data instanceof Uint8Array ? ph.data : new Uint8Array(ph.data)) }]));
        for (const e of entries) if (byEntry.has(e.id)) e.photo = byEntry.get(e.id);
        return { ...b, members, entries, history, import_batches: importBatches };
      })),
    };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="sabkasplit-my-data.json"',
        'cache-control': 'no-store',
      },
    });
  }

  if (path === '/api/me' && method === 'DELETE') {
    // Real account deletion with shared-ledger safety: personal data is
    // erased and the account is tombstoned as "Deleted user" so other
    // members' balances/history do not silently change. Sole-member lists
    // are deleted outright; owned shared lists pass to the next member.
    if (String(body.confirm || '') !== 'DELETE') return bad('Type DELETE to confirm account deletion');
    if (!(await rateLimit(env, `delete-account:${me.id}`, 5, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(me.id).first();
    if (user.password_hash === GOOGLE_ONLY) {
      if (String(body.confirm_email || '').trim().toLowerCase() !== me.email) {
        return bad('Type your account email to confirm deletion', 401);
      }
    } else if (!(await verifyPassword(String(body.password || ''), user.password_hash))) {
      return bad('Password is wrong', 401);
    }
    await eraseAccount(env, me.id);
    return json({ ok: true, deleted: true }, 200,
      { 'set-cookie': 'tk_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0' });
  }


  if (path === '/api/push/preferences' && method === 'GET') {
    return json({ preferences: await getPushPreferences(env, me.id) });
  }
  if (path === '/api/push/preferences' && method === 'PATCH') {
    if (!(await rateLimit(env, `push-preferences:${me.id}`, 120, 60 * 60 * 1000))) {
      return bad('Too many notification changes. Try again in an hour.', 429);
    }
    const out = await updatePushPreference(env, me.id, body);
    if (out.error) return bad(out.error, out.status || 400);
    return json({ ok: true, preferences: out.preferences });
  }

  if (path === '/api/push/test' && method === 'POST') {
    if (!vapidConfigured(env)) return bad('Phone notifications are not active yet', 503);
    if (!(await rateLimit(env, `push-test:${me.id}`, 10, 60 * 60 * 1000))) {
      return bad('Too many test notifications. Try again later.', 429);
    }
    const preferences = await getPushPreferences(env, me.id);
    if (!preferences.master_enabled) {
      return json({ ok: true, sent: 0, master_enabled: false,
        message: 'Push notifications are off in Settings. Turn the master switch on, then send a test.' });
    }
    const sent = await deliverPush(env, [me.id], {
      title: 'SabkaSplit', body: 'Phone notifications are working ✓',
      tag: 'sabkasplit-test', url: '/',
    });
    return json({ ok: true, sent, master_enabled: true });
  }

  // ----- Web Push subscriptions -----
  if (path === '/api/push/subscriptions' && ['POST', 'DELETE'].includes(method)) {
    const endpoint = String(body.endpoint || '').trim();
    if (method === 'DELETE') {
      if (endpoint) await env.DB.prepare(
        'DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
        .bind(me.id, endpoint).run();
      return json({ ok: true });
    }
    if (!vapidConfigured(env)) return bad('Phone notifications are not active yet', 503);
    let parsed;
    try { parsed = new URL(endpoint); } catch { return bad('Invalid notification subscription'); }
    const p256dh = String(body.keys?.p256dh || '').trim();
    const auth = String(body.keys?.auth || '').trim();
    let keyBytes, authBytes;
    try { keyBytes = unb64url(p256dh); authBytes = unb64url(auth); } catch {
      return bad('Invalid notification subscription');
    }
    if (parsed.protocol !== 'https:' || endpoint.length > 2048
      || keyBytes.length !== 65 || keyBytes[0] !== 4 || authBytes.length !== 16) {
      return bad('Invalid notification subscription');
    }
    if (!(await rateLimit(env, `push-subscribe:${me.id}`, 20, 60 * 60 * 1000))) {
      return bad('Too many notification changes. Try again later.', 429);
    }
    const t = now();
    await env.DB.prepare(
      `INSERT INTO push_subscriptions
         (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id,
         p256dh = excluded.p256dh, auth = excluded.auth,
         user_agent = excluded.user_agent, updated_at = excluded.updated_at`)
      .bind(uid(), me.id, endpoint, p256dh, auth,
        String(request.headers.get('user-agent') || '').slice(0, 300), t, t).run();
    return json({ ok: true, subscribed: true });
  }

}
