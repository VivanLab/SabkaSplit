import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

function makeEnv(vars = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_google_login.sql', '0003_friends.sql',
    '0004_list_icon_color.sql', '0005_offline_client_uuid.sql',
    '0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, env: { ...vars, DB: { prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } } };
}
async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
const signup = (env, name, email, extra = {}) => call(env, '/api/signup', {
  method: 'POST', body: { name, email, password: 'password123', ...extra } });

test('entries: newest first within a day, day order preserved', async () => {
  const { db, env } = makeEnv();
  const a = await signup(env, 'Order User', 'order@test.in');
  const list = await call(env, '/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Order' } });
  const id = list.data.list.id;
  const add = (description, entry_date) => call(env, `/api/lists/${id}/entries`, {
    method: 'POST', cookie: a.cookie,
    body: { type: 'expense', description, amount_paise: 10000, category: 'food', payer_id: a.data.user.id, entry_date, split_type: 'equal', parts: [{ member_id: a.data.user.id }] } });
  await add('Old same day', '2026-12-28');
  await add('New same day', '2026-12-28');
  await add('Yesterday newest', '2026-12-27');
  // Deterministic created_at (same-ms inserts would tie): old < new.
  const base = Date.now();
  db.prepare("UPDATE entries SET created_at=? WHERE description='Old same day'").run(base - 2000);
  db.prepare("UPDATE entries SET created_at=? WHERE description='New same day'").run(base - 1000);
  db.prepare("UPDATE entries SET created_at=? WHERE description='Yesterday newest'").run(base);
  const detail = await call(env, `/api/lists/${id}`, { cookie: a.cookie });
  assert.deepEqual(detail.data.entries.map((e) => e.description),
    ['New same day', 'Old same day', 'Yesterday newest']);
  const app = readAppSource();
  assert.ok(app.includes('(b.created_at || 0) - (a.created_at || 0)'),
    'client sorts within day by created_at, not random id');
});

test('admin: only ADMIN_EMAILS owner sees stats + accounts, no secrets/UPI/hisaab', async () => {
  const { env } = makeEnv({ ADMIN_EMAILS: ' Owner@Test.in , other@test.in' });
  const owner = await signup(env, 'Owner User', 'owner@test.in', { upi_id: 'owner@okaxis' });
  const member = await signup(env, 'Member User', 'member@test.in', { upi_id: 'member@okaxis' });
  assert.equal(owner.data.user.is_admin, true);
  assert.equal(member.data.user.is_admin, false);

  const list = await call(env, '/api/lists', { method: 'POST', cookie: member.cookie, body: { name: 'Member list' } });
  await call(env, `/api/lists/${list.data.list.id}/entries`, { method: 'POST', cookie: member.cookie,
    body: { type: 'expense', description: 'Tea', amount_paise: 5000, category: 'food', payer_id: member.data.user.id, entry_date: '2026-12-28', split_type: 'equal', parts: [{ member_id: member.data.user.id }] } });

  const denied = await call(env, '/api/admin/accounts', { cookie: member.cookie });
  assert.equal(denied.status, 403);
  const anon = await call(env, '/api/admin/accounts');
  assert.equal(anon.status, 401);

  const ok = await call(env, '/api/admin/accounts', { cookie: owner.cookie });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.stats.total_accounts, 2);
  assert.equal(ok.data.stats.new_today, 2);
  assert.equal(ok.data.stats.active_30_days, 2);
  const m = ok.data.accounts.find((u) => u.email === 'member@test.in');
  assert.ok(m); assert.equal(m.name, 'Member User');
  assert.equal(m.lists_count, 1); assert.equal(m.entries_count, 1);
  assert.ok(m.created_at && m.last_active_at);
  const raw = JSON.stringify(ok.data);
  for (const forbidden of ['password', 'recovery', 'upi_id', 'member@okaxis', 'owner@okaxis', 'amount_paise']) {
    assert.ok(!raw.includes(forbidden), `admin payload must not contain ${forbidden}`);
  }
  const boot = await call(env, '/api/bootstrap', { cookie: owner.cookie });
  assert.equal(boot.data.user.is_admin, true);
  assert.equal(boot.data.version, 'ss-v1.12.81');
});

test('admin: unset ADMIN_EMAILS means nobody is admin', async () => {
  const { env } = makeEnv();
  const a = await signup(env, 'Plain User', 'plain@test.in');
  assert.equal(a.data.user.is_admin, false);
  const denied = await call(env, '/api/admin/accounts', { cookie: a.cookie });
  assert.equal(denied.status, 403);
  const app = readAppSource();
  assert.ok(app.includes("if (!state.me?.is_admin) return '';"), 'Admin UI hidden for non-admin');
  assert.ok(!app.includes("navItem('admin'"), 'Admin footer tab removed for everyone');
  assert.ok(!app.includes('has-admin'), 'footer back to 5 tabs');
  assert.ok(app.includes("state.me.is_admin ? '<button type=\"button\" class=\"admin-link\" id=\"admin-link\">Admin</button>' : ''"), 'Admin pill in Account header only for admin');
  assert.ok(app.includes("on('admin-link'"), 'Admin pill opens Admin screen');
  assert.ok(app.includes('function viewAdmin()'), 'existing Admin screen kept');
  assert.ok(app.includes('View accounts'));
});

test('admin delete: 2-step confirm, no self/admin, non-admin blocked', async () => {
  const { env } = makeEnv({ ADMIN_EMAILS: 'owner@test.in,second@test.in' });
  const owner = await signup(env, 'Owner', 'owner@test.in');
  const second = await signup(env, 'Second', 'second@test.in');
  const victim = await signup(env, 'Victim', 'victim@test.in');
  const member = await signup(env, 'Member', 'member@test.in');
  const del = (who, id, email) => call(env, `/api/admin/accounts/${id}`, { method: 'DELETE', cookie: who.cookie, body: { confirm_email: email } });
  assert.equal((await del(member, victim.data.user.id, 'victim@test.in')).status, 403);
  assert.equal((await del(owner, owner.data.user.id, 'owner@test.in')).status, 400);
  assert.equal((await del(owner, second.data.user.id, 'second@test.in')).status, 400);
  assert.equal((await del(owner, victim.data.user.id, 'wrong@test.in')).status, 400);
  assert.equal((await del(owner, victim.data.user.id, 'Victim@Test.in')).status, 200);
  const list = await call(env, '/api/admin/accounts', { cookie: owner.cookie });
  assert.ok(!list.data.accounts.some((u) => u.email === 'victim@test.in'));
});
