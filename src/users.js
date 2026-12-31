import { GOOGLE_ONLY, b64url, clientIp, createSession, fromB64, json, now, randomToken, rateLimit, timingSafeEqual, touchActivity, uid } from './core.js';
import { validUpiId } from './money.js';

// ---------- usernames + friends ----------
export const validUsername = (u) => /^[a-z0-9_]{3,20}$/.test(u);
export const cleanUsername = (u) => String(u || '').trim().toLowerCase().replace(/^@/, '');
export const RESERVED_USERNAMES = new Set(['admin', 'sabkasplit', 'travelkhata', 'support', 'help', 'system', 'root']);

export async function usernameTaken(env, username, exceptId = null) {
  const row = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  return Boolean(row && row.id !== exceptId);
}

// Auto-username from email/name, made unique with a number suffix.
export async function generateUsername(env, name, email) {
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
export async function ensureUsername(env, user) {
  if (user.username) return user;
  const username = await generateUsername(env, user.name, user.email);
  await env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(username, user.id).run();
  return { ...user, username };
}

// Make two users friends (accepted). Used by invite-link join and
// add-friend-to-list: sharing a list means you know each other.
export async function isBlockedEither(env, a, b) {
  const row = await env.DB.prepare(
    `SELECT 1 AS x FROM user_blocks
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
    .bind(a, b, b, a).first();
  return Boolean(row);
}
export async function makeFriends(env, a, b) {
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

export async function friendshipBetween(env, a, b) {
  return env.DB.prepare(
    `SELECT * FROM friendships
     WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`)
    .bind(a, b, b, a).first();
}

// Pairwise balance with each friend across shared lists.
// Positive = friend owes me. Entries: payer me + friend's split share = +;
// payer friend + my share = -. Income reverses. Confirmed settlements adjust.
export async function friendBalances(env, meId, friendIds) {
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
export const googleConfigured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
// Zero-cost mail route (owner decision 2026-12-30: verification only if
// cost is truly zero, no domain purchase): Brevo free plan sends
// 300 emails/day, no card, and a single verified sender address is enough
// -- no owned domain/DNS. Caveat, plainly: with a free-mail sender (Gmail)
// Brevo rewrites the visible From to its own @brevosend.com address
// (replies still go to the sender), and the account needs approval +
// phone verification before first send. Resend stays supported for the
// day a domain exists (its test sender only mails the account owner).
// Active only when BOTH key + sender are set; otherwise email features
// stay honestly inactive and signup keeps working as before.
export const emailFrom = (env) => String(env.EMAIL_FROM || env.BREVO_FROM || env.RESEND_FROM || '').trim();
export const parseEmailFrom = (env) => {
  const raw = emailFrom(env);
  const m = raw.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/);
  if (m) return { name: m[1].trim() || 'SabkaSplit', email: m[2].trim().toLowerCase() };
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)
    ? { name: 'SabkaSplit', email: raw.toLowerCase() } : null;
};
export const brevoConfigured = (env) => Boolean(env.BREVO_API_KEY && parseEmailFrom(env));
export const resendConfigured = (env) => Boolean(env.RESEND_API_KEY && parseEmailFrom(env));
export const emailSendingConfigured = (env) => brevoConfigured(env) || resendConfigured(env);
export const emailResetConfigured = emailSendingConfigured;
export const RESET_TOKEN_MS = 60 * 60 * 1000; // reset link 1 ghante me expire
export const VERIFY_TOKEN_MS = 24 * 60 * 60 * 1000; // verify link 24 ghante

export async function sendEmail(env, { to, subject, text, html }) {
  const from = parseEmailFrom(env);
  if (!from) return false;
  if (brevoConfigured(env)) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: from,
        replyTo: from,
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
    });
    return res.ok;
  }
  if (resendConfigured(env)) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: emailFrom(env), to: [to], subject, text, html }),
    });
    return res.ok;
  }
  return false;
}

export async function sendResetEmail(env, to, link) {
  return sendEmail(env, {
    to,
    subject: 'Reset your SabkaSplit password',
    text: `Someone asked to reset the password for your SabkaSplit account.\n\nOpen this link within 1 hour to set a new password:\n${link}\n\nThe link works only once. If you did not ask for this, ignore this email — your password stays the same.`,
    html: `<p>Someone asked to reset the password for your SabkaSplit account.</p><p><a href="${link}">Set a new password</a> — this link works once and expires in 1 hour.</p><p>If you did not ask for this, ignore this email. Your password stays the same.</p>`,
  });
}

export async function sendVerificationEmail(env, to, link) {
  return sendEmail(env, {
    to,
    subject: 'Verify your email for SabkaSplit',
    text: `Welcome to SabkaSplit.\n\nOpen this link within 24 hours and tap "Verify my email" to activate your account:\n${link}\n\nThe link works only once. If you did not create this account, ignore this email.`,
    html: `<p>Welcome to SabkaSplit.</p><p><a href="${link}">Verify your email</a> — open the link within 24 hours and tap &quot;Verify my email&quot; to activate your account. The link works only once.</p><p>If you did not create this account, ignore this email.</p>`,
  });
}
export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

export function cookieValue(request, name) {
  const match = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}
export const oauthCookie = (name, value, maxAge = 600) =>
  `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=${maxAge}`;
export const clearOauthCookies = (headers) => {
  for (const n of ['tk_oauth_state', 'tk_oauth_verifier', 'tk_oauth_nonce', 'tk_oauth_join']) {
    headers.append('set-cookie', oauthCookie(n, '', 0));
  }
};
// Galti par user ko app par wapas bhejo samajh-aane-wale code ke saath;
// andar ki detail (token, Google error) kabhi URL me nahi.
export function authRedirect(code) {
  const headers = new Headers({ location: code ? `/?auth_error=${code}` : '/' });
  clearOauthCookies(headers);
  return new Response(null, { status: 302, headers });
}

export async function googleStart(request, env, url) {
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

export let jwksCache = { keys: [], fetchedAt: 0 };
export async function googleJwks(force = false) {
  if (!force && jwksCache.keys.length && now() - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error('jwks fetch fail');
  const data = await res.json();
  jwksCache = { keys: data.keys || [], fetchedAt: now() };
  return jwksCache.keys;
}

export const b64urlToBytes = (s) => fromB64(s.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
export const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

// id_token ki poori jaanch: RS256 signature Google JWKS se, iss, aud, exp, nonce.
export async function verifyGoogleIdToken(idToken, env, expectedNonce) {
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

export async function googleCallback(request, env, url) {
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
      await env.DB.prepare('UPDATE users SET google_sub = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').bind(claims.sub, now(), byEmail.id).run();
      user = { ...byEmail, google_sub: claims.sub };
    } else {
      const userId = uid();
      const name = String(claims.name || '').trim() || email.split('@')[0];
      const username = await generateUsername(env, name, email);
      await env.DB.prepare(
        'INSERT INTO users (id, name, email, password_hash, recovery_hash, upi_id, google_sub, username, created_at, last_active_at, email_verified_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)')
        .bind(userId, name, email, GOOGLE_ONLY, GOOGLE_ONLY, claims.sub, username, now(), now(), now()).run();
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
export function normalizeMobileNumber(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  let v = raw.replace(/[\s().-]/g, '');
  if (v.startsWith('00')) v = '+' + v.slice(2);
  if (/^[6-9]\d{9}$/.test(v)) v = '+91' + v;
  else if (/^0[6-9]\d{9}$/.test(v)) v = '+91' + v.slice(1);
  else if (/^91[6-9]\d{9}$/.test(v)) v = '+' + v;
  return /^\+[1-9]\d{7,14}$/.test(v) ? v : undefined;
}
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const validUpi = (u) => !u || validUpiId(u);

export async function logHistory(env, listId, actorId, action, summary, meta = {}) {
  await env.DB.prepare(
    `INSERT INTO history
       (id, list_id, actor_id, action, summary, created_at, settlement_id, objection_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(uid(), listId, actorId, action, summary, meta.created_at || now(),
      meta.settlement_id || null, meta.objection_id || null).run();
}

export async function requireMember(env, listId, userId) {
  const row = await env.DB.prepare('SELECT role FROM list_members WHERE list_id = ? AND user_id = ?')
    .bind(listId, userId).first();
  return row || null;
}

export async function listMembers(env, listId, { includeMobile = true } = {}) {
  // Mobile sirf shared-list members ko settlement reminder ke liye;
  // export me dusre members ka number nahi jata.
  const mobileCol = includeMobile ? 'u.mobile_number,' : 'NULL AS mobile_number,';
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.upi_id, ${mobileCol} u.username, m.role FROM list_members m JOIN users u ON u.id = m.user_id
     WHERE m.list_id = ? ORDER BY m.joined_at`).bind(listId).all();
  return results;
}

export async function listEntries(env, listId) {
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


