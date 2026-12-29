// SabkaSplit — Cloudflare Worker (API) + Static Assets (frontend in /public).
// Bindings: DB (D1), ASSETS.
// Secrets (Worker secrets, kabhi chat/code me nahi):
//   GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET — Google sign-in ke liye.
//     Dono set hon tabhi Google button active hota hai; warna frontend
//     "Google login jald aa raha hai" dikhata hai, toota error kabhi nahi.
//   TURNSTILE_SECRET (optional) — set ho to signup par bot-check lazmi.
//   ADMIN_EMAILS — owner-only Admin page ke liye comma-separated login
//     emails. Secret setting me rakho; code/GitHub me kabhi mat likho.
//     Set na ho to Admin kisi ko nahi dikhta aur API 403 deti hai.
//   VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (JWK JSON) + VAPID_SUBJECT —
//     Web Push ke liye. Teeno set hon tabhi phone notification active;
//     private key kabhi code/chat me nahi (scripts/generate-vapid.mjs).
//   RESEND_API_KEY + RESEND_FROM — email password-reset link ke liye.
//     Dono set hon tabhi email reset active; warna UI saaf bolta hai
//     ki email reset abhi active nahi, recovery code use karo.
import { sendWebPush, vapidConfigured, unb64url } from './webpush.js';
import { computeSplits, computeBalances, minimizeSettlements, suggestCategory, CATEGORIES, validUpiId } from './money.js';

