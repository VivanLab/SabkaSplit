import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// D1 mock backed by real SQLite (node:sqlite) running the actual migration.
function makeEnv() {
  const db = new DatabaseSync(':memory:');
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
    DB: {
      prepare: (sql) => wrap(sql),
      batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
    },
  };
}

let env;
before(() => { env = makeEnv(); });

async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}

test('full path: signup -> list -> invite join -> expense -> balance -> immediate settle', async () => {
  // Signup A (with UPI) + recovery code ek baar
  const a = await call('/api/signup', { method: 'POST', body: { name: 'Ashish Test', email: 'a@test.in', password: 'password123', upi_id: 'ashish@okaxis' } });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.match(a.data.recovery_code, /^TK-/);
  assert.ok(a.cookie.startsWith('tk_session='));

  // Duplicate signup + wrong password + login
  const dup = await call('/api/signup', { method: 'POST', body: { name: 'X Y', email: 'a@test.in', password: 'password123' } });
  assert.equal(dup.status, 409);
  const wrong = await call('/api/login', { method: 'POST', body: { email: 'a@test.in', password: 'galat-password' } });
  assert.equal(wrong.status, 401);
  const login = await call('/api/login', { method: 'POST', body: { email: 'a@test.in', password: 'password123' } });
  assert.equal(login.status, 200);
  const cookieA = login.cookie;

  // Bina login ke API band
  const anon = await call('/api/lists');
  assert.equal(anon.status, 401);

  // List banao, invite se B judo
  const list = await call('/api/lists', { method: 'POST', cookie: cookieA, body: { name: 'Manali Trip Test' } });
  assert.equal(list.status, 201);
  const listId = list.data.list.id;
  const b = await call('/api/signup', { method: 'POST', body: { name: 'Manoj Test', email: 'b@test.in', password: 'password456', upi_id: 'manoj@okhdfc' } });
  assert.equal(b.status, 201);
  const cookieB = b.cookie;
  const join = await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: cookieB, body: {} });
  assert.equal(join.status, 200);

  const detail0 = await call(`/api/lists/${listId}`, { cookie: cookieA });
  assert.equal(detail0.data.members.length, 2);
  const idA = detail0.data.members.find((m) => m.email === 'a@test.in').id;
  const idB = detail0.data.members.find((m) => m.email === 'b@test.in').id;

  // Expense: A ne hotel ₹8,000 diye, shares 1x/1x -> B ko ₹4,000 dene
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: cookieA, body: {
    type: 'expense', description: 'Hotel Manali', amount_paise: 800000, payer_id: idA,
    entry_date: '2026-12-24', split_type: 'shares',
    parts: [{ member_id: idA, shares: 1 }, { member_id: idB, shares: 1 }],
  }});
  assert.equal(exp.status, 201, JSON.stringify(exp.data));

  // Galat exact split reject
  const badExact = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: cookieA, body: {
    type: 'expense', description: 'Khana', amount_paise: 100000, payer_id: idA,
    entry_date: '2026-12-24', split_type: 'exact',
    parts: [{ member_id: idA, exact_paise: 10000 }, { member_id: idB, exact_paise: 10000 }],
  }});
  assert.equal(badExact.status, 400);

  const detail = await call(`/api/lists/${listId}`, { cookie: cookieB });
  assert.equal(detail.data.entries[0].category, 'stay', 'category auto-suggest');
  assert.equal(detail.data.balances.find((x) => x.member_id === idA).net_paise, 400000);
  assert.deepEqual(detail.data.payments, [{ from_id: idB, to_id: idA, amount_paise: 400000 }]);
  assert.equal(detail.data.insights.by_category.stay, 800000);

  // B marks settled; balances update immediately, no confirmation step.
  const settle = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: cookieB,
    body: { from_id: idB, to_id: idA, amount_paise: 400000, client_uuid: 'api-settle-0001' } });
  assert.equal(settle.status, 201);
  assert.equal(settle.data.settlement.status, 'confirmed');
  assert.equal(settle.data.settlement.marked_by_id, idB);
  const legacyConfirm = await call(`/api/lists/${listId}/settlements/${settle.data.settlement_id}/confirm`,
    { method: 'POST', cookie: cookieA, body: {} });
  assert.equal(legacyConfirm.status, 200);
  assert.equal(legacyConfirm.data.already_settled, true);
  const after = await call(`/api/lists/${listId}`, { cookie: cookieA });
  assert.ok(after.data.balances.every((x) => x.net_paise === 0));
  assert.equal(after.data.payments.length, 0);
  assert.ok(after.data.history.length >= 4, 'history: list, join, entry, settled');

  // Edit + delete history ke saath
  const entryId = after.data.entries[0].id;
  const edit = await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'PATCH', cookie: cookieB, body: {
    type: 'expense', description: 'Hotel Manali (2 raat)', amount_paise: 900000, payer_id: idA,
    entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: idA }, { member_id: idB }],
  }});
  assert.equal(edit.status, 200);
  const del = await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'DELETE', cookie: cookieA });
  assert.equal(del.status, 200);
  const final = await call(`/api/lists/${listId}`, { cookie: cookieA });
  assert.equal(final.data.entries.length, 0);
  assert.ok(final.data.history.some((h) => h.action === 'entry_update'));
  assert.ok(final.data.history.some((h) => h.action === 'entry_delete'));

  // CSV export
  const csvRes = await worker.fetch(new Request(`http://localhost/api/lists/${listId}/export.csv`,
    { headers: { cookie: cookieA } }), env);
  assert.equal(csvRes.status, 200);
  assert.match(await csvRes.text(), /Date,Type,Description/);

  // Recovery code se password badlo; purana code dobara kaam nahi karega
  const rec = await call('/api/recover', { method: 'POST', body: {
    email: 'a@test.in', recovery_code: a.data.recovery_code, new_password: 'naya-password-789' } });
  assert.equal(rec.status, 200, JSON.stringify(rec.data));
  assert.match(rec.data.recovery_code, /^TK-/);
  const recAgain = await call('/api/recover', { method: 'POST', body: {
    email: 'a@test.in', recovery_code: a.data.recovery_code, new_password: 'aur-naya-000' } });
  assert.equal(recAgain.status, 401);
  const relogin = await call('/api/login', { method: 'POST', body: { email: 'a@test.in', password: 'naya-password-789' } });
  assert.equal(relogin.status, 200);

  // Logout ke baad session band
  await call('/api/logout', { method: 'POST', cookie: relogin.cookie, body: {} });
  const afterLogout = await call('/api/me', { cookie: relogin.cookie });
  assert.equal(afterLogout.status, 401);
});

test('login throttling: 10 galat koshish ke baad 429', async () => {
  await call('/api/signup', { method: 'POST', body: { name: 'Throttle Test', email: 't@test.in', password: 'password123' } });
  let last;
  for (let i = 0; i < 11; i++) {
    last = await call('/api/login', { method: 'POST', body: { email: 't@test.in', password: 'galat' } });
  }
  assert.equal(last.status, 429);
});
