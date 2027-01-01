import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// Google OAuth test: asal RSA keypair se id_token sign karke, Google ke
// token + JWKS endpoints ko fetch-stub se mock karte hain. Worker ki poori
// jaanch (signature/iss/aud/exp/nonce/email_verified) asal code se hoti hai.

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
let keyPair, jwk, env, db;
let nextClaims = null; // har test apne claims set karta hai

function makeEnv(extra = {}) {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_google_login.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_friends.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0004_list_icon_color.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0005_offline_client_uuid.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0006_password_reset_tokens.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0008_entry_photos.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0009_last_active.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0010_mobile_number.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0011_list_chat.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0012_friend_dm.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0013_safe_chat_phase1.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0014_safe_chat_phase2.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0015_web_push.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0016_safe_chat_pin.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0017_cashbook.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0018_invite_expiry.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0019_email_verification.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0020_csv_import.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0021_push_preferences.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0022_settlement_objections.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0025_import_complete.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0026_full_app_lock.sql', import.meta.url), 'utf8'));
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'test-secret',
    DB: {
      prepare: (sql) => wrap(sql),
      batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
    },
    ...extra,
  };
}

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
async function signIdToken(claims) {
  const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-key-1', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    exp: Math.floor(Date.now() / 1000) + 3600,
    iat: Math.floor(Date.now() / 1000),
    ...claims,
  }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

before(async () => {
  keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  jwk.kid = 'test-key-1'; jwk.alg = 'RS256'; jwk.use = 'sig';
  env = makeEnv();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [jwk] });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.ok(form.get('code_verifier'), 'PKCE verifier gaya');
      assert.equal(form.get('redirect_uri'), 'http://localhost/api/auth/google/callback');
      return Response.json({ id_token: await signIdToken(nextClaims), token_type: 'Bearer' });
    }
    return realFetch(input, init);
  };
});

function cookiesOf(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  return raw.filter(Boolean).map((c) => c.split(';')[0]).join('; ');
}

// Start -> Google se wapas callback, asal browser jaisa flow.
async function googleLogin(claims, { tamperState = false } = {}) {
  const start = await worker.fetch(new Request('http://localhost/api/auth/google/start'), env);
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(loc.searchParams.get('scope'), 'openid email profile');
  const state = loc.searchParams.get('state');
  const nonce = loc.searchParams.get('nonce');
  nextClaims = { nonce, ...claims };
  const cbState = tamperState ? 'galat-state' : state;
  const cb = await worker.fetch(new Request(
    `http://localhost/api/auth/google/callback?code=test-code&state=${cbState}`,
    { headers: { cookie: cookiesOf(start) } }), env);
  return cb;
}

async function me(cookie) {
  const res = await worker.fetch(new Request('http://localhost/api/me', { headers: { cookie } }), env);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

test('config: configured hai to google_login true; bina secret ke false + start graceful', async () => {
  const cfg = await (await worker.fetch(new Request('http://localhost/api/config'), env)).json();
  assert.equal(cfg.google_login, true);
  const bare = makeEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
  const cfg2 = await (await worker.fetch(new Request('http://localhost/api/config'), bare)).json();
  assert.equal(cfg2.google_login, false);
  const start = await worker.fetch(new Request('http://localhost/api/auth/google/start'), bare);
  assert.equal(start.status, 302);
  assert.equal(start.headers.get('location'), '/?auth_error=google_jald');
  env = makeEnv(); // saaf DB aage ke tests ke liye
});

test('naya Google user: account banta hai, session milta hai, naam Google se', async () => {
  const cb = await googleLogin({
    sub: 'google-sub-1', email: 'Naya@Gmail.com', email_verified: true, name: 'Naya User',
  });
  assert.equal(cb.status, 302, cb.headers.get('location'));
  assert.equal(cb.headers.get('location'), '/');
  const who = await me(cookiesOf(cb));
  assert.equal(who.status, 200);
  assert.equal(who.data.user.name, 'Naya User');
  assert.equal(who.data.user.email, 'naya@gmail.com');
  assert.equal(who.data.user.google, true);
  // Password raasta Google-only account par band, saaf message ke saath
  const pw = await worker.fetch(new Request('http://localhost/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'naya@gmail.com', password: 'kuch-bhi-123' }),
  }), env);
  assert.equal(pw.status, 401);
  assert.match((await pw.json()).error, /created with Google/);
});

test('wapas aane wala Google user: wahi account, duplicate nahi', async () => {
  const before1 = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const cb = await googleLogin({
    sub: 'google-sub-1', email: 'naya@gmail.com', email_verified: true, name: 'Naya User',
  });
  assert.equal(cb.headers.get('location'), '/');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM users').get().c, before1);
});

test('verified email purane password account se mile to link, duplicate nahi; dono login chalte hain', async () => {
  const signup = await worker.fetch(new Request('http://localhost/api/signup', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Purana User', email: 'purana@test.in', password: 'password123' }),
  }), env);
  assert.equal(signup.status, 201);
  const before1 = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const cb = await googleLogin({
    sub: 'google-sub-2', email: 'purana@test.in', email_verified: true, name: 'Purana G',
  });
  assert.equal(cb.headers.get('location'), '/');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM users').get().c, before1, 'duplicate account nahi bana');
  const row = db.prepare('SELECT google_sub, name FROM users WHERE email = ?').get('purana@test.in');
  assert.equal(row.google_sub, 'google-sub-2');
  assert.equal(row.name, 'Purana User', 'purana naam nahi badla');
  const pw = await worker.fetch(new Request('http://localhost/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'purana@test.in', password: 'password123' }),
  }), env);
  assert.equal(pw.status, 200, 'password login ab bhi chalta hai');
});

test('dusra Google sub usi email se link nahi hota', async () => {
  const cb = await googleLogin({
    sub: 'google-sub-3', email: 'purana@test.in', email_verified: true, name: 'Koi Aur',
  });
  assert.equal(cb.headers.get('location'), '/?auth_error=google_dusra');
});

test('unverified email reject', async () => {
  const cb = await googleLogin({
    sub: 'google-sub-4', email: 'nakli@test.in', email_verified: false, name: 'Nakli',
  });
  assert.equal(cb.headers.get('location'), '/?auth_error=google_email');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM users WHERE email = ?').get('nakli@test.in').c, 0);
});

test('galat state reject', async () => {
  const cb = await googleLogin(
    { sub: 'google-sub-5', email: 'x@test.in', email_verified: true, name: 'X' },
    { tamperState: true });
  assert.equal(cb.headers.get('location'), '/?auth_error=google_galat');
});

test('galat aud / purana exp reject', async () => {
  const cb1 = await googleLogin({
    sub: 'google-sub-6', email: 'y@test.in', email_verified: true, name: 'Y', aud: 'dusri-app',
  });
  assert.equal(cb1.headers.get('location'), '/?auth_error=google_galat');
  const cb2 = await googleLogin({
    sub: 'google-sub-6', email: 'y@test.in', email_verified: true, name: 'Y',
    exp: Math.floor(Date.now() / 1000) - 60,
  });
  assert.equal(cb2.headers.get('location'), '/?auth_error=google_galat');
});

test('callback throttling: 20 koshish ke baad 429-wala redirect', async () => {
  let last;
  for (let i = 0; i < 21; i++) {
    last = await worker.fetch(new Request(
      'http://localhost/api/auth/google/callback?code=x&state=y'), env);
  }
  assert.equal(last.headers.get('location'), '/?auth_error=bahut_koshish');
});
