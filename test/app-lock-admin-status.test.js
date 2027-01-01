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
  return { db, ADMIN_EMAILS: 'admin@test.in',
    DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, admin, recoveryCode;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'Lock User', email: 'lock@test.in', password: 'password123' } });
  recoveryCode = A.data.recovery_code;
  admin = await call('/api/signup', { method: 'POST', body: { name: 'Admin User', email: 'admin@test.in', password: 'password123' } });
  assert.equal(A.data.user.app_lock, false);
  assert.equal(A.data.user.safe_chat_lock, false);
});

test('full app PIN independent of safe chat PIN, hashed, bootstrap flags', async () => {
  assert.equal((await call('/api/me/app-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } })).data.app_lock, true);
  assert.equal((await call('/api/me/safe-chat-pin', { method: 'POST', cookie: A.cookie, body: { pin: '2468' } })).data.safe_chat_lock, true);
  const row = env.db.prepare('SELECT app_pin_hash, safe_chat_pin_hash FROM users WHERE id = ?').get(A.data.user.id);
  assert.ok(row.app_pin_hash.startsWith('pbkdf2$') && !row.app_pin_hash.includes('1357'));
  assert.notEqual(row.app_pin_hash, row.safe_chat_pin_hash);
  const boot = await call('/api/bootstrap', { cookie: A.cookie });
  assert.equal(boot.data.user.app_lock, true);
  assert.equal(boot.data.user.safe_chat_lock, true);
  assert.ok(!JSON.stringify(boot.data).includes('pin_hash'));
  // Chat PIN app nahi kholta, app PIN chat nahi kholta.
  assert.equal((await call('/api/me/app-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '2468' } })).status, 401);
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } })).status, 401);
  assert.equal((await call('/api/me/app-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } })).status, 200);
});

test('wrong-attempt lockout separate per lock', async () => {
  for (let i = 0; i < 5; i++)
    await call('/api/me/app-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '9999' } });
  assert.equal((await call('/api/me/app-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } })).status, 429);
  // Safe Chat abhi bhi khulta hai — counter alag hai.
  assert.equal((await call('/api/me/safe-chat-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '2468' } })).status, 200);
  env.db.prepare("UPDATE rate_limits SET window_start = window_start - 16*60*1000 WHERE key LIKE 'app-pin:%'").run();
  assert.equal((await call('/api/me/app-pin/verify', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } })).status, 200);
});

test('change/remove/reset app PIN; chat PIN untouched', async () => {
  assert.equal((await call('/api/me/app-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1111' } })).status, 401);
  assert.equal((await call('/api/me/app-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1111', current_pin: '1357' } })).status, 200);
  assert.equal((await call('/api/me/app-pin', { method: 'DELETE', cookie: A.cookie, body: { password: 'password123' } })).status, 200);
  await call('/api/me/app-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } });
  const reset = await call('/api/me/app-pin/reset', { method: 'POST', cookie: A.cookie, body: { recovery_code: recoveryCode } });
  assert.equal(reset.data.app_lock, false);
  const boot = await call('/api/bootstrap', { cookie: A.cookie });
  assert.equal(boot.data.user.app_lock, false);
  assert.equal(boot.data.user.safe_chat_lock, true);
});

test('admin accounts: all safe info, never password/UPI/mobile/balance', async () => {
  await call('/api/me/app-pin', { method: 'POST', cookie: A.cookie, body: { pin: '1357' } });
  const r = await call('/api/admin/accounts', { cookie: admin.cookie });
  assert.equal(r.status, 200);
  const u = r.data.accounts.find((x) => x.email === 'lock@test.in');
  assert.ok(u);
  for (const k of ['name','username','email','google','pw_login','email_verified','app_lock','safe_chat_lock','created_at','last_active_at','lists_count','cashbooks_count','entries_count','cash_entries_count'])
    assert.ok(k in u, k);
  assert.equal(u.app_lock, true); assert.equal(u.safe_chat_lock, true);
  assert.equal(u.pw_login, true);
  const s = JSON.stringify(r.data);
  for (const bad of ['password_hash','pin_hash','upi_id','mobile','balance','recovery'])
    assert.ok(!s.includes(bad), bad);
  assert.equal((await call('/api/admin/accounts', { cookie: A.cookie })).status, 403);
});

test('client markers: separate settings rows, lock gate, push, background', () => {
  const app = readAppSource();
  assert.ok(app.includes("row('applock'") && app.includes('Full app lock'));
  assert.ok(app.includes("row('chatlock'") && app.includes('Safe Chat lock'));
  assert.ok(app.includes('app-pin-set-form') && app.includes('pin-set-form'));
  assert.ok(app.includes('if (appLocked())') && app.includes('viewAppLock()'));
  assert.ok(app.includes('state.appLockPending = urlText'));
  assert.ok(app.includes('relockApp()'));
  assert.ok(app.includes('phone notification previews can still show'));
  assert.ok(!app.includes("apple.setAttribute('content', cashbook"));
});

test('admin + status bar markers', () => {
  const app = readAppSource(); const css = readStyleSource();
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const manifest = readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');
  assert.ok(html.includes('apple-mobile-web-app-status-bar-style" content="black-translucent"'));
  assert.ok(html.includes('viewport-fit=cover'));
  assert.ok(manifest.includes('"theme_color": "#0B2F57"'));
  assert.ok(app.includes("stat('Total'") && app.includes("stat('New today'") && app.includes("stat('New 7d'") && app.includes("stat('Active 30d'"));
  assert.ok(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
  assert.ok(app.includes('admin-chips') && app.includes("chip('Cashbooks'"));
  assert.ok(!app.includes('Only you can see this. Passwords'));
  assert.ok(css.includes('body::before{z-index:45}'));
});
