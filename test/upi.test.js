import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { upiPayLink, validUpiId } from '../src/money.js';

test('UPI link carries exact remaining amount, 2 decimals', () => {
  const link = upiPayLink({ upiId: 'ashish@okaxis', name: 'Ashish C', amountPaise: 45000, note: 'SabkaSplit: Jibhi Trip settlement' });
  const u = new URL(link);
  assert.equal(u.protocol, 'upi:');
  assert.equal(u.searchParams.get('pa'), 'ashish@okaxis');
  assert.equal(u.searchParams.get('pn'), 'Ashish C');
  assert.equal(u.searchParams.get('am'), '450.00');
  assert.equal(u.searchParams.get('cu'), 'INR');
  assert.match(u.searchParams.get('tn'), /Jibhi Trip/);
  // odd paise stay exact
  assert.equal(new URL(upiPayLink({ upiId: 'ab@okhdfc', name: 'A', amountPaise: 25001 })).searchParams.get('am'), '250.01');
  // no/invalid UPI ID or amount -> no link (never a wrong-payee QR)
  assert.equal(upiPayLink({ upiId: '', name: 'A', amountPaise: 100 }), null);
  assert.equal(upiPayLink({ upiId: 'not-an-upi', name: 'A', amountPaise: 100 }), null);
  assert.equal(upiPayLink({ upiId: 'ab@okaxis', name: 'A', amountPaise: 0 }), null);
  assert.equal(validUpiId('name.surname-1@okicici'), true);
  assert.equal(validUpiId('name@'), false);
});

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
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } };
}
let env;
before(() => { env = makeEnv(); });
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json',
      'cf-connecting-ip': '10.1.0.' + (call.n = (call.n || 0) + 1),
      ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}

test('partial payment confirmed -> remaining regenerates (₹450 -> pay ₹200 -> ₹250 QR)', async () => {
  const a = await call('/api/signup', { method: 'POST', body: { name: 'Receiver', email: 'recv@test.in', password: 'password123', username: 'receiver_u', upi_id: 'receiver@okaxis' } });
  const b = await call('/api/signup', { method: 'POST', body: { name: 'Payer', email: 'payer@test.in', password: 'password123', username: 'payer_u' } });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'UPI Trip' } });
  const listId = list.data.list.id;
  await call(`/api/lists/${listId}/members`, { method: 'POST', cookie: a.cookie, body: { username: 'payer_u' } });
  // A pays ₹900, split equally -> B owes ₹450
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Hotel', amount_paise: 90000, payer_id: a.data.user.id,
    entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: a.data.user.id }, { member_id: b.data.user.id }] } });
  assert.equal(exp.status, 201);
  let detail = await call(`/api/lists/${listId}`, { cookie: b.cookie });
  assert.deepEqual(detail.data.payments, [{ from_id: b.data.user.id, to_id: a.data.user.id, amount_paise: 45000 }]);
  let link = upiPayLink({ upiId: 'receiver@okaxis', name: 'Receiver', amountPaise: detail.data.payments[0].amount_paise });
  assert.equal(new URL(link).searchParams.get('am'), '450.00');
  // B pays part ₹200, A confirms -> remaining ₹250
  const settle = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: b.cookie,
    body: { from_id: b.data.user.id, to_id: a.data.user.id, amount_paise: 20000 } });
  assert.equal(settle.status, 201);
  const confirm = await call(`/api/lists/${listId}/settlements/${settle.data.settlement_id}/confirm`,
    { method: 'POST', cookie: a.cookie, body: {} });
  assert.equal(confirm.status, 200);
  detail = await call(`/api/lists/${listId}`, { cookie: b.cookie });
  assert.deepEqual(detail.data.payments, [{ from_id: b.data.user.id, to_id: a.data.user.id, amount_paise: 25000 }]);
  link = upiPayLink({ upiId: 'receiver@okaxis', name: 'Receiver', amountPaise: detail.data.payments[0].amount_paise });
  assert.equal(new URL(link).searchParams.get('am'), '250.00', 'new QR carries remaining ₹250');
});
