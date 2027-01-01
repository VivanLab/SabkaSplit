import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

// Delete list (owner, 2 warnings in UI + exact name on server) and
// leave list (non-owner, settled only). Local code only — not deployed.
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
  return { _db: db, DB: { prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } };
}
let env;
before(() => { env = makeEnv(); });
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.2.' + (call.n = (call.n || 0) + 1), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}
const signup = (name, email) =>
  call('/api/signup', { method: 'POST', body: { name, email, password: 'password123' } });
const count = (sql, ...p) => env._db.prepare(sql).get(...p).n;

test('delete list: owner only, exact name required, cascade, friends/other lists safe', async () => {
  const a = await signup('Owner A', 'del-owner@test.in');
  const b = await signup('Member B', 'del-member@test.in');
  const idA = a.data.user.id, idB = b.data.user.id;

  const created = await call('/api/lists', { method: 'POST', cookie: a.cookie,
    body: { name: 'Jibhi Trip', friend_ids: [idB] } });
  assert.equal(created.status, 201);
  const listId = created.data.list.id;
  const inviteToken = created.data.list.invite_token;
  const keep = await call('/api/lists', { method: 'POST', cookie: a.cookie,
    body: { name: 'Keep Me', friend_ids: [idB] } });
  assert.equal(keep.status, 201);

  // Unsettled entry + a pending settlement, so cascade has rows everywhere.
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Hotel', amount_paise: 100000, payer_id: idA,
    entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: idA }, { member_id: idB }],
  } });
  assert.equal(exp.status, 201);
  const paid = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: b.cookie,
    body: { from_id: idB, to_id: idA, amount_paise: 20000 } });
  assert.equal(paid.status, 201);

  // Non-owner cannot delete, even typing the exact name.
  const byMember = await call(`/api/lists/${listId}`, { method: 'DELETE', cookie: b.cookie,
    body: { confirm_name: 'Jibhi Trip' } });
  assert.equal(byMember.status, 403);
  // Owner with wrong / missing name cannot delete; list stays intact.
  for (const body of [{ confirm_name: 'jibhi trip' }, { confirm_name: 'Jibhi' }, {}]) {
    const wrong = await call(`/api/lists/${listId}`, { method: 'DELETE', cookie: a.cookie, body });
    assert.equal(wrong.status, 400, JSON.stringify(body));
  }
  assert.equal((await call(`/api/lists/${listId}`, { cookie: a.cookie })).status, 200);

  // Owner + exact name (unsettled balance does not block; warnings cover it).
  const del = await call(`/api/lists/${listId}`, { method: 'DELETE', cookie: a.cookie,
    body: { confirm_name: 'Jibhi Trip' } });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.deleted, true);

  // Gone for owner and member; invite link dead; rows cascaded.
  assert.equal((await call(`/api/lists/${listId}`, { cookie: a.cookie })).status, 404);
  assert.equal((await call(`/api/lists/${listId}`, { cookie: b.cookie })).status, 404);
  assert.equal((await call(`/api/join/${inviteToken}`, { method: 'POST', cookie: b.cookie, body: {} })).status, 404);
  for (const table of ['lists', 'list_members', 'entries', 'settlements', 'history']) {
    const col = table === 'lists' ? 'id' : 'list_id';
    assert.equal(count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`, listId), 0, table + ' cascaded');
  }
  assert.equal(count('SELECT COUNT(*) AS n FROM entry_splits WHERE entry_id = ?', exp.data.entry_id), 0);

  // Other list + friendship untouched.
  const keepDetail = await call(`/api/lists/${keep.data.list.id}`, { cookie: b.cookie });
  assert.equal(keepDetail.status, 200);
  const aLists = await call('/api/lists', { cookie: a.cookie });
  assert.deepEqual(aLists.data.lists.map((l) => l.name), ['Keep Me']);
  const friends = await call('/api/friends', { cookie: a.cookie });
  assert.equal(friends.data.friends.length, 1, 'friendship survives list deletion');
  assert.equal(friends.data.friends[0].id, idB);
});

test('leave list: non-owner only, settled balance required', async () => {
  const a = await signup('Leave Owner', 'leave-owner@test.in');
  const b = await signup('Leave Member', 'leave-member@test.in');
  const idA = a.data.user.id, idB = b.data.user.id;
  const created = await call('/api/lists', { method: 'POST', cookie: a.cookie,
    body: { name: 'Leave Trip', friend_ids: [idB] } });
  const listId = created.data.list.id;

  // Creator cannot leave.
  const ownerLeave = await call(`/api/lists/${listId}/leave`, { method: 'POST', cookie: a.cookie, body: {} });
  assert.equal(ownerLeave.status, 403);

  // Member with unsettled balance cannot leave.
  await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Petrol', amount_paise: 60000, payer_id: idA,
    entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: idA }, { member_id: idB }],
  } });
  const unsettled = await call(`/api/lists/${listId}/leave`, { method: 'POST', cookie: b.cookie, body: {} });
  assert.equal(unsettled.status, 409);
  assert.match(unsettled.data.error, /Settle up first/);

  // Immediate settle -> balance zero, but an active objection blocks leaving.
  const paid = await call(`/api/lists/${listId}/settlements`, { method: 'POST', cookie: b.cookie,
    body: { from_id: idB, to_id: idA, amount_paise: 30000 } });
  assert.equal(paid.status, 201);
  assert.equal(paid.data.settlement.status, 'confirmed');
  const objection = await call(
    `/api/lists/${listId}/settlements/${paid.data.settlement_id}/objections`,
    { method: 'POST', cookie: a.cookie, body: { reason: 'payment_not_received' } });
  assert.equal(objection.status, 201);
  const disputedLeave = await call(`/api/lists/${listId}/leave`, { method: 'POST', cookie: b.cookie, body: {} });
  assert.equal(disputedLeave.status, 409);
  assert.match(disputedLeave.data.error, /objection is active/);
  const withdraw = await call(
    `/api/lists/${listId}/settlements/${paid.data.settlement_id}/objections/${objection.data.objection.id}/withdraw`,
    { method: 'POST', cookie: a.cookie, body: {} });
  assert.equal(withdraw.status, 200);
  const left = await call(`/api/lists/${listId}/leave`, { method: 'POST', cookie: b.cookie, body: {} });
  assert.equal(left.status, 200, JSON.stringify(left.data));
  assert.equal((await call(`/api/lists/${listId}`, { cookie: b.cookie })).status, 403);
  const ownerView = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.equal(ownerView.status, 200);
  assert.equal(ownerView.data.members.length, 1);
  assert.equal(ownerView.data.balances[0].net_paise, 0, 'remaining balance stays settled');
});

test('delete list UI: two warnings, exact-name gate, owner/non-owner menu', () => {
  const app = readAppSource();
  // Menu: owner sees Delete at the bottom, non-owner sees Leave.
  assert.match(app, /d\.list\.owner_id === state\.me\.id/);
  assert.match(app, /data-menu="delete" class="danger-item">🗑️ Delete list/);
  assert.match(app, /data-menu="leave" class="danger-item">🚪 Leave list/);
  // Warning 1: name, entries, members, unsettled, consequences, Cancel/Continue.
  assert.match(app, /Delete this list\?/);
  assert.match(app, /Still unsettled/);
  assert.match(app, /is still unsettled in this list/);
  assert.match(app, /All entries, settlements and history will be deleted for everyone/);
  assert.match(app, /will lose access to this list/);
  assert.match(app, /This cannot be undone/);
  assert.match(app, /id="delete-continue">Continue/);
  // Warning 2: type exact list name; Delete forever disabled until match.
  assert.match(app, /Last warning/);
  assert.match(app, /Type the list name to confirm/);
  assert.match(app, /id="delete-forever" disabled>Delete forever/);
  assert.match(app, /btn\.disabled = input\.value\.trim\(\) !== d\.list\.name/);
  assert.match(app, /method: 'DELETE', body: \{ confirm_name: input\.value\.trim\(\) \}/);
  assert.match(app, /toast\('List deleted'\)/);
  // No browser popups anywhere in the flow.
  assert.doesNotMatch(app, /window\.confirm\(|[^a-zA-Z]confirm\(/);
});