const PBKDF2_ITERATIONS = 100000; // Workers free-plan CPU budget; raise on paid plan (README).
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const APP_VERSION = 'ss-v1.12.43';
// Google-only account ka sentinel: verifyPassword ise hamesha reject karta
// hai, isliye password/recovery raasta Google account par kaam nahi karta.
const GOOGLE_ONLY = '!google-only!';
const INACTIVE_DELETE_MS = 730 * 24 * 60 * 60 * 1000; // 2 years
const ACTIVITY_TOUCH_MS = 24 * 60 * 60 * 1000; // last_active at most daily
// Real Android APK download (Google Drive). Owner uploads SabkaSplit.apk to
// Drive, shares "anyone with the link", and sets this Worker var. Empty =
// UI honestly shows "coming soon"; never invent a Drive URL in code.
const androidDriveUrl = (env) => {
  const u = String(env.ANDROID_APK_DRIVE_URL || '').trim();
  return /^https:\/\/drive\.google\.com\//.test(u) ? u : '';
};
const appConfig = (env) => ({
  version: APP_VERSION,
  google_login: googleConfigured(env),
  email_reset: emailResetConfigured(env),
  android_drive_url: androidDriveUrl(env),
  web_push: vapidConfigured(env),
  vapid_public_key: vapidConfigured(env) ? String(env.VAPID_PUBLIC_KEY).trim() : '',
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Android TWA (Bubblewrap) Digital Asset Links — app aur site ek hi
    // malik ke hain, isiliye app me browser URL bar nahi dikhta.
    if (url.pathname === '/.well-known/assetlinks.json') {
      return json([{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.travelkhata.app',
          sha256_cert_fingerprints: ['29:FD:A4:84:30:C5:56:1B:1E:45:22:B6:34:04:20:0B:C5:E3:55:D7:C2:D7:A8:40:79:18:10:E0:55:BB:00:A9'],
        },
      }], 200, { 'cache-control': 'public, max-age=3600' });
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (err) {
        return json({ error: 'Server error: ' + (err.message || 'unknown') }, 500);
      }
    }
    if (env.ASSETS) {
      const res = await env.ASSETS.fetch(request);
      const h = new Headers(res.headers);
      h.set('x-content-type-options', 'nosniff');
      h.set('x-frame-options', 'DENY');
      h.set('referrer-policy', 'strict-origin-when-cross-origin');
      h.set('permissions-policy', 'camera=(self), microphone=(), geolocation=()');
      h.set('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://cdn.jsdelivr.net; worker-src 'self' blob: https://cdn.jsdelivr.net; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
      // Update kabhi stale cache me na atke: SW + HTML hamesha revalidate,
      // versioned JS/CSS (?v=ss-...) lambe samay tak cache ho sakte hain.
      if (url.pathname === '/sw.js') {
        h.set('cache-control', 'no-cache, no-store, must-revalidate');
        h.set('service-worker-allowed', '/');
      } else if (url.pathname === '/' || url.pathname.endsWith('.html') || url.pathname === '/manifest.webmanifest') {
        h.set('cache-control', 'no-cache, must-revalidate');
      } else if (url.searchParams.has('v')) {
        h.set('cache-control', 'public, max-age=31536000, immutable');
      }
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('SabkaSplit API is running. Frontend assets binding missing.', { status: 200 });
  },
  // Daily cron (wrangler.toml [triggers]): delete accounts inactive for
  // 2 years. Set INACTIVE_CLEANUP_DRY_RUN=1 to only count candidates.
  async scheduled(event, env, ctx) {
    const job = cleanupInactiveAccounts(env, {
      dryRun: String(env.INACTIVE_CLEANUP_DRY_RUN || '') === '1',
    });
    if (ctx?.waitUntil) ctx.waitUntil(job);
    return job;
  },
};

// ---------- helpers ----------
const json = (obj, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', ...extraHeaders } });
const bad = (msg, status = 400) => json({ error: msg }, status);
const now = () => Date.now();
const uid = () => crypto.randomUUID();
const b64 = (bytes) => { const u = new Uint8Array(bytes); let out = ''; for (let i = 0; i < u.length; i += 8192) out += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(out); };
const b64url = (bytes) => b64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const PHOTO_MAX_BYTES = 20 * 1024; // new uploads; existing larger photos still served
const PHOTO_MIMES = new Set(['image/avif', 'image/webp', 'image/jpeg']);
// Receipt photo payload validation: compressed bytes only (<=20KB),
// magic bytes must match the claimed mime so junk cannot pose as image.
function parsePhoto(photo) {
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
const photoInsert = (env, entryId, listId, photo, userId, t) => env.DB.prepare(
  `INSERT INTO entry_photos (entry_id, list_id, mime, byte_size, width, height, data, created_by, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(entry_id) DO UPDATE SET list_id = excluded.list_id, mime = excluded.mime,
     byte_size = excluded.byte_size, width = excluded.width, height = excluded.height,
     data = excluded.data, created_by = excluded.created_by, created_at = excluded.created_at`)
  .bind(entryId, listId, photo.mime, photo.bytes.length, photo.width, photo.height, photo.bytes, userId, t);
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

async function verifyPassword(password, stored) {
  const [scheme, iter, saltB64, hashB64] = String(stored).split('$');
  if (scheme !== 'pbkdf2') return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations: Number(iter) }, key, 256);
  return timingSafeEqual(b64(bits), hashB64);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function makeRecoveryCode() {
  // Human-copyable: TK-XXXX-XXXX-XXXX (no 0/O/1/I confusion)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((x) => alphabet[x % alphabet.length]).join('');
  return `TK-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'local';

async function rateLimit(env, key, max, windowMs) {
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

async function createSession(env, userId) {
  const token = randomToken(32);
  const t = now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, t, t + SESSION_MS).run();
  return `tk_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}`;
}

async function currentUser(request, env) {
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/tk_session=([^;]+)/);
  if (!match) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.upi_id, u.mobile_number, u.google_sub, u.username, u.last_active_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await sha256Hex(match[1]), now()).first();
  if (row && (!row.last_active_at || now() - row.last_active_at > ACTIVITY_TOUCH_MS)) {
    await touchActivity(env, row.id);
    row.last_active_at = now();
  }
  return row || null;
}

const adminEmails = (env) => new Set(String(env?.ADMIN_EMAILS || '')
  .split(/[;,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean));
const isAdminUser = (env, u) => Boolean(u?.email && adminEmails(env).has(String(u.email).toLowerCase()));
const publicUser = (u, env) => ({
  id: u.id, name: u.name, email: u.email, upi_id: u.upi_id || null,
  mobile_number: u.mobile_number || null,
  username: u.username || null,
  google: Boolean(u.google_sub),
  is_admin: isAdminUser(env, u),
});

async function touchActivity(env, userId) {
  await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
    .bind(now(), userId).run();
}

// Shared account erasure (manual delete + 2-year inactive cleanup):
// personal data erased, sole-member lists deleted, owned shared lists pass
// to the next member, shared ledger keeps a "Deleted user" placeholder so
// other members' balances/history never silently change.
async function eraseAccount(env, userId) {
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
    env.DB.prepare('DELETE FROM dm_messages WHERE user_a = ? OR user_b = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM dm_reads WHERE user_id = ? OR friend_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?').bind(userId, userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').bind(userId),
    env.DB.prepare(
      `UPDATE users SET name = 'Deleted user',
         email = 'deleted-' || id || '@deleted.travelkhata.invalid',
         password_hash = ?, recovery_hash = ?, upi_id = NULL, mobile_number = NULL,
         username = NULL, google_sub = NULL, last_active_at = NULL
       WHERE id = ?`).bind(GOOGLE_ONLY, GOOGLE_ONLY, userId),
  ]);
}

// Accounts with no activity for 2 years are deleted with their personal
// data. Dry-run only counts. Tombstones (already deleted) are excluded;
// a small daily limit keeps one cron run bounded and safe.
async function cleanupInactiveAccounts(env, { at = now(), dryRun = false, limit = 100 } = {}) {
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

// ---------- usernames + friends ----------
const validUsername = (u) => /^[a-z0-9_]{3,20}$/.test(u);
const cleanUsername = (u) => String(u || '').trim().toLowerCase().replace(/^@/, '');
const RESERVED_USERNAMES = new Set(['admin', 'sabkasplit', 'travelkhata', 'support', 'help', 'system', 'root']);

async function usernameTaken(env, username, exceptId = null) {
  const row = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  return Boolean(row && row.id !== exceptId);
}

// Auto-username from email/name, made unique with a number suffix.
async function generateUsername(env, name, email) {
  let base = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (base.length < 3) base = String(name || 'user').toLowerCase().replace(/[^a-z0-9_]/g, '');
  base = (base || 'user').slice(0, 16);
  if (base.length < 3) base = (base + 'user').slice(0, 16);
  let candidate = base;
  for (let i = 2; RESERVED_USERNAMES.has(candidate) || await usernameTaken(env, candidate); i++) {
    candidate = `${base}${i}`.slice(0, 20);
  }
  return candidate;
}

// Existing users (before usernames existed) get one on next boot/login.
async function ensureUsername(env, user) {
  if (user.username) return user;
  const username = await generateUsername(env, user.name, user.email);
  await env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(username, user.id).run();
  return { ...user, username };
}

// Make two users friends (accepted). Used by invite-link join and
// add-friend-to-list: sharing a list means you know each other.
async function isBlockedEither(env, a, b) {
  const row = await env.DB.prepare(
    `SELECT 1 AS x FROM user_blocks
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
    .bind(a, b, b, a).first();
  return Boolean(row);
}
async function makeFriends(env, a, b) {
  if (!a || !b || a === b) return;
  if (await isBlockedEither(env, a, b)) return;
  const t = now();
  const existing = await env.DB.prepare(
    `SELECT requester_id, status FROM friendships
     WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`)
    .bind(a, b, b, a).first();
  if (!existing) {
    await env.DB.prepare(
      'INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(a, b, 'accepted', t, t).run();
  } else if (existing.status !== 'accepted') {
    await env.DB.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE requester_id = ? AND addressee_id = ?')
      .bind('accepted', t, existing.requester_id, existing.requester_id === a ? b : a).run();
  }
}

async function friendshipBetween(env, a, b) {
  return env.DB.prepare(
    `SELECT * FROM friendships
     WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`)
    .bind(a, b, b, a).first();
}

// Pairwise balance with each friend across shared lists.
// Positive = friend owes me. Entries: payer me + friend's split share = +;
// payer friend + my share = -. Income reverses. Confirmed settlements adjust.
async function friendBalances(env, meId, friendIds) {
  const net = new Map(friendIds.map((id) => [id, 0]));
  if (!friendIds.length) return net;
  const ids = [meId, ...friendIds];
  const ph = ids.map(() => '?').join(',');
  const [{ results: entries }, { results: settlements }] = await Promise.all([
    env.DB.prepare(
      `SELECT e.type, e.payer_id, s.member_id, s.amount_paise FROM entries e
       JOIN entry_splits s ON s.entry_id = e.id
       WHERE e.deleted_at IS NULL AND e.payer_id IN (${ph}) AND s.member_id IN (${ph})`)
      .bind(...ids, ...ids).all(),
    env.DB.prepare(
      `SELECT from_id, to_id, amount_paise FROM settlements
       WHERE status = 'confirmed' AND from_id IN (${ph}) AND to_id IN (${ph})`)
      .bind(...ids, ...ids).all(),
  ]);
  for (const e of entries) {
    const sign = e.type === 'income' ? -1 : 1;
    if (e.payer_id === meId && net.has(e.member_id)) net.set(e.member_id, net.get(e.member_id) + sign * e.amount_paise);
    else if (e.member_id === meId && net.has(e.payer_id)) net.set(e.payer_id, net.get(e.payer_id) - sign * e.amount_paise);
  }
  for (const s of settlements) {
    if (s.from_id === meId && net.has(s.to_id)) net.set(s.to_id, net.get(s.to_id) + s.amount_paise);
    else if (s.to_id === meId && net.has(s.from_id)) net.set(s.from_id, net.get(s.from_id) - s.amount_paise);
  }
  return net;
}

// ---------- Google sign-in (OAuth 2.0 authorization code + PKCE) ----------
// Account-linking faisla: pehchan google_sub se. Agar sub naya hai lekin
// Google-verified email kisi purane email/password account se milti hai, to
// Google usi account se jud jata hai (ek hi hisaab, do login raaste) —
// dusra duplicate account nahi banta. Unverified email kabhi link/create
// nahi hoti. Agar email wala account pehle se kisi AUR Google sub se juda
// hai, to link rok dete hain (confusion/hijack se bachav).
const googleConfigured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const emailResetConfigured = (env) => Boolean(env.RESEND_API_KEY && (env.RESEND_FROM || env.EMAIL_FROM));
const RESET_TOKEN_MS = 60 * 60 * 1000; // reset link 1 ghante me expire

async function sendResetEmail(env, to, link) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.RESEND_FROM || env.EMAIL_FROM,
      to: [to],
      subject: 'Reset your SabkaSplit password',
      text: `Someone asked to reset the password for your SabkaSplit account.\n\nOpen this link within 1 hour to set a new password:\n${link}\n\nThe link works only once. If you did not ask for this, ignore this email — your password stays the same.`,
      html: `<p>Someone asked to reset the password for your SabkaSplit account.</p><p><a href="${link}">Set a new password</a> — this link works once and expires in 1 hour.</p><p>If you did not ask for this, ignore this email. Your password stays the same.</p>`,
    }),
  });
  return res.ok;
}
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

