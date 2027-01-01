import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_google_login.sql', '0003_friends.sql', '0004_list_icon_color.sql', '0005_offline_client_uuid.sql', '0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { DB: { prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } }, _db: db };
}

let env;
before(() => { env = makeEnv(); });

async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.1.0.' + (call.n = (call.n || 0) + 1), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch {}
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, text, cookie: setCookie.split(';')[0] || cookie };
}
const signup = (name, email, username) =>
  call('/api/signup', { method: 'POST', body: { name, email, password: 'password123', username } });

test('account: detailed list fields, password change, export, delete safety', async () => {
  const a = await signup('Detail A', 'da@test.in', 'detail_a');
  const b = await signup('Detail B', 'db@test.in', 'detail_b');
  assert.equal(a.status, 201); assert.equal(b.status, 201);

  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Detail Trip' } });
  const listId = list.data.list.id;
  await call(`/api/lists/${listId}/members`, { method: 'POST', cookie: a.cookie, body: { username: 'detail_b' } });
  const entry = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Hotel', amount_paise: 100000, category: 'stay',
    payer_id: a.data.user.id, entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: a.data.user.id }, { member_id: b.data.user.id }],
  } });
  assert.equal(entry.status, 201, JSON.stringify(entry.data));

  // Home card detail fields reconcile
  const lists = await call('/api/lists', { cookie: a.cookie });
  const card = lists.data.lists[0];
  assert.equal(card.total_spent_paise, 100000);
  assert.equal(card.spent_by_me_paise, 100000);
  assert.equal(card.my_net_paise, 50000);
  assert.deepEqual(card.member_names, ['Detail A', 'Detail B']);
  assert.equal(card.entry_count, 1);

  // Inside-list summary reconciles
  const detail = await call(`/api/lists/${listId}`, { cookie: b.cookie });
  assert.equal(detail.data.summary.total_spent_paise, 100000);
  assert.equal(detail.data.summary.spent_by_me_paise, 0);
  assert.equal(detail.data.summary.my_net_paise, -50000);

  // Password change: wrong current rejected, right one works, old dies
  const wrongPw = await call('/api/me/password', { method: 'POST', cookie: a.cookie,
    body: { current_password: 'nope-nope', new_password: 'newpassword9' } });
  assert.equal(wrongPw.status, 401);
  const changed = await call('/api/me/password', { method: 'POST', cookie: a.cookie,
    body: { current_password: 'password123', new_password: 'newpassword9' } });
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  const oldLogin = await call('/api/login', { method: 'POST', body: { email: 'da@test.in', password: 'password123' } });
  assert.equal(oldLogin.status, 401);
  const newLogin = await call('/api/login', { method: 'POST', body: { email: 'da@test.in', password: 'newpassword9' } });
  assert.equal(newLogin.status, 200);

  // Export contains user + list + entry
  const exp = await call('/api/me/export.json', { cookie: newLogin.cookie });
  assert.equal(exp.status, 200);
  assert.equal(exp.data.user.username, 'detail_a');
  assert.equal(exp.data.lists[0].entries[0].description, 'Hotel');

  // Delete guards: no confirm text, wrong password
  const noConfirm = await call('/api/me', { method: 'DELETE', cookie: newLogin.cookie,
    body: { password: 'newpassword9', confirm: 'yes' } });
  assert.equal(noConfirm.status, 400);
  const wrongDelete = await call('/api/me', { method: 'DELETE', cookie: newLogin.cookie,
    body: { password: 'wrong-password', confirm: 'DELETE' } });
  assert.equal(wrongDelete.status, 401);

  // Real delete: session dead, login dead, B keeps list + balance, owner passed
  const del = await call('/api/me', { method: 'DELETE', cookie: newLogin.cookie,
    body: { password: 'newpassword9', confirm: 'DELETE' } });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  const meAfter = await call('/api/me', { cookie: newLogin.cookie });
  assert.equal(meAfter.status, 401);
  const loginAfter = await call('/api/login', { method: 'POST', body: { email: 'da@test.in', password: 'newpassword9' } });
  assert.equal(loginAfter.status, 401);
  const bLists = await call('/api/lists', { cookie: b.cookie });
  assert.equal(bLists.data.lists.length, 1, 'shared list survives for B');
  assert.equal(bLists.data.lists[0].my_net_paise, -50000, 'B balance unchanged');
  assert.ok(bLists.data.lists[0].member_names.includes('Deleted user'));
  const bDetail = await call(`/api/lists/${listId}`, { cookie: b.cookie });
  assert.equal(bDetail.data.list.owner_id, b.data.user.id, 'ownership passed to B');
  const search = await call('/api/friends/search?username=detail_a', { cookie: b.cookie });
  assert.equal(search.status, 404, 'deleted username no longer findable');
});
