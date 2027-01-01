import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/balances.js');
const B = globalThis.TKBalances;

function makeEnv(vars = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_google_login.sql', '0003_friends.sql',
    '0004_list_icon_color.sql', '0005_offline_client_uuid.sql',
    '0006_password_reset_tokens.sql', '0008_entry_photos.sql',
    '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { ...vars, DB: { prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } };
}
async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined }), env);
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, text, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
const signup = (env, name, email, username) => call(env, '/api/signup', {
  method: 'POST', body: { name, email, password: 'password123', username } });

test('mobile normalize: India + international, invalid rejected, wa.me prefill', () => {
  assert.equal(B.normalizeMobileNumber('98765 43210'), '+919876543210');
  assert.equal(B.normalizeMobileNumber('098765-43210'), '+919876543210');
  assert.equal(B.normalizeMobileNumber('91 98765 43210'), '+919876543210');
  assert.equal(B.normalizeMobileNumber('+91 (98765) 43210'), '+919876543210');
  assert.equal(B.normalizeMobileNumber('0044 7700 900123'), '+447700900123');
  assert.equal(B.normalizeMobileNumber('+1 415 555 2671'), '+14155552671');
  assert.equal(B.normalizeMobileNumber('12345'), null);
  assert.equal(B.normalizeMobileNumber('5876543210'), null);
  assert.equal(B.normalizeMobileNumber('+012345678'), null);
  assert.equal(B.normalizeMobileNumber(''), null);
  const link = B.whatsappLink('98765 43210', 'Hi Rajat, ₹1,379 & UPI?');
  assert.ok(link.startsWith('https://wa.me/919876543210?text='));
  assert.ok(link.includes(encodeURIComponent('Hi Rajat, ₹1,379 & UPI?')));
  assert.equal(B.whatsappLink('bad', 'hi'), null);
});

test('mobile profile: save/clear/validation + shared-list-only privacy', async () => {
  const env = makeEnv({ ADMIN_EMAILS: 'owner@test.in' });
  const owner = await signup(env, 'Owner', 'owner@test.in', 'owner_m');
  const a = await signup(env, 'Ashish', 'a@test.in', 'ashish_m');
  const b = await signup(env, 'Rajat', 'b@test.in', 'rajat_m');
  const outsider = await signup(env, 'Outsider', 'o@test.in', 'outsider_m');
  assert.equal(a.data.user.mobile_number, null);

  const saved = await call(env, '/api/me', { method: 'PATCH', cookie: b.cookie,
    body: { name: 'Rajat', username: 'rajat_m', upi_id: '', mobile_number: '98765 43210' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.user.mobile_number, '+919876543210');
  assert.equal((await call(env, '/api/me', { cookie: b.cookie })).data.user.mobile_number, '+919876543210');
  assert.equal((await call(env, '/api/me', { method: 'PATCH', cookie: b.cookie,
    body: { name: 'Rajat', username: 'rajat_m', upi_id: '', mobile_number: '123' } })).status, 400);

  // Friend search + Admin never expose mobile.
  const search = await call(env, '/api/friends/search?username=rajat_m', { cookie: outsider.cookie });
  assert.equal(search.status, 200);
  assert.ok(!JSON.stringify(search.data).includes('mobile_number'));
  assert.ok(!JSON.stringify(search.data).includes('9876543210'));
  const admin = await call(env, '/api/admin/accounts', { cookie: owner.cookie });
  assert.ok(!JSON.stringify(admin.data).includes('mobile_number'));
  assert.ok(!JSON.stringify(admin.data).includes('9876543210'));

  // Shared list member sees it for Ask-on-WhatsApp; outsider cannot load list.
  const list = await call(env, '/api/lists', { method: 'POST', cookie: a.cookie,
    body: { name: 'Jibhi', friend_ids: [b.data.user.id] } });
  const detail = await call(env, `/api/lists/${list.data.list.id}`, { cookie: a.cookie });
  assert.equal(detail.data.members.find((m) => m.id === b.data.user.id).mobile_number, '+919876543210');
  assert.equal((await call(env, `/api/lists/${list.data.list.id}`, { cookie: outsider.cookie })).status, 403);

  // Export: own mobile present, other member mobile stripped.
  await call(env, '/api/me', { method: 'PATCH', cookie: a.cookie,
    body: { name: 'Ashish', username: 'ashish_m', upi_id: '', mobile_number: '+44 7700 900123' } });
  const exp = await call(env, '/api/me/export.json', { cookie: a.cookie });
  assert.equal(exp.data.user.mobile_number, '+447700900123');
  assert.ok(!exp.text.includes('9876543210'), 'other member mobile not exported');

  // Clear works.
  const cleared = await call(env, '/api/me', { method: 'PATCH', cookie: b.cookie,
    body: { name: 'Rajat', username: 'rajat_m', upi_id: '', mobile_number: '' } });
  assert.equal(cleared.data.user.mobile_number, null);
});

test('whatsapp UI: profile field + ask/remind buttons + copy fallback', () => {
  const app = readAppSource();
  const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
  for (const x of ['name="mobile_number"', 'Mobile number for WhatsApp reminders (optional)',
    'Ask on WhatsApp', 'data-whatsapp-remind=', 'WhatsApp reminder',
    'please add your UPI ID in SabkaSplit', 'gentle reminder:',
    'raise an objection there if it is wrong',
    "window.open(wa, '_blank', 'noopener')", 'Reminder copied']) {
    assert.ok(app.includes(x), x);
  }
  assert.ok(privacy.includes('not shown in friend search'));
});
