export const PBKDF2_ITERATIONS = 100000; // Workers free-plan CPU budget; raise on paid plan (README).
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const APP_VERSION = 'ss-v1.12.81';
// Google-only account ka sentinel: verifyPassword ise hamesha reject karta
// hai, isliye password/recovery raasta Google account par kaam nahi karta.
export const GOOGLE_ONLY = '!google-only!';
export const INACTIVE_DELETE_MS = 730 * 24 * 60 * 60 * 1000; // 2 years
export const ACTIVITY_TOUCH_MS = 24 * 60 * 60 * 1000; // last_active at most daily
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000; // invite link: 72 hours only
// Real Android APK download (Google Drive). Owner uploads SabkaSplit.apk to
// Drive, shares "anyone with the link", and sets this Worker var. Empty =
// UI honestly shows "coming soon"; never invent a Drive URL in code.

// ---------- helpers ----------
export const json = (obj, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', ...extraHeaders } });
export const bad = (msg, status = 400) => json({ error: msg }, status);
export const now = () => Date.now();
export const uid = () => crypto.randomUUID();
export const b64 = (bytes) => { const u = new Uint8Array(bytes); let out = ''; for (let i = 0; i < u.length; i += 8192) out += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(out); };
export const b64url = (bytes) => b64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const PHOTO_MAX_BYTES = 20 * 1024; // new uploads; existing larger photos still served
export const PHOTO_MIMES = new Set(['image/avif', 'image/webp', 'image/jpeg']);
// Receipt photo payload validation: compressed bytes only (<=20KB),
// magic bytes must match the claimed mime so junk cannot pose as image.
export function parsePhoto(photo) {
  if (photo === undefined) return { present: false };
  if (photo === null) return { present: true, remove: true };
  if (!photo || !PHOTO_MIMES.has(photo.mime)) return { error: 'Photo format not supported' };
  const b64data = String(photo.data_base64 || '');
  if (!b64data || b64data.length > 30000 || !/^[A-Za-z0-9+/=]+$/.test(b64data)) {
    return { error: 'Photo is too large after compression' };
  }
  let bytes;
  try { bytes = fromB64(b64data); } catch { return { error: 'Photo data is invalid' }; }
  if (!bytes.length || bytes.length > PHOTO_MAX_BYTES) {
    return { error: 'Photo is too large after compression' };
  }
  const head = [...bytes.slice(0, 64)];
  const ascii = (a, b) => String.fromCharCode(...head.slice(a, b));
  // Detect from magic bytes, not the claimed label: iPhone Safari can
  // label JPEG bytes as AVIF. Accept the real format and store that.
  let actualMime = null;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) actualMime = 'image/jpeg';
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') actualMime = 'image/webp';
  else if (ascii(4, 8) === 'ftyp') {
    const brands = [];
    for (let i = 8; i + 4 <= head.length; i += 4) brands.push(ascii(i, i + 4));
    if (brands.some((x) => ['avif', 'avis', 'mif1', 'mif2', 'msf1'].includes(x))) actualMime = 'image/avif';
  }
  if (!actualMime) return { error: 'Photo format not supported' };
  const dim = (v) => (Number.isInteger(v) && v > 0 && v <= 10000 ? v : null);
  return { present: true, mime: actualMime, bytes, width: dim(photo.width), height: dim(photo.height) };
}
export const photoInsert = (env, entryId, listId, photo, userId, t) => env.DB.prepare(
  `INSERT INTO entry_photos (entry_id, list_id, mime, byte_size, width, height, data, created_by, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(entry_id) DO UPDATE SET list_id = excluded.list_id, mime = excluded.mime,
     byte_size = excluded.byte_size, width = excluded.width, height = excluded.height,
     data = excluded.data, created_by = excluded.created_by, created_at = excluded.created_at`)
  .bind(entryId, listId, photo.mime, photo.bytes.length, photo.width, photo.height, photo.bytes, userId, t);
