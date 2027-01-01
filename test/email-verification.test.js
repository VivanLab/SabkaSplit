import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

const MIGRATIONS = ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'];

function makeEnv(extra = {}, { grandfather = true } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) {
    if (f === '0019_email_verification.sql' && grandfather) {
      // Purana user migration se pehle: grandfather hona chahiye.
      db.prepare("INSERT INTO users (id, name, email, password_hash, recovery_hash, created_at) VALUES ('old1','Old User','old@test.in','x','y',123)").run();
    }
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, env: { DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } }, ...extra } };
}
async function call(env, path, body) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), env);
  return { status: res.status, data: await res.json().catch(() => ({})),
    cookie: res.headers.get('set-cookie') || '' };
}
const BREVO = { BREVO_API_KEY: 'test-brevo-key', EMAIL_FROM: 'SabkaSplit <owner@gmail.com>' };

test('verify: Brevo configured signup -> no session, login blocked, link verifies once, then login', async () => {
  const sent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url, headers: opts.headers, body: JSON.parse(opts.body) }); return { ok: true, status: 201 }; };
  try {
    const { db, env } = makeEnv(BREVO);
    // grandfathered purana user
    assert.equal(db.prepare("SELECT email_verified_at FROM users WHERE id='old1'").get().email_verified_at, 123);

    const su = await call(env, '/api/signup', { name: 'New User', email: 'new@test.in', password: 'password123' });
    assert.equal(su.status, 201);
    assert.equal(su.data.verification_required, true);
    assert.ok(su.data.recovery_code);
    assert.equal(su.cookie.includes('tk_session'), false); // session nahi
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(sent[0].headers['api-key'], 'test-brevo-key');
    assert.deepEqual(sent[0].body.sender, { name: 'SabkaSplit', email: 'owner@gmail.com' });
    assert.deepEqual(sent[0].body.to, [{ email: 'new@test.in' }]);
    const token = sent[0].body.textContent.match(/verify=([A-Za-z0-9_-]+)/)[1];
    const row = db.prepare('SELECT * FROM email_verification_tokens').get();
    assert.notEqual(row.token_hash, token);
    assert.ok(row.expires_at - row.created_at <= 24 * 60 * 60 * 1000 + 1000);
    assert.equal(db.prepare("SELECT email_verified_at FROM users WHERE email='new@test.in'").get().email_verified_at, null);

    // login + recover dono blocked, resend screen ke liye flag
    const login = await call(env, '/api/login', { email: 'new@test.in', password: 'password123' });
    assert.equal(login.status, 403);
    assert.equal(login.data.email_unverified, true);
    const rec = await call(env, '/api/recover', { email: 'new@test.in', recovery_code: su.data.recovery_code, new_password: 'newpassword1' });
    assert.equal(rec.status, 403);
    assert.equal(rec.data.email_unverified, true);

    // galat token, sahi token, reuse
    assert.equal((await call(env, '/api/verify-email', { token: 'galat' })).status, 401);
    const ok = await call(env, '/api/verify-email', { token });
    assert.equal(ok.status, 200);
    assert.match(ok.data.message, /Email verified/);
    assert.equal((await call(env, '/api/verify-email', { token })).status, 401);
    assert.ok(db.prepare("SELECT email_verified_at FROM users WHERE email='new@test.in'").get().email_verified_at);
    assert.equal((await call(env, '/api/login', { email: 'new@test.in', password: 'password123' })).status, 200);
  } finally { globalThis.fetch = origFetch; }
});

test('verify: resend anti-enumeration + naya token purana band + expired reject', async () => {
  const sent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, status: 201 }; };
  try {
    const { db, env } = makeEnv(BREVO);
    await call(env, '/api/signup', { name: 'Re User', email: 're@test.in', password: 'password123' });
    const token1 = sent[0].textContent.match(/verify=([A-Za-z0-9_-]+)/)[1];
    const ghost = await call(env, '/api/resend-verification', { email: 'ghost@test.in' });
    const again = await call(env, '/api/resend-verification', { email: 're@test.in' });
    assert.equal(ghost.data.message, again.data.message);
    assert.equal(sent.length, 2); // ghost ko email nahi gaya
    const token2 = sent[1].textContent.match(/verify=([A-Za-z0-9_-]+)/)[1];
    assert.notEqual(token1, token2);
    assert.equal((await call(env, '/api/verify-email', { token: token1 })).status, 401); // purana band
    db.prepare('UPDATE email_verification_tokens SET expires_at = ? WHERE used_at IS NULL').run(Date.now() - 1000);
    assert.equal((await call(env, '/api/verify-email', { token: token2 })).status, 401); // expired
  } finally { globalThis.fetch = origFetch; }
});

test('verify: sender configured nahi to signup pehle jaisa turant login, jhootha claim nahi', async () => {
  const { db, env } = makeEnv();
  const su = await call(env, '/api/signup', { name: 'Free User', email: 'free@test.in', password: 'password123' });
  assert.equal(su.status, 201);
  assert.equal(su.data.verification_required, undefined);
  assert.equal(su.data.email_verification, false);
  assert.ok(su.cookie.includes('tk_session') || su.data.user);
  assert.ok(db.prepare("SELECT email_verified_at FROM users WHERE email='free@test.in'").get().email_verified_at);
  const resend = await call(env, '/api/resend-verification', { email: 'free@test.in' });
  assert.equal(resend.data.email_verification, false);
  assert.match(resend.data.message, /not active yet/);
});

test('verify: Brevo se password reset bhi jata hai (ek hi zero-cost sender)', async () => {
  const sent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url, body: JSON.parse(opts.body) }); return { ok: true, status: 201 }; };
  try {
    const { env } = makeEnv(BREVO);
    await call(env, '/api/signup', { name: 'Reset User', email: 'reset@test.in', password: 'password123' });
    const token = sent[0].body.textContent.match(/verify=([A-Za-z0-9_-]+)/)[1];
    await call(env, '/api/verify-email', { token });
    const r = await call(env, '/api/forgot-password', { email: 'reset@test.in' });
    assert.equal(r.data.email_reset, true);
    assert.equal(sent[1].url, 'https://api.brevo.com/v3/smtp/email');
    assert.match(sent[1].body.textContent, /reset=/);
  } finally { globalThis.fetch = origFetch; }
});

test('verify: UI markers — verify screen, resend, signup note', () => {
  const app = readAppSource();
  for (const marker of ['Verify my email', 'Resend verification email', 'verification_required',
    '/api/verify-email', '/api/resend-verification', 'email_unverified',
    'We will email you a verification link']) {
    assert.ok(app.includes(marker), marker);
  }
});
