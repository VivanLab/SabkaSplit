import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

function makeEnv(extra = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'])
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, env: { DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } }, ...extra } };
}
async function call(env, path, body, cookie) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  }), env);
  return { status: res.status, data: await res.json().catch(() => ({})),
    cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

test('reset: bina Resend config ke jhootha sent nahi, recovery code bolta hai', async () => {
  const { env } = makeEnv();
  await call(env, '/api/signup', { name: 'Test User', email: 'r@test.in', password: 'password123' });
  const r = await call(env, '/api/forgot-password', { email: 'r@test.in' });
  assert.equal(r.data.email_reset, false);
  assert.match(r.data.message, /not active yet/);
  assert.match(r.data.message, /recovery code/);
});

test('reset: link lifecycle — hashed token, 1h expiry, single-use, sessions invalid', async () => {
  const sent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url, body: JSON.parse(opts.body) }); return { ok: true }; };
  try {
    const { db, env } = makeEnv({ RESEND_API_KEY: 'test-key', RESEND_FROM: 'SabkaSplit <reset@test.in>' });
    // Sender configured hai, isliye signup par pehle verification email
    // jata hai; verify karke login, phir reset email dusra hoga.
    await call(env, '/api/signup', { name: 'Test User', email: 'r@test.in', password: 'password123' });
    assert.equal(sent.length, 1);
    assert.match(sent[0].body.text, /verify=/);
    await call(env, '/api/verify-email', { token: sent[0].body.text.match(/verify=([A-Za-z0-9_-]+)/)[1] });
    const oldCookie = (await call(env, '/api/login', { email: 'r@test.in', password: 'password123' })).cookie;
    const r = await call(env, '/api/forgot-password', { email: 'r@test.in' });
    assert.equal(r.data.email_reset, true);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].url, 'https://api.resend.com/emails');
    const token = sent[1].body.text.match(/reset=([A-Za-z0-9_-]+)/)[1];
    const row = db.prepare('SELECT * FROM password_reset_tokens').get();
    assert.notEqual(row.token_hash, token); // raw token DB me nahi
    assert.ok(row.expires_at - row.created_at <= 60 * 60 * 1000 + 1000);
    // galat token reject
    assert.equal((await call(env, '/api/reset-password', { token: 'galat', new_password: 'newpassword1' })).status, 401);
    // sahi token: password badla, purana session gaya
    assert.equal((await call(env, '/api/reset-password', { token, new_password: 'newpassword1' })).status, 200);
    const me = await worker.fetch(new Request('http://localhost/api/me', { headers: { cookie: oldCookie } }), env);
    assert.equal(me.status, 401);
    // reuse reject
    assert.equal((await call(env, '/api/reset-password', { token, new_password: 'anotherpass1' })).status, 401);
    // naya password login, purana nahi
    assert.equal((await call(env, '/api/login', { email: 'r@test.in', password: 'newpassword1' })).status, 200);
    assert.equal((await call(env, '/api/login', { email: 'r@test.in', password: 'password123' })).status, 401);
    // expired token reject
    await call(env, '/api/forgot-password', { email: 'r@test.in' });
    const token2 = sent[2].body.text.match(/reset=([A-Za-z0-9_-]+)/)[1];
    db.prepare('UPDATE password_reset_tokens SET expires_at = ? WHERE used_at IS NULL').run(Date.now() - 1000);
    assert.equal((await call(env, '/api/reset-password', { token: token2, new_password: 'expiredpass1' })).status, 401);
    // anti-enumeration: na-maujood email par bhi wahi jawab, email nahi gaya
    const before = sent.length;
    const ghost = await call(env, '/api/forgot-password', { email: 'ghost@test.in' });
    assert.equal(ghost.data.message, r.data.message);
    assert.equal(sent.length, before);
  } finally { globalThis.fetch = origFetch; }
});

test('reset: rate limit 5/hour per email', async () => {
  const { env } = makeEnv({ RESEND_API_KEY: 'k', RESEND_FROM: 'a@b.in' });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true });
  try {
    let last;
    for (let i = 0; i < 6; i++) last = await call(env, '/api/forgot-password', { email: 'x@test.in' });
    assert.equal(last.status, 429);
  } finally { globalThis.fetch = origFetch; }
});

test('eye toggle: login/signup/change/delete/reset sab pwField se', () => {
  const app = readAppSource();
  const css = readStyleSource();
  assert.ok(app.includes('data-eye'));
  assert.ok(app.includes("pwField('password', 'Password'"));
  assert.ok(app.includes("pwField('current_password'"));
  assert.ok(app.includes("pwField('password', 'Your password'"));
  assert.ok(app.includes("pwField('new_password', 'New password'"));
  assert.ok(app.includes('bindEyeToggles'));
  assert.ok(css.includes('.eyebtn{position:absolute'));
  assert.ok(app.includes('Email reset link'));
  assert.ok(app.includes('Email reset is not active yet'));
});