export const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, iter, saltB64, hashB64] = String(stored).split('$');
  if (scheme !== 'pbkdf2') return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations: Number(iter) }, key, 256);
  return timingSafeEqual(b64(bits), hashB64);
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function makeRecoveryCode() {
  // Human-copyable: TK-XXXX-XXXX-XXXX (no 0/O/1/I confusion)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((x) => alphabet[x % alphabet.length]).join('');
  return `TK-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'local';

export async function rateLimit(env, key, max, windowMs) {
  // Ek atomic upsert (pehle SELECT + INSERT/UPDATE = 2 D1 round-trip the;
  // login par yahi sabse pehli deri thi). Window fixed hai: expiry par
  // count 1 se shuru, warna +1; max se upar = blocked.
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ? - window_start > ? THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN ? - window_start > ? THEN ? ELSE window_start END
     RETURNING count`)
    .bind(key, t, t, windowMs, t, windowMs, t).first();
  return row.count <= max;
}

export async function createSession(env, userId) {
  const token = randomToken(32);
  const t = now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, t, t + SESSION_MS).run();
  return `tk_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`;
}

export async function currentUser(request, env) {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/tk_session=([^;]+)/);
  if (!match) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.upi_id, u.mobile_number, u.google_sub, u.username, u.last_active_at, u.safe_chat_pin_hash, u.app_pin_hash
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await sha256Hex(match[1]), now()).first();
  if (row && (!row.last_active_at || now() - row.last_active_at > ACTIVITY_TOUCH_MS)) {
    await touchActivity(env, row.id);
    row.last_active_at = now();
  }
  return row || null;
}

export const adminEmails = (env) => new Set(String(env?.ADMIN_EMAILS || '')
  .split(/[;,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean));
export const isAdminUser = (env, u) => Boolean(u?.email && adminEmails(env).has(String(u.email).toLowerCase()));
export const publicUser = (u, env) => ({
  id: u.id, name: u.name, email: u.email, upi_id: u.upi_id || null,
  mobile_number: u.mobile_number || null,
  username: u.username || null,
  google: Boolean(u.google_sub),
  safe_chat_lock: Boolean(u.safe_chat_pin_hash),
  app_lock: Boolean(u.app_pin_hash),
  push_notifications_enabled: u.push_notifications_enabled !== 0,
  is_admin: isAdminUser(env, u),
});

export async function touchActivity(env, userId) {
  await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
    .bind(now(), userId).run();
}

// Shared account erasure (manual delete + 2-year inactive cleanup):
// personal data erased, sole-member lists deleted, owned shared lists pass
// to the next member, shared ledger keeps a "Deleted user" placeholder so
// other members' balances/history never silently change.
export async function eraseAccount(env, userId) {
  const { results: memberships } = await env.DB.prepare(
    `SELECT m.list_id, m.role,
            (SELECT COUNT(*) FROM list_members x WHERE x.list_id = m.list_id) AS member_count
     FROM list_members m WHERE m.user_id = ?`).bind(userId).all();
  for (const m of memberships) {
    if (m.member_count <= 1) {
      await env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(m.list_id).run();
    } else if (m.role === 'owner') {
      const nextOwner = await env.DB.prepare(
        `SELECT user_id FROM list_members WHERE list_id = ? AND user_id <> ?
         ORDER BY joined_at LIMIT 1`).bind(m.list_id, userId).first();
      if (nextOwner) {
        await env.DB.batch([
          env.DB.prepare('UPDATE lists SET owner_id = ? WHERE id = ?').bind(nextOwner.user_id, m.list_id),
          env.DB.prepare(`UPDATE list_members SET role = 'owner' WHERE list_id = ? AND user_id = ?`)
            .bind(m.list_id, nextOwner.user_id),
        ]);
      }
    }
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM entry_photos WHERE created_by = ?').bind(userId),
    env.DB.prepare('DELETE FROM cash_entry_photos WHERE created_by = ?').bind(userId),
    // Chat privacy: account delete par apne message body erase, reads gone.
    env.DB.prepare(`UPDATE chat_messages SET body = '', deleted_at = COALESCE(deleted_at, ?),
      deleted_by = COALESCE(deleted_by, ?) WHERE sender_id = ?`).bind(now(), userId, userId),
    env.DB.prepare('DELETE FROM chat_reads WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM chat_reactions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM chat_mutes WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM dm_reactions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM dm_mutes WHERE user_id = ? OR friend_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM chat_pins WHERE pinned_by = ?').bind(userId),
    env.DB.prepare('DELETE FROM chat_clears WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM dm_pins WHERE user_a = ? OR user_b = ? OR pinned_by = ?').bind(userId, userId, userId),
    env.DB.prepare('DELETE FROM dm_clears WHERE user_id = ? OR friend_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').bind(userId),
    env.DB.prepare("UPDATE settlement_objections SET note = '' WHERE objector_id = ?").bind(userId),
    env.DB.prepare('DELETE FROM import_batches WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM dm_messages WHERE user_a = ? OR user_b = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM dm_reads WHERE user_id = ? OR friend_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM email_verification_tokens WHERE user_id = ?').bind(userId),
    env.DB.prepare(
      `UPDATE users SET name = 'Deleted user',
         email = 'deleted-' || id || '@deleted.travelkhata.invalid',
         password_hash = ?, recovery_hash = ?, upi_id = NULL, mobile_number = NULL,
         username = NULL, google_sub = NULL, last_active_at = NULL, safe_chat_pin_hash = NULL, app_pin_hash = NULL,
         push_notifications_enabled = 1
       WHERE id = ?`).bind(GOOGLE_ONLY, GOOGLE_ONLY, userId),
  ]);
}

