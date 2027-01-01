import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'])
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, params = []) => ({ bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params) });
  return { db, DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, recoveryCode;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'Pin User', email: 'pin@test.in', password: 'password123' } });
  recoveryCode = A.data.recovery_code;
  assert.equal(A.data.user.safe_chat_lock, false);
});

test('set PIN: hashed at rest, bootstrap shows lock on, verify works', async () => {
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1234' } })).data.safe_chat_lock, false);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '12' } })).status, 400);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: 'abcd' } })).status, 400);
  const set = await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '2580' } });
  assert.equal(set.status, 200); assert.equal(set.data.safe_chat_lock, true);
  const row = env.db.prepare('SELECT safe_chat_pin_hash FROM users WHERE id = ?').get(A.data.user.id);
  assert.ok(row.safe_chat_pin_hash.startsWith('pbkdf2$'));
  assert.ok(!row.safe_chat_pin_hash.includes('2580'));
  const boot = await call('/api/bootstrap', { cookie: A.cookie });
  assert.equal(boot.data.user.safe_chat_lock, true);
  assert.ok(!JSON.stringify(boot.data).includes('safe_chat_pin_hash'));
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '2580' } })).status, 200);
});

test('wrong PIN attempts counted, 5 wrong locks entry for window', async () => {
  for (let i = 1; i <= 5; i++) {
    const r = await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '9999' } });
    assert.equal(r.status, 401);
    assert.equal(r.data.attempts_left, 5 - i);
  }
  const blocked = await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '2580' } });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.data.retry_after_seconds > 0);
  // Window khatm simulate karo, phir sahi PIN chalega aur counter saaf.
  env.db.prepare("UPDATE rate_limits SET window_start = window_start - 16*60*1000 WHERE key LIKE 'safe-chat-pin:%'").run();
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '2580' } })).status, 200);
  assert.equal(env.db.prepare("SELECT COUNT(*) c FROM rate_limits WHERE key LIKE 'safe-chat-pin:%'").get().c, 0);
});

test('change/remove need current PIN or password', async () => {
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1111' } })).status, 401);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1111', current_pin: '0000' } })).status, 401);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1111', current_pin: '2580' } })).status, 200);
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1111' } })).status, 200);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'DELETE', cookie: A.cookie, body: {} })).status, 401);
  const removed = await call('/api/me/safe-chat-pin', { method: 'DELETE', cookie: A.cookie, body: { password: 'password123' } });
  assert.equal(removed.status, 200); assert.equal(removed.data.safe_chat_lock, false);
});

test('forgot PIN: password or recovery code resets', async () => {
  await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '4321' } });
  assert.equal((await call('/api/me/safe-chat-pin/reset', { method: 'POST', cookie: A.cookie, body: { password: 'wrong-password' } })).status, 401);
  const byRecovery = await call('/api/me/safe-chat-pin/reset', { method: 'POST', cookie: A.cookie, body: { recovery_code: recoveryCode } });
  assert.equal(byRecovery.status, 200); assert.equal(byRecovery.data.safe_chat_lock, false);
  await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '4321' } });
  const byPassword = await call('/api/me/safe-chat-pin/reset', { method: 'POST', cookie: A.cookie, body: { password: 'password123' } });
  assert.equal(byPassword.status, 200);
  assert.equal((await call('/api/bootstrap', { cookie: A.cookie })).data.user.safe_chat_lock, false);
});

test('PIN endpoints need login', async () => {
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', body: { pin: '1234' } })).status, 401);
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', body: { pin: '1234' } })).status, 401);
});

test('UI markers: lock row, PIN pad, gate on tab/DM/list chat, relock', () => {
  const app = readAppSource();
  const css = readStyleSource();
  for (const m of ["row('chatlock', ICONS.chatlock, 'Safe Chat lock'", 'viewSafeChatLock',
    'Safe Chat is locked', 'Enter your 4-digit PIN', 'data-pin-key', 'pin-forgot',
    'safeChatLocked()', 'relockSafeChat()', 'chatLockPending',
    "api('/api/me/safe-chat-pin/verify'", 'pin-set-form', 'pin-change-form',
    'pin-remove-form', 'pin-reset-form', 'Forgot PIN?', 'New Safe Chat message',
    '🔒 Safe Chat locked']) assert.ok(app.includes(m), m);
  for (const m of ['.chat-lock', '.pin-pad', '.pin-key', '.pin-dots i.filled']) assert.ok(css.includes(m), m);
});
