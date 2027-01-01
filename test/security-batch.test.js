import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// Security batch: Turnstile captcha + settlement cap + invite 72h expiry.
// Entry edit permission jaan-boojh kar unchanged hai (dusra member edit
// kar sakta hai) — neeche confirm-cap test me wahi use hua hai.
const MIGRATIONS = ['0001_init', '0002_google_login', '0003_friends', '0004_list_icon_color',
  '0005_offline_client_uuid', '0006_password_reset_tokens', '0008_entry_photos',
  '0009_last_active', '0010_mobile_number', '0011_list_chat', '0012_friend_dm',
  '0013_safe_chat_phase1', '0014_safe_chat_phase2', '0015_web_push', '0016_safe_chat_pin',
  '0017_cashbook', '0018_invite_expiry', '0019_email_verification', '0020_csv_import', '0021_push_preferences', '0022_settlement_objections', '0025_import_complete', '0026_full_app_lock'];

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const m of MIGRATIONS) {
    db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    db,
    env: {
      DB: {
        prepare: (sql) => wrap(sql),
        batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
      },
    },
  };
}

let env, db;
const realFetch = globalThis.fetch;
before(() => {
  ({ env, db } = makeEnv());
  // Turnstile siteverify mock: token hi batata hai action/hostname kya milega.
  globalThis.fetch = async (url, opts = {}) => {
    assert.match(String(url), /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
    const params = new URLSearchParams(String(opts.body));
    assert.equal(params.get('secret'), 'test-secret');
    const token = params.get('response');
    const replies = {
      'good-signup': { success: true, action: 'signup', hostname: 'localhost' },
      'good-login': { success: true, action: 'login', hostname: 'localhost' },
      'wrong-action': { success: true, action: 'login', hostname: 'localhost' },
      'wrong-host': { success: true, action: 'signup', hostname: 'evil.example' },
    };
    return new Response(JSON.stringify(replies[token] || { success: false }),
      { headers: { 'content-type': 'application/json' } });
  };
});
after(() => { globalThis.fetch = realFetch; });

let ipCounter = 0;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.0.0.${++ipCounter}`, ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}

async function signup(email, name = 'Test User') {
  const r = await call('/api/signup', { method: 'POST', body: { name, email, password: 'password123' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r;
}

test('turnstile: dono key hon tabhi active, signup/login par token + action + hostname check', async () => {
  let cfg = await call('/api/config');
  assert.equal(cfg.data.turnstile, false);
  assert.equal(cfg.data.turnstile_site_key, '');

  // Sirf secret set ho to aadha-toota captcha nahi: inactive hi rahega.
  env.TURNSTILE_SECRET = 'test-secret';
  cfg = await call('/api/config');
  assert.equal(cfg.data.turnstile, false);

  env.TURNSTILE_SITE_KEY = 'test-site-key';
  cfg = await call('/api/config');
  assert.equal(cfg.data.turnstile, true);
  assert.equal(cfg.data.turnstile_site_key, 'test-site-key');
  assert.ok(!JSON.stringify(cfg.data).includes('test-secret'), 'secret kabhi frontend ko nahi');

  const base = { name: 'Captcha User', email: 'captcha@test.in', password: 'password123' };
  assert.equal((await call('/api/signup', { method: 'POST', body: base })).status, 403, 'bina token band');
  assert.equal((await call('/api/signup', { method: 'POST', body: { ...base, turnstile_token: 'wrong-action' } })).status, 403, 'dusri form ka token band');
  assert.equal((await call('/api/signup', { method: 'POST', body: { ...base, turnstile_token: 'wrong-host' } })).status, 403, 'dusri site ka token band');
  const ok = await call('/api/signup', { method: 'POST', body: { ...base, turnstile_token: 'good-signup' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));

  assert.equal((await call('/api/login', { method: 'POST', body: { email: base.email, password: base.password } })).status, 403, 'login bina token band');
  const login = await call('/api/login', { method: 'POST', body: { email: base.email, password: base.password, turnstile_token: 'good-login' } });
  assert.equal(login.status, 200, JSON.stringify(login.data));

  // Baaki tests ke liye captcha band (keys hatao).
  delete env.TURNSTILE_SITE_KEY;
  delete env.TURNSTILE_SECRET;
});

test('invite: 72 ghante expiry, expired join band, member idempotent, rotate se naya link', async () => {
  const a = await signup('inv-a@test.in', 'Invite A');
  const b = await signup('inv-b@test.in', 'Invite B');
  const c = await signup('inv-c@test.in', 'Invite C');
  const before = Date.now();
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Invite Trip' } });
  assert.equal(list.status, 201);
  const listId = list.data.list.id;
  const token = list.data.list.invite_token;
  const expires = list.data.list.invite_expires_at;
  assert.ok(expires >= before + 72 * 3600e3 - 5000 && expires <= Date.now() + 72 * 3600e3 + 5000,
    `expiry ~72h: ${expires - before}`);

  // Sab members link + expiry dekh sakte hain.
  assert.equal((await call(`/api/join/${token}`, { method: 'POST', cookie: b.cookie, body: {} })).status, 200);
  const detailB = await call(`/api/lists/${listId}`, { cookie: b.cookie });
  assert.equal(detailB.data.list.invite_token, token);
  assert.equal(detailB.data.list.invite_expires_at, expires);

  // Expire kar do: naya banda join nahi kar sakta, purana member phir bhi theek.
  db.prepare('UPDATE lists SET invite_expires_at = ? WHERE id = ?').run(Date.now() - 1000, listId);
  const expiredJoin = await call(`/api/join/${token}`, { method: 'POST', cookie: c.cookie, body: {} });
  assert.equal(expiredJoin.status, 410);
  assert.match(expiredJoin.data.error, /expired/);
  assert.equal((await call(`/api/join/${token}`, { method: 'POST', cookie: b.cookie, body: {} })).status, 200,
    'already member par expired link bhi idempotent');

  // Non-owner rotate nahi kar sakta; owner kare to naya token + nayi 72h expiry.
  assert.equal((await call(`/api/lists/${listId}/invite/rotate`, { method: 'POST', cookie: b.cookie, body: {} })).status, 403);
  const rotated = await call(`/api/lists/${listId}/invite/rotate`, { method: 'POST', cookie: a.cookie, body: {} });
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.data.invite_token, token);
  assert.ok(rotated.data.invite_expires_at > Date.now() + 71 * 3600e3);
  assert.equal((await call(`/api/join/${token}`, { method: 'POST', cookie: c.cookie, body: {} })).status, 404, 'purana link band');
  assert.equal((await call(`/api/join/${rotated.data.invite_token}`, { method: 'POST', cookie: c.cookie, body: {} })).status, 200);

  // Cash book invite par bhi wahi 72h expiry.
  const book = await call('/api/cashbooks', { method: 'POST', cookie: a.cookie, body: { name: 'Invite Book', opening_balance_paise: 0 } });
  assert.equal(book.status, 201, JSON.stringify(book.data));
  assert.ok(book.data.cashbook.invite_expires_at > Date.now() + 71 * 3600e3);
  db.prepare('UPDATE lists SET invite_expires_at = ? WHERE id = ?').run(Date.now() - 1000, book.data.cashbook.id);
  const d = await signup('inv-d@test.in', 'Invite D');
  assert.equal((await call(`/api/join/${book.data.cashbook.invite_token}`, { method: 'POST', cookie: d.cookie, body: {} })).status, 410);
});

test('settlement cap: balance se zyada mark band, settled part counts, part payment theek', async () => {
  const a = await signup('cap-a@test.in', 'Cap A');
  const b = await signup('cap-b@test.in', 'Cap B');
  const c = await signup('cap-c@test.in', 'Cap C');
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Cap Trip' } });
  const listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: b.cookie, body: {} });
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: c.cookie, body: {} });
  const detail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  const idOf = (email) => detail.data.members.find((m) => m.email === email).id;
  const [idA, idB, idC] = [idOf('cap-a@test.in'), idOf('cap-b@test.in'), idOf('cap-c@test.in')];
  // A ne ₹300 diye, teeno barabar: B aur C ko ₹100-100 dene, A ko ₹200 lene.
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Hotel', amount_paise: 30000, payer_id: idA,
    entry_date: '2026-12-30', split_type: 'equal',
    parts: [{ member_id: idA }, { member_id: idB }, { member_id: idC }],
  }});
  assert.equal(exp.status, 201, JSON.stringify(exp.data));

  const mark = (cookie, from, to, amt) => call(`/api/lists/${listId}/settlements`,
    { method: 'POST', cookie, body: { from_id: from, to_id: to, amount_paise: amt } });
  const over = await mark(b.cookie, idB, idA, 15000);
  assert.equal(over.status, 409, '₹100 dene par ₹150 mark band');
  assert.match(over.data.error, /at most ₹100\.00/);
  assert.equal((await mark(b.cookie, idB, idC, 5000)).status, 409, 'jisko lena hi nahi use bhi band');

  const part = await mark(b.cookie, idB, idA, 6000);
  assert.equal(part.status, 201, 'part payment ₹60 theek');
  assert.equal((await mark(b.cookie, idB, idA, 5000)).status, 409, 'settled ₹60 counts, aur ₹50 band');
  const rest = await mark(b.cookie, idB, idA, 4000);
  assert.equal(rest.status, 201, 'bache ₹40 theek');
  assert.equal((await mark(b.cookie, idB, idA, 100)).status, 409, 'poora settled, ₹1 bhi band');

  assert.equal((await call(`/api/lists/${listId}/settlements/${part.data.settlement_id}/confirm`,
    { method: 'POST', cookie: a.cookie, body: {} })).status, 200);
  assert.equal((await call(`/api/lists/${listId}/settlements/${rest.data.settlement_id}/confirm`,
    { method: 'POST', cookie: a.cookie, body: {} })).status, 200);
  const after = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.equal(after.data.balances.find((x) => x.member_id === idB).net_paise, 0, 'B barabar');
});

test('settlement cap after entry edit: immediate settle, objection reopens, accept then correct amount', async () => {
  const a = await signup('cfm-a@test.in', 'Confirm A');
  const b = await signup('cfm-b@test.in', 'Confirm B');
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Confirm Trip' } });
  const listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: b.cookie, body: {} });
  const detail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  const idA = detail.data.members.find((m) => m.email === 'cfm-a@test.in').id;
  const idB = detail.data.members.find((m) => m.email === 'cfm-b@test.in').id;
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Khana', amount_paise: 10000, payer_id: idA,
    entry_date: '2026-12-30', split_type: 'equal', parts: [{ member_id: idA }, { member_id: idB }],
  }});
  assert.equal(exp.status, 201);
  const entryId = exp.data.entry?.id || (await call(`/api/lists/${listId}`, { cookie: a.cookie })).data.entries[0].id;
  const paid = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: b.cookie,
    body: { from_id: idB, to_id: idA, amount_paise: 5000 } });
  assert.equal(paid.status, 201);
  assert.equal(paid.data.settlement.status, 'confirmed', 'immediate settle');
  // Entry permission unchanged: B (dusra member) entry ₹100 -> ₹40 kar sakta hai.
  const edit = await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'PATCH', cookie: b.cookie, body: {
    type: 'expense', description: 'Khana', amount_paise: 4000, payer_id: idA,
    entry_date: '2026-12-30', split_type: 'equal', parts: [{ member_id: idA }, { member_id: idB }],
  }});
  assert.equal(edit.status, 200, 'entry permission unchanged');
  // Settled ₹50 ab zyada hai; receiver objection kare to amount reopen,
  // marker accept kare to purana cancelled, phir sahi ₹20 mark hoga.
  const objection = await call(
    `/api/lists/${listId}/settlements/${paid.data.settlement_id}/objections`,
    { method: 'POST', cookie: a.cookie, body: { reason: 'wrong_amount' } });
  assert.equal(objection.status, 201, JSON.stringify(objection.data));
  const accepted = await call(
    `/api/lists/${listId}/settlements/${paid.data.settlement_id}/accept-objection`,
    { method: 'POST', cookie: b.cookie, body: {} });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  const paid2 = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: b.cookie,
    body: { from_id: idB, to_id: idA, amount_paise: 2000 } });
  assert.equal(paid2.status, 201);
  assert.equal(paid2.data.settlement.status, 'confirmed');
});

test('security batch UI markers: widget, CSP, invite expiry text, version', () => {
  const auth = readFileSync(new URL('../public/app-auth.js', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../public/app-detail.js', import.meta.url), 'utf8');
  const cashbook = readFileSync(new URL('../public/cashbook.js', import.meta.url), 'utf8')
    + readFileSync(new URL('../public/cashbook-2.js', import.meta.url), 'utf8');
  const workerSrc = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../public/app-core.js', import.meta.url), 'utf8');
  assert.ok(auth.includes("appearance: 'interaction-only'"));
  assert.ok(auth.includes('turnstile_token'));
  assert.ok(workerSrc.includes('frame-src https://challenges.cloudflare.com'));
  assert.ok(detail.includes('This link works for 72 hours'));
  assert.ok(cashbook.includes('cash-rotate-invite'));
  assert.ok(core.includes("VERSION = 'ss-v1.12.81'"));
});