function cookieValue(request, name) {
  const match = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}
const oauthCookie = (name, value, maxAge = 600) =>
  `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=${maxAge}`;
const clearOauthCookies = (headers) => {
  for (const n of ['tk_oauth_state', 'tk_oauth_verifier', 'tk_oauth_nonce', 'tk_oauth_join']) {
    headers.append('set-cookie', oauthCookie(n, '', 0));
  }
};
// Galti par user ko app par wapas bhejo samajh-aane-wale code ke saath;
// andar ki detail (token, Google error) kabhi URL me nahi.
function authRedirect(code) {
  const headers = new Headers({ location: code ? `/?auth_error=${code}` : '/' });
  clearOauthCookies(headers);
  return new Response(null, { status: 302, headers });
}

async function googleStart(request, env, url) {
  if (!googleConfigured(env)) return authRedirect('google_jald');
  if (!(await rateLimit(env, `google-start:${clientIp(request)}`, 30, 15 * 60 * 1000))) {
    return authRedirect('bahut_koshish');
  }
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state, nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  const headers = new Headers({ location: `${GOOGLE_AUTH_URL}?${params}` });
  headers.append('set-cookie', oauthCookie('tk_oauth_state', state));
  headers.append('set-cookie', oauthCookie('tk_oauth_verifier', verifier));
  headers.append('set-cookie', oauthCookie('tk_oauth_nonce', nonce));
  // Invite link se aaya user Google login ke baad bhi usi list me jude.
  const join = url.searchParams.get('join') || '';
  if (/^[A-Za-z0-9_-]{8,64}$/.test(join)) headers.append('set-cookie', oauthCookie('tk_oauth_join', join));
  return new Response(null, { status: 302, headers });
}

