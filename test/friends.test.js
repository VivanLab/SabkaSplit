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
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } };
}

let env;
before(() => { env = makeEnv(); });

async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.' + (call.n = (call.n || 0) + 1), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}
const signup = (name, email, username) =>
  call('/api/signup', { method: 'POST', body: { name, email, password: 'password123', username } });

test('friends: username, search, request/accept, add to list, invite-link auto-friend', async () => {
  const a = await signup('Ashish F', 'fa@test.in', 'ashish_f');
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.equal(a.data.user.username, 'ashish_f');
  // username uniqueness + format
  const dupU = await signup('Copy Cat', 'copy@test.in', 'ashish_f');
  assert.equal(dupU.status, 409);
  const badU = await signup('Bad Name', 'bad@test.in', 'No Spaces!');
  assert.equal(badU.status, 400);
  // no username at signup -> auto-generated
  const auto = await signup('Auto User', 'auto.user@test.in');
  assert.equal(auto.status, 201);
  assert.match(auto.data.user.username, /^[a-z0-9_]{3,20}$/);

  const b = await signup('Manoj F', 'fb@test.in', 'manoj_f');
  assert.equal(b.status, 201);
  const c = await signup('Third F', 'fc@test.in', 'third_f');
  assert.equal(c.status, 201);

  // exact search only
  const found = await call('/api/friends/search?username=@manoj_f', { cookie: a.cookie });
  assert.equal(found.status, 200);
  assert.equal(found.data.user.name, 'Manoj F');
  assert.equal(found.data.relation, 'none');
  const partial = await call('/api/friends/search?username=manoj', { cookie: a.cookie });
  assert.equal(partial.status, 404, 'partial username must not find anyone');
  const selfSearch = await call('/api/friends/search?username=ashish_f', { cookie: a.cookie });
  assert.equal(selfSearch.data.relation, 'self');

  // self + duplicate guards
  const selfReq = await call('/api/friends/request', { method: 'POST', cookie: a.cookie, body: { username: 'ashish_f' } });
  assert.equal(selfReq.status, 400);
  const req = await call('/api/friends/request', { method: 'POST', cookie: a.cookie, body: { username: 'manoj_f' } });
  assert.equal(req.status, 201);
  const dupReq = await call('/api/friends/request', { method: 'POST', cookie: a.cookie, body: { username: 'manoj_f' } });
  assert.equal(dupReq.status, 409);

  // B sees incoming, accepts; both list each other
  const bFriends0 = await call('/api/friends', { cookie: b.cookie });
  assert.equal(bFriends0.data.incoming.length, 1);
  assert.equal(bFriends0.data.incoming[0].username, 'ashish_f');
  const accept = await call(`/api/friends/${a.data.user.id}/accept`, { method: 'POST', cookie: b.cookie, body: {} });
  assert.equal(accept.status, 200);
  const aFriends = await call('/api/friends', { cookie: a.cookie });
  assert.deepEqual(aFriends.data.friends.map((f) => f.username), ['manoj_f']);

  // A creates list, adds friend B directly -> B sees list, no link needed
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Friends Trip' } });
  const listId = list.data.list.id;
  const add = await call(`/api/lists/${listId}/members`, { method: 'POST', cookie: a.cookie, body: { username: 'manoj_f' } });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const addAgain = await call(`/api/lists/${listId}/members`, { method: 'POST', cookie: a.cookie, body: { username: 'manoj_f' } });
  assert.equal(addAgain.status, 409);
  const bLists = await call('/api/lists', { cookie: b.cookie });
  assert.ok(bLists.data.lists.some((l) => l.id === listId), 'friend sees the list in their Lists');

  // Expense -> per-friend balance (B owes A half of 1000)
  const detail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Hotel', amount_paise: 100000, payer_id: a.data.user.id,
    entry_date: '2026-12-24', split_type: 'equal',
    parts: [{ member_id: a.data.user.id }, { member_id: b.data.user.id }],
  }});
  assert.equal(exp.status, 201);
  const aFriends2 = await call('/api/friends', { cookie: a.cookie });
  assert.equal(aFriends2.data.friends[0].net_paise, 50000, 'friend owes me ₹500');
  const bFriends2 = await call('/api/friends', { cookie: b.cookie });
  assert.equal(bFriends2.data.friends[0].net_paise, -50000, 'I owe friend ₹500');

  // C joins via invite link -> list visible + auto-friends with A and B
  const join = await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: c.cookie, body: {} });
  assert.equal(join.status, 200);
  const cLists = await call('/api/lists', { cookie: c.cookie });
  assert.ok(cLists.data.lists.some((l) => l.id === listId), 'link joiner sees list');
  const cFriends = await call('/api/friends', { cookie: c.cookie });
  assert.deepEqual(cFriends.data.friends.map((f) => f.username).sort(), ['ashish_f', 'manoj_f']);
  const aFriends3 = await call('/api/friends', { cookie: a.cookie });
  assert.ok(aFriends3.data.friends.some((f) => f.username === 'third_f'), 'inviter sees joiner as friend');

  // Add by username directly to list also auto-friends (new user D)
  const d = await signup('Fourth F', 'fd@test.in', 'fourth_f');
  const addD = await call(`/api/lists/${listId}/members`, { method: 'POST', cookie: a.cookie, body: { username: 'fourth_f' } });
  assert.equal(addD.status, 201);
  const dFriends = await call('/api/friends', { cookie: d.cookie });
  assert.ok(dFriends.data.friends.some((f) => f.username === 'ashish_f'));

  // Remove friend: membership stays
  const rm = await call(`/api/friends/${b.data.user.id}`, { method: 'DELETE', cookie: a.cookie });
  assert.equal(rm.status, 200);
  const aFriends4 = await call('/api/friends', { cookie: a.cookie });
  assert.ok(!aFriends4.data.friends.some((f) => f.username === 'manoj_f'));
  const detail2 = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.ok(detail2.data.members.some((m) => m.username === 'manoj_f'), 'still a list member');

  // Username change in profile: free one ok, taken one 409
  const change = await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { username: 'ashish_new' } });
  assert.equal(change.status, 200);
  assert.equal(change.data.user.username, 'ashish_new');
  const taken = await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { username: 'manoj_f' } });
  assert.equal(taken.status, 409);
});