// Accounts with no activity for 2 years are deleted with their personal
// data. Dry-run only counts. Tombstones (already deleted) are excluded;
// a small daily limit keeps one cron run bounded and safe.
export async function cleanupInactiveAccounts(env, { at = now(), dryRun = false, limit = 100 } = {}) {
  const cutoff = at - INACTIVE_DELETE_MS;
  const { results } = await env.DB.prepare(
    `SELECT id FROM users
     WHERE last_active_at IS NOT NULL AND last_active_at < ?
       AND email NOT LIKE 'deleted-%@deleted.travelkhata.invalid'
     ORDER BY last_active_at ASC LIMIT ?`).bind(cutoff, limit).all();
  if (dryRun) return { dry_run: true, candidates: results.length, deleted: 0, cutoff };
  let deleted = 0;
  for (const u of results) {
    // Re-check right before erasing: a login in between must save them.
    const fresh = await env.DB.prepare('SELECT last_active_at FROM users WHERE id = ?')
      .bind(u.id).first();
    if (!fresh || !fresh.last_active_at || fresh.last_active_at >= cutoff) continue;
    await eraseAccount(env, u.id);
    deleted++;
  }
  return { dry_run: false, candidates: results.length, deleted, cutoff };
}


// Captcha tabhi active jab site key (frontend widget) + secret (server
// verification) dono set hon. Ek akela set ho to aadha-toota login nahi —
// config frontend ko site key deta hi nahi aur server bhi maangta nahi.
export const turnstileConfigured = (env) =>
  !!String(env.TURNSTILE_SITE_KEY || '').trim() && !!String(env.TURNSTILE_SECRET || '').trim();

export async function verifyTurnstile(env, token, ip, expectedAction = '', expectedHostname = '') {
  const response = String(token || '');
  if (!response || response.length > 2048) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    if (data.success !== true) return false;
    // Token kisi dusri form/site se replay na ho.
    if (expectedAction && data.action !== expectedAction) return false;
    if (expectedHostname && data.hostname !== expectedHostname) return false;
    return true;
  } catch {
    return false; // siteverify tak pahuncha hi nahi = fail closed
  }
}