let jwksCache = { keys: [], fetchedAt: 0 };
async function googleJwks(force = false) {
  if (!force && jwksCache.keys.length && now() - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error('jwks fetch fail');
  const data = await res.json();
  jwksCache = { keys: data.keys || [], fetchedAt: now() };
  return jwksCache.keys;
}

const b64urlToBytes = (s) => fromB64(s.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

// id_token ki poori jaanch: RS256 signature Google JWKS se, iss, aud, exp, nonce.
async function verifyGoogleIdToken(idToken, env, expectedNonce) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('token shape');
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('token alg');
  let jwk = (await googleJwks()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleJwks(true)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('token kid');
  const key = await crypto.subtle.importKey('jwk', jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
    b64urlToBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error('token signature');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) throw new Error('token iss');
  if (payload.aud !== env.GOOGLE_CLIENT_ID) throw new Error('token aud');
  if (!payload.exp || payload.exp * 1000 < now()) throw new Error('token exp');
  if (!expectedNonce || payload.nonce !== expectedNonce) throw new Error('token nonce');
  if (!payload.sub) throw new Error('token sub');
  return payload;
}

async function googleCallback(request, env, url) {
  if (!googleConfigured(env)) return authRedirect('google_jald');
  if (!(await rateLimit(env, `google-callback:${clientIp(request)}`, 20, 15 * 60 * 1000))) {
    return authRedirect('bahut_koshish');
  }
  if (url.searchParams.get('error')) return authRedirect('google_ruka');
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const savedState = cookieValue(request, 'tk_oauth_state');
  const verifier = cookieValue(request, 'tk_oauth_verifier');
  const nonce = cookieValue(request, 'tk_oauth_nonce');
  if (!code || !savedState || !verifier || !timingSafeEqual(state, savedState)) {
    return authRedirect('google_galat');
  }
  let claims;
  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${url.origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.id_token) return authRedirect('google_galat');
    claims = await verifyGoogleIdToken(tokenData.id_token, env, nonce);
  } catch {
    return authRedirect('google_galat');
  }
  const email = String(claims.email || '').trim().toLowerCase();
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!validEmail(email) || !emailVerified) return authRedirect('google_email');

  let user = await env.DB.prepare('SELECT * FROM users WHERE google_sub = ?').bind(claims.sub).first();
  if (!user) {
    const byEmail = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (byEmail && byEmail.google_sub && byEmail.google_sub !== claims.sub) {
      return authRedirect('google_dusra');
    }
    if (byEmail) {
      // Verified email purane account se mili — Google wahi jud gaya.
      await env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(claims.sub, byEmail.id).run();
      user = { ...byEmail, google_sub: claims.sub };
    } else {
      const userId = uid();
      const name = String(claims.name || '').trim() || email.split('@')[0];
      const username = await generateUsername(env, name, email);
      await env.DB.prepare(
        'INSERT INTO users (id, name, email, password_hash, recovery_hash, upi_id, google_sub, username, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)')
        .bind(userId, name, email, GOOGLE_ONLY, GOOGLE_ONLY, claims.sub, username, now(), now()).run();
      user = { id: userId, name, email, google_sub: claims.sub, username };
    }
  }
  const join = cookieValue(request, 'tk_oauth_join');
  const headers = new Headers({
    location: join && /^[A-Za-z0-9_-]{8,64}$/.test(join) ? `/join/${join}` : '/',
  });
  clearOauthCookies(headers);
  await touchActivity(env, user.id);
  headers.append('set-cookie', await createSession(env, user.id));
  return new Response(null, { status: 302, headers });
}
// Optional WhatsApp number: India 10-digit (optional 0/91) or full
// international +countrycode. Stored only as +digits (E.164-like).
function normalizeMobileNumber(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  let v = raw.replace(/[\s().-]/g, '');
  if (v.startsWith('00')) v = '+' + v.slice(2);
  if (/^[6-9]\d{9}$/.test(v)) v = '+91' + v;
  else if (/^0[6-9]\d{9}$/.test(v)) v = '+91' + v.slice(1);
  else if (/^91[6-9]\d{9}$/.test(v)) v = '+' + v;
  return /^\+[1-9]\d{7,14}$/.test(v) ? v : undefined;
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validUpi = (u) => !u || validUpiId(u);

async function logHistory(env, listId, actorId, action, summary) {
  await env.DB.prepare('INSERT INTO history (id, list_id, actor_id, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(uid(), listId, actorId, action, summary, now()).run();
}

async function requireMember(env, listId, userId) {
  const row = await env.DB.prepare('SELECT role FROM list_members WHERE list_id = ? AND user_id = ?')
    .bind(listId, userId).first();
  return row || null;
}

async function listMembers(env, listId, { includeMobile = true } = {}) {
  // Mobile sirf shared-list members ko settlement reminder ke liye;
  // export me dusre members ka number nahi jata.
  const mobileCol = includeMobile ? 'u.mobile_number,' : 'NULL AS mobile_number,';
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.upi_id, ${mobileCol} u.username, m.role FROM list_members m JOIN users u ON u.id = m.user_id
     WHERE m.list_id = ? ORDER BY m.joined_at`).bind(listId).all();
  return results;
}

async function listEntries(env, listId) {
  // Ek hi JOIN query (pehle entries, phir splits = 2 sequential round-trip).
  const { results: rows } = await env.DB.prepare(
    `SELECT e.*, s.member_id AS split_member_id, s.amount_paise AS split_amount_paise,
            s.shares AS split_shares,
            p.mime AS photo_mime, p.byte_size AS photo_bytes
     FROM entries e LEFT JOIN entry_splits s ON s.entry_id = e.id
     LEFT JOIN entry_photos p ON p.entry_id = e.id
     WHERE e.list_id = ? AND e.deleted_at IS NULL
     ORDER BY e.entry_date DESC, e.created_at DESC, e.id DESC`)
    .bind(listId).all();
  const byId = new Map();
  for (const row of rows) {
    const { split_member_id, split_amount_paise, split_shares, ...entry } = row;
    entry.has_photo = Boolean(entry.photo_mime);
    if (!byId.has(entry.id)) byId.set(entry.id, { ...entry, splits: [] });
    if (split_member_id) byId.get(entry.id).splits.push({
      entry_id: entry.id, member_id: split_member_id,
      amount_paise: split_amount_paise, shares: split_shares,
    });
  }
  return [...byId.values()];
}


// ---------- per-list chat ----------
const CHAT_MAX_CHARS = 1000;
const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const parseChatPayload = (m) => {
  if (m.deleted_at || !m.payload_json) return null;
  try { return JSON.parse(m.payload_json); } catch { return null; }
};
const chatReplyShape = (m) => m.reply_to_id ? {
  id: m.reply_to_id,
  sender_id: m.reply_sender_id || null,
  sender_name: m.reply_sender_name || 'Deleted user',
  body: m.reply_deleted_at ? '' : (m.reply_body || ''),
  deleted: Boolean(m.reply_deleted_at),
} : null;
const chatMessageShape = (m) => ({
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
const CHAT_SELECT = `SELECT cm.*, u.name AS sender_name, u.username AS sender_username,
  rm.sender_id AS reply_sender_id, rm.body AS reply_body,
  rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name
  FROM chat_messages cm LEFT JOIN users u ON u.id = cm.sender_id
  LEFT JOIN chat_messages rm ON rm.id = cm.reply_to_id AND rm.list_id = cm.list_id
  LEFT JOIN users ru ON ru.id = rm.sender_id`;
const DM_SELECT = `SELECT dm.*, u.name AS sender_name, u.username AS sender_username,
  rm.sender_id AS reply_sender_id, rm.body AS reply_body,
  rm.deleted_at AS reply_deleted_at, ru.name AS reply_sender_name
  FROM dm_messages dm LEFT JOIN users u ON u.id = dm.sender_id
  LEFT JOIN dm_messages rm ON rm.id = dm.reply_to_id
    AND rm.user_a = dm.user_a AND rm.user_b = dm.user_b
  LEFT JOIN users ru ON ru.id = rm.sender_id`;
async function attachReactions(env, table, rows, userId) {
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
const rupeesText = (paise) => '₹' + (Number(paise || 0) / 100)
  .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function buildChatCard(env, me, body, { listId = null, friendId = null } = {}) {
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
async function toggleReaction(env, table, messageId, userId, emoji) {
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
const likePattern = (q) => '%' + q.replace(/[\%_]/g, (c) => '\\' + c) + '%';
async function chatSummary(env, listId, userId) {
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
async function markChatRead(env, listId, userId, messageId = null) {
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
const dmPair = (a, b) => (a < b ? [a, b] : [b, a]);
const dmMessageShape = (m) => ({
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
async function dmSummary(env, meId, friendId) {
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
async function markDmRead(env, meId, friendId, messageId = null) {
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
async function dmAccess(env, meId, friendId) {
  if (!friendId || friendId === meId) return null;
  const friend = await env.DB.prepare('SELECT id, name, username FROM users WHERE id = ?').bind(friendId).first();
  if (!friend) return null;
  const [f, blocked] = await Promise.all([
    friendshipBetween(env, meId, friendId), isBlockedEither(env, meId, friendId)]);
  if (!f || f.status !== 'accepted' || blocked) return null;
  return friend;
}
async function deleteDmBetween(env, a, b) {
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

// All of a user's lists + balances via SQL aggregates (v1.11.3): the home
// screen needs only per-list totals, so entries/splits/settlements are
// summed inside D1 instead of shipping every row to the Worker to group in
// JS. Response shape is IDENTICAL to before (same fields, same paise), so
// old cached clients and offline snapshots keep working; entries still load
// lazily from GET /api/lists/:id when a list is opened.
// my_net maths mirrors computeBalances exactly for the viewer:
//   expense/transfer: payer +amount, split member -share
//   income:           payer -amount, split member +share
//   confirmed settlement: from +amount, to -amount (pending/rejected: 0)
// Soft-deleted entries never count. Equivalence is locked by
// test/bootstrap-aggregate.test.js against computeBalances fixtures.
async function listsWithBalances(env, userId) {
  const { results: lists } = await env.DB.prepare(
    `WITH my_lists AS (
       SELECT l.id FROM lists l JOIN list_members mine ON mine.list_id = l.id
       WHERE mine.user_id = ?
     ),
     entry_agg AS (
       SELECT e.list_id,
              COUNT(*) AS entry_count,
              COALESCE(SUM(CASE WHEN e.type = 'expense' THEN e.amount_paise ELSE 0 END), 0) AS total_spent_paise,
              COALESCE(SUM(CASE WHEN e.type = 'expense' AND e.payer_id = ? THEN e.amount_paise ELSE 0 END), 0) AS spent_by_me_paise,
              COALESCE(SUM(CASE WHEN e.payer_id = ?
                                THEN (CASE WHEN e.type = 'income' THEN -e.amount_paise ELSE e.amount_paise END)
                                ELSE 0 END), 0) AS payer_effect_paise
       FROM entries e
       WHERE e.deleted_at IS NULL AND e.list_id IN (SELECT id FROM my_lists)
       GROUP BY e.list_id
     ),
     split_agg AS (
       SELECT e.list_id,
              COALESCE(SUM(CASE WHEN e.type = 'income' THEN s.amount_paise ELSE -s.amount_paise END), 0) AS split_effect_paise
       FROM entry_splits s JOIN entries e ON e.id = s.entry_id
       WHERE e.deleted_at IS NULL AND s.member_id = ?
         AND e.list_id IN (SELECT id FROM my_lists)
       GROUP BY e.list_id
     ),
     settlement_agg AS (
       SELECT st.list_id,
              COALESCE(SUM(CASE WHEN st.from_id = ? THEN st.amount_paise
                                WHEN st.to_id = ? THEN -st.amount_paise
                                ELSE 0 END), 0) AS settlement_effect_paise
       FROM settlements st
       WHERE st.status = 'confirmed' AND st.list_id IN (SELECT id FROM my_lists)
       GROUP BY st.list_id
     )
     SELECT l.id, l.name, l.owner_id, l.created_at, l.icon, l.color,
            (SELECT COUNT(*) FROM list_members m2 WHERE m2.list_id = l.id) AS member_count,
            (SELECT GROUP_CONCAT(name, char(31)) FROM (
               SELECT u.name AS name FROM list_members mm JOIN users u ON u.id = mm.user_id
               WHERE mm.list_id = l.id ORDER BY mm.joined_at)) AS member_names_csv,
            COALESCE(ea.entry_count, 0) AS entry_count,
            COALESCE(ea.total_spent_paise, 0) AS total_spent_paise,
            COALESCE(ea.spent_by_me_paise, 0) AS spent_by_me_paise,
            COALESCE(ea.payer_effect_paise, 0) + COALESCE(sa.split_effect_paise, 0)
              + COALESCE(ta.settlement_effect_paise, 0) AS my_net_paise,
            (SELECT COUNT(*) FROM chat_messages cm
              LEFT JOIN chat_reads cr ON cr.list_id = cm.list_id AND cr.user_id = ?
              LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
              WHERE cm.list_id = l.id AND cm.deleted_at IS NULL AND cm.sender_id <> ?
                AND (cm.created_at > COALESCE(cr.last_read_created_at, 0)
                  OR (cm.created_at = COALESCE(cr.last_read_created_at, 0)
                    AND cm.id > COALESCE(cr.last_read_message_id, '')))
                AND (cm.created_at > COALESCE(cc.cleared_at, 0)
                  OR (cm.created_at = COALESCE(cc.cleared_at, 0)
                    AND cm.id > COALESCE(cc.cleared_message_id, '')))) AS chat_unread_count,
            (SELECT cr2.last_read_created_at FROM chat_reads cr2
              WHERE cr2.list_id = l.id AND cr2.user_id = ?) AS chat_last_read_created_at,
            (SELECT COALESCE(mu.muted, 0) FROM chat_mutes mu WHERE mu.list_id = l.id AND mu.user_id = ?) AS chat_muted,
            (SELECT COALESCE(cc.hidden, 0) FROM chat_clears cc WHERE cc.list_id = l.id AND cc.user_id = ?) AS chat_hidden,
            lm.id AS chat_last_message_id, lm.body AS chat_last_message_body,
            lm.sender_id AS chat_last_message_sender_id,
            lm.created_at AS chat_last_message_at,
            lu.name AS chat_last_message_sender_name
     FROM lists l
     JOIN list_members mine ON mine.list_id = l.id AND mine.user_id = ?
     LEFT JOIN entry_agg ea ON ea.list_id = l.id
     LEFT JOIN split_agg sa ON sa.list_id = l.id
     LEFT JOIN settlement_agg ta ON ta.list_id = l.id
     LEFT JOIN chat_messages lm ON lm.id = (
       SELECT cm.id FROM chat_messages cm
       LEFT JOIN chat_clears cc ON cc.list_id = cm.list_id AND cc.user_id = ?
       WHERE cm.list_id = l.id AND cm.deleted_at IS NULL
         AND (cm.created_at > COALESCE(cc.cleared_at, 0)
           OR (cm.created_at = COALESCE(cc.cleared_at, 0)
             AND cm.id > COALESCE(cc.cleared_message_id, '')))
       ORDER BY cm.created_at DESC, cm.id DESC LIMIT 1)
     LEFT JOIN users lu ON lu.id = lm.sender_id
     ORDER BY l.created_at DESC`)
    .bind(userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId, userId).all();
  // Member names isi ek query me (char(31) separator): pehle dusri D1
  // query jaati thi, login/bootstrap par wahi ek round-trip bacha.
  for (const list of lists) {
    list.member_names = list.member_names_csv ? list.member_names_csv.split('\x1f') : [];
    delete list.member_names_csv;
    list.chat_unread_count = Number(list.chat_unread_count || 0);
    list.chat_last_read_created_at = Number(list.chat_last_read_created_at || 0);
    list.chat_muted = Boolean(list.chat_muted);
    list.chat_hidden = Boolean(list.chat_hidden) && !list.chat_last_message_id;
    list.chat_last_message = list.chat_last_message_id ? {
      id: list.chat_last_message_id, body: list.chat_last_message_body,
      sender_id: list.chat_last_message_sender_id,
      sender_name: list.chat_last_message_sender_name || 'Deleted user',
      created_at: list.chat_last_message_at,
    } : null;
    delete list.chat_last_message_id; delete list.chat_last_message_body;
    delete list.chat_last_message_sender_id; delete list.chat_last_message_at;
    delete list.chat_last_message_sender_name;
  }
  return lists;
}


// ---------- Web Push ----------
const pushText = (value, max = 120) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 3) + '…' : text;
};
const pushPreview = (row, senderName = '', { inList = false } = {}) => {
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
async function deliverPush(env, userIds, payload) {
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
async function pushListMessage(env, listId, sender, row) {
  const { results } = await env.DB.prepare(
    `SELECT lm.user_id, l.name AS list_name FROM list_members lm
     JOIN lists l ON l.id = lm.list_id
     WHERE lm.list_id = ? AND lm.user_id <> ?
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
async function pushDmMessage(env, friendId, sender, row) {
  const allowed = await env.DB.prepare(
    `SELECT 1 AS ok FROM friendships f
     WHERE f.status = 'accepted'
       AND ((f.requester_id = ? AND f.addressee_id = ?)
         OR (f.addressee_id = ? AND f.requester_id = ?))
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = ? AND b.blocked_id = ?)
            OR (b.blocker_id = ? AND b.blocked_id = ?))
       AND NOT EXISTS (SELECT 1 FROM dm_mutes mu
         WHERE mu.user_id = ? AND mu.friend_id = ? AND mu.muted = 1)
       AND NOT EXISTS (SELECT 1 FROM dm_clears dc
         WHERE dc.user_id = ? AND dc.friend_id = ? AND dc.hidden = 1)`)
    .bind(sender.id, friendId, sender.id, friendId,
      friendId, sender.id, sender.id, friendId,
      friendId, sender.id, friendId, sender.id).first();
  if (!allowed) return;
  await deliverPush(env, [friendId], {
    title: sender.name, body: pushPreview(row, sender.name), tag: 'dm-' + sender.id, renotify: true,
    url: `/?chat=dm&friend=${encodeURIComponent(sender.id)}`,
  });
}
const queuePush = (ctx, promise) => {
  const safe = Promise.resolve(promise).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(safe);
  return safe;
};

// ---------- API ----------
async function handleApi(request, env, url, ctx) {
  const path = url.pathname;
  const method = request.method;
  const body = ['POST', 'PATCH', 'DELETE'].includes(method) ? await request.json().catch(() => ({})) : {};

  if (path === '/api/version') return json({ version: APP_VERSION });
  // Frontend ko batao Google button active hai ya "jald aa raha hai".
  if (path === '/api/config' && method === 'GET') {
    return json(appConfig(env), 200, { 'cache-control': 'private, max-age=30' });
  }
  if (path === '/api/auth/google/start' && method === 'GET') return googleStart(request, env, url);
  if (path === '/api/auth/google/callback' && method === 'GET') return googleCallback(request, env, url);

  // ----- auth -----
  if (path === '/api/signup' && method === 'POST') {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const upiId = String(body.upi_id || '').trim() || null;
    const wantedUsername = cleanUsername(body.username);
    if (name.length < 2) return bad('Enter your name');
    if (wantedUsername && !validUsername(wantedUsername)) {
      return bad('Username must be 3-20 characters: small letters, numbers or _');
    }
    if (wantedUsername && RESERVED_USERNAMES.has(wantedUsername)) return bad('That username is not available', 409);
    if (!validEmail(email)) return bad('Enter a valid email');
    if (password.length < 8) return bad('Password must be at least 8 characters');
    if (!validUpi(upiId)) return bad('That UPI ID does not look right (e.g. name@okaxis)');
    if (!(await rateLimit(env, `signup:${clientIp(request)}`, 5, 60 * 60 * 1000))) {
      return bad('Too many sign-up attempts. Try again in an hour.', 429);
    }
    if (env.TURNSTILE_SECRET) {
      const ok = await verifyTurnstile(env, body.turnstile_token, clientIp(request));
      if (!ok) return bad('Bot check failed, please try again', 403);
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) return bad('An account with this email already exists. Log in instead.', 409);
    if (wantedUsername && await usernameTaken(env, wantedUsername)) {
      return bad('That username is taken. Try another one.', 409);
    }
    const username = wantedUsername || await generateUsername(env, name, email);
    const recoveryCode = makeRecoveryCode();
    const userId = uid();
    await env.DB.prepare(
      'INSERT INTO users (id, name, email, password_hash, recovery_hash, upi_id, username, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(userId, name, email, await hashPassword(password), await hashPassword(recoveryCode), upiId, username, now(), now()).run();
    const cookie = await createSession(env, userId);
    // Recovery code dikhaya jata hai SIRF EK BAAR. Email/SMS nahi hai (₹0 design).
    return json({ user: { id: userId, name, email, upi_id: upiId, mobile_number: null, username, google: false, is_admin: isAdminUser(env, { email }) }, lists: [], ...appConfig(env), recovery_code: recoveryCode }, 201, { 'set-cookie': cookie });
  }

  if (path === '/api/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    // Rate-limit aur user lookup parallel (email UNIQUE index par hai);
    // blocked ho to password verify phir bhi nahi hota.
    const [allowed, user] = await Promise.all([
      rateLimit(env, `login:${clientIp(request)}:${email}`, 10, 15 * 60 * 1000),
      env.DB.prepare('SELECT id, name, email, upi_id, mobile_number, google_sub, username, password_hash, last_active_at FROM users WHERE email = ?').bind(email).first(),
    ]);
    if (!allowed) {
      const rl = await env.DB.prepare('SELECT window_start FROM rate_limits WHERE key = ?')
        .bind(`login:${clientIp(request)}:${email}`).first();
      const retryAfter = Math.max(1, Math.ceil(((rl?.window_start || now()) + 15 * 60 * 1000 - now()) / 1000));
      return json({ error: 'Too many wrong attempts. For your safety, login is locked for a while.',
        retry_after_seconds: retryAfter }, 429, { 'retry-after': String(retryAfter) });
    }
    if (user && user.password_hash === GOOGLE_ONLY) {
      return bad('This account was created with Google — use the Google button above', 401);
    }
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return bad('Wrong email or password', 401);
    }
    // Session + username + home lists parallel, aur lists login response
    // me hi — client ko alag /api/lists call nahi karni padti.
    const [cookie, fullUser, lists] = await Promise.all([
      createSession(env, user.id), ensureUsername(env, user), listsWithBalances(env, user.id),
      // Activity touch sirf purana ho tab — fresh login par extra query nahi.
      (!user.last_active_at || now() - user.last_active_at > ACTIVITY_TOUCH_MS)
        ? touchActivity(env, user.id) : Promise.resolve(),
    ]);
    return json({ user: publicUser(fullUser, env), lists, ...appConfig(env),
      overall_net_paise: lists.reduce((sum, l) => sum + l.my_net_paise, 0) },
      200, { 'set-cookie': cookie });
  }

  if (path === '/api/recover' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.recovery_code || '').trim().toUpperCase();
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 8) return bad('New password must be at least 8 characters');
    if (!(await rateLimit(env, `recover:${clientIp(request)}:${email}`, 5, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!user || !(await verifyPassword(code, user.recovery_hash))) {
      return bad('Wrong email or recovery code', 401);
    }
    const newCode = makeRecoveryCode();
    await env.DB.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?')
      .bind(await hashPassword(newPassword), await hashPassword(newCode), user.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    const [cookie, lists] = await Promise.all([createSession(env, user.id), listsWithBalances(env, user.id), touchActivity(env, user.id)]);
    return json({ user: publicUser(user, env), lists, ...appConfig(env),
      recovery_code: newCode }, 200, { 'set-cookie': cookie });
  }

  if (path === '/api/forgot-password' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return bad('Enter a valid email');
    if (!(await rateLimit(env, `forgot:${clientIp(request)}:${email}`, 5, 60 * 60 * 1000))
      || !(await rateLimit(env, `forgot-ip:${clientIp(request)}`, 20, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    if (!emailResetConfigured(env)) {
      // Jhootha "email sent" kabhi nahi — saaf batao, recovery code raasta hai.
      return json({ ok: true, email_reset: false,
        message: 'Email reset is not active yet. Use your recovery code to change your password.' });
    }
    const user = await env.DB.prepare('SELECT id, password_hash FROM users WHERE email = ?').bind(email).first();
    if (user && user.password_hash !== GOOGLE_ONLY) {
      const token = randomToken(32);
      const t = now();
      await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL').bind(user.id).run();
      await env.DB.prepare('INSERT INTO password_reset_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(await sha256Hex(token), user.id, t, t + RESET_TOKEN_MS).run();
      const link = `${url.origin}/?reset=${token}`;
      const sent = await sendResetEmail(env, email, link).catch(() => false);
      if (!sent) await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').bind(user.id).run();
    }
    // Anti-enumeration: email hai ya nahi, jawab hamesha ek jaisa.
    return json({ ok: true, email_reset: true,
      message: 'If an account exists for this email, a password reset link has been sent. Check your inbox.' });
  }

  if (path === '/api/reset-password' && method === 'POST') {
    const token = String(body.token || '');
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 8) return bad('New password must be at least 8 characters');
    if (!(await rateLimit(env, `reset:${clientIp(request)}`, 10, 60 * 60 * 1000))) {
      return bad('Too many attempts. Try again in an hour.', 429);
    }
    const row = token && await env.DB.prepare(
      'SELECT user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?')
      .bind(await sha256Hex(token)).first();
    if (!row || row.used_at || row.expires_at < now()) {
      return bad('This reset link is invalid or has expired. Ask for a new one.', 401);
    }
    const used = await env.DB.prepare(
      'UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL')
      .bind(now(), await sha256Hex(token)).run();
    if (!used.meta?.changes) return bad('This reset link has already been used.', 401);
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(await hashPassword(newPassword), row.user_id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
    await env.DB.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL').bind(row.user_id).run();
    return json({ ok: true, message: 'Password changed. Log in with your new password.' });
  }

  let me = await currentUser(request, env);
  if (!me) {
    // Boot par login screen ko config chahiye; bootstrap ke 401 me hi de do,
    // taaki client ko dusri /api/config call na karni pade.
    if (path === '/api/bootstrap' && method === 'GET') {
      return json({ error: 'Please log in first', ...appConfig(env) }, 401);
    }
    return bad('Please log in first', 401);
  }
  me = await ensureUsername(env, me);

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
           (SELECT COUNT(*) FROM list_members m WHERE m.user_id = u.id) AS lists_count,
           (SELECT COUNT(*) FROM entries e WHERE e.created_by = u.id AND e.deleted_at IS NULL) AS entries_count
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
        google: Boolean(u.google), lists_count: Number(u.lists_count || 0),
        entries_count: Number(u.entries_count || 0),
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

  if (path === '/api/me/export.json' && method === 'GET') {
    const lists = await listsWithBalances(env, me.id);
    const outLists = [];
    for (const l of lists) {
      const [members, entries, { results: photos },
        { results: settlements }, { results: history }, { results: chatMessages }] = await Promise.all([
        listMembers(env, l.id, { includeMobile: false }), listEntries(env, l.id),
        env.DB.prepare('SELECT entry_id, mime, byte_size, width, height, data FROM entry_photos WHERE list_id = ?').bind(l.id).all(),
        env.DB.prepare('SELECT * FROM settlements WHERE list_id = ? ORDER BY created_at').bind(l.id).all(),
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
      ]);
      const photoByEntry = new Map(photos.map((p) => [p.entry_id, {
        mime: p.mime, byte_size: p.byte_size, width: p.width, height: p.height,
        data_base64: b64(p.data instanceof Uint8Array ? p.data : new Uint8Array(p.data)),
      }]));
      for (const e of entries) if (photoByEntry.has(e.id)) e.photo = photoByEntry.get(e.id);
      outLists.push({ ...l, members, entries, settlements, history, chat_messages: chatMessages.map(chatMessageShape) });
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


  if (path === '/api/push/test' && method === 'POST') {
    if (!vapidConfigured(env)) return bad('Phone notifications are not active yet', 503);
    if (!(await rateLimit(env, `push-test:${me.id}`, 10, 60 * 60 * 1000))) {
      return bad('Too many test notifications. Try again later.', 429);
    }
    const sent = await deliverPush(env, [me.id], {
      title: 'SabkaSplit', body: 'Phone notifications are working ✓',
      tag: 'sabkasplit-test', url: '/',
    });
    return json({ ok: true, sent });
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
         JOIN lists l ON l.id = cm.list_id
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
                l.name AS list_name, l.icon AS list_icon, l.color AS list_color
         FROM history h
         JOIN list_members mine ON mine.list_id = h.list_id AND mine.user_id = ?
         JOIN lists l ON l.id = h.list_id
         LEFT JOIN users u ON u.id = h.actor_id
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
      const muted = body.muted === false ? 0 : 1;
      await env.DB.prepare(
        `INSERT INTO dm_mutes (user_id, friend_id, muted, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, friend_id) DO UPDATE SET muted = excluded.muted,
           updated_at = excluded.updated_at`)
        .bind(me.id, friendId, muted, now()).run();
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
      env.DB.prepare('INSERT INTO lists (id, name, owner_id, invite_token, created_at, icon, color) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(listId, name, me.id, inviteToken, t, icon, color),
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
      member_count: friends.length + 1 } }, 201);
  }

  const joinMatch = path.match(/^\/api\/join\/([A-Za-z0-9_-]+)$/);
  if (joinMatch && method === 'POST') {
    const list = await env.DB.prepare('SELECT * FROM lists WHERE invite_token = ?').bind(joinMatch[1]).first();
    if (!list) return bad('This invite link is invalid or expired', 404);
    const already = await requireMember(env, list.id, me.id);
    if (!already) {
      const { results: existingMembers } = await env.DB.prepare(
        'SELECT user_id FROM list_members WHERE list_id = ?').bind(list.id).all();
      await env.DB.prepare('INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
        .bind(list.id, me.id, 'member', now()).run();
      await logHistory(env, list.id, me.id, 'member_join', `${me.name} joined the list`);
      // Link/QR se juda = list ke logo ko jaanta hai, apne aap dost.
      for (const m of existingMembers) await makeFriends(env, me.id, m.user_id);
    }
    return json({ list: { id: list.id, name: list.name } });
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
      detailData = { entries, settlements: settlementsRes.results, history: historyRes.results, chat };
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
        list: { id: list.id, name: list.name, owner_id: list.owner_id, invite_token: list.invite_token, icon: list.icon || null, color: list.color || null },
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
        env.DB.prepare(`DELETE FROM entry_splits WHERE entry_id IN
                        (SELECT id FROM entries WHERE list_id = ?)`).bind(listId),
        env.DB.prepare('DELETE FROM settlements WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM history WHERE list_id = ?').bind(listId),
        env.DB.prepare('DELETE FROM entries WHERE list_id = ?').bind(listId),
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
      await env.DB.prepare('UPDATE lists SET invite_token = ? WHERE id = ?').bind(token, listId).run();
      return json({ invite_token: token });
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
      const muted = body.muted === false ? 0 : 1;
      await env.DB.prepare(
        `INSERT INTO chat_mutes (list_id, user_id, muted, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(list_id, user_id) DO UPDATE SET muted = excluded.muted,
           updated_at = excluded.updated_at`)
        .bind(listId, me.id, muted, now()).run();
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
    if (sub === '/settlements' && method === 'POST') {
      const { from_id, to_id, amount_paise } = body;
      if (!memberIds.has(from_id) || !memberIds.has(to_id) || from_id === to_id) return bad('Invalid member');
      if (!Number.isInteger(amount_paise) || amount_paise <= 0) return bad('Enter a valid amount');
      if (from_id !== me.id) return bad('Only the person paying can mark it as paid', 403);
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

function parseEntry(body, memberIds) {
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

async function verifyTurnstile(env, token, ip) {
  if (!token) return false;
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
  });
  const data = await res.json().catch(() => ({}));
  return data.success === true;
}
