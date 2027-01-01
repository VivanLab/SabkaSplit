import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { computeBalances } from '../src/money.js';
import { readAppSource } from './source-bundle.js';

// v1.11.3 bootstrap optimization safety: SQL aggregates in
// listsWithBalances must produce IDENTICAL paise to the old
// read-every-row + computeBalances path, on every entry type,
// settlement status, deleted entry/user, and empty list.

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const m of ['0001_init', '0002_google_login', '0003_friends', '0004_list_icon_color', '0005_offline_client_uuid', '0006_password_reset_tokens', '0008_entry_photos', '0009_last_active', '0010_mobile_number', '0011_list_chat', '0012_friend_dm', '0013_safe_chat_phase1', '0014_safe_chat_phase2', '0015_web_push','0016_safe_chat_pin','0017_cashbook','0018_invite_expiry', '0019_email_verification', '0020_csv_import', '0021_push_preferences', '0022_settlement_objections', '0025_import_complete', '0026_full_app_lock']) {
    db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'));
  }
  const counter = { rows: 0 };
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => { const r = db.prepare(sql).get(...params) ?? null; if (r) counter.rows += 1; return r; },
    all: async () => { const results = db.prepare(sql).all(...params); counter.rows += results.length; return { results }; },
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    db, counter,
    env: {
      DB: {
        prepare: (sql) => wrap(sql),
        batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
      },
    },
  };
}

async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const text = await res.text();
  const data = JSON.parse(text || '{}');
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, text, cookie: setCookie.split(';')[0] || cookie };
}

let seq = 0;
function addUser(db, id, name) {
  db.prepare('INSERT INTO users (id,name,email,password_hash,recovery_hash,username,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, name, `${id}@test.in`, 'x', 'x', id.replace(/[^a-z0-9_]/g, ''), 1);
}
function addList(db, id, name, memberIds, createdAt) {
  db.prepare('INSERT INTO lists (id,name,owner_id,invite_token,created_at,icon,color) VALUES (?,?,?,?,?,?,?)')
    .run(id, name, memberIds[0], `tok-${id}`, createdAt, '🧾', '#0f766e');
  memberIds.forEach((uid, i) => db.prepare(
    'INSERT INTO list_members (list_id,user_id,role,joined_at) VALUES (?,?,?,?)')
    .run(id, uid, i === 0 ? 'owner' : 'member', createdAt + i));
}
function addEntry(db, listId, e) {
  const id = `e${++seq}`;
  db.prepare(`INSERT INTO entries (id,list_id,type,description,amount_paise,currency,category,payer_id,entry_date,split_type,created_by,created_at,updated_at,deleted_at)
              VALUES (?,?,?,?,?,'INR','other',?,'2026-12-24','exact',?,?,?,?)`)
    .run(id, listId, e.type, e.description || 'x', e.amount_paise, e.payer_id, e.payer_id, seq, seq, e.deleted_at || null);
  for (const s of e.splits) {
    db.prepare('INSERT INTO entry_splits (entry_id,member_id,amount_paise,shares) VALUES (?,?,?,NULL)')
      .run(id, s.member_id, s.amount_paise);
  }
  return id;
}
function addSettlement(db, listId, s) {
  db.prepare('INSERT INTO settlements (id,list_id,from_id,to_id,amount_paise,status,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(`s${++seq}`, listId, s.from_id, s.to_id, s.amount_paise, s.status, seq);
}
// Old-path expected aggregates, exactly as pre-v1.11.3 JS computed them.
function oldExpected(memberIds, entries, settlements, meId) {
  const live = entries.filter((e) => !e.deleted_at);
  const balances = computeBalances(memberIds, live, settlements);
  return {
    my_net_paise: balances.find((b) => b.member_id === meId)?.net_paise || 0,
    total_spent_paise: live.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount_paise, 0),
    spent_by_me_paise: live.filter((e) => e.type === 'expense' && e.payer_id === meId).reduce((s, e) => s + e.amount_paise, 0),
    entry_count: live.length,
  };
}

test('SQL aggregates == old computeBalances path (MA -77880, income/transfer, settlements, deleted)', async () => {
  const { db, env } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST', body: { name: 'Ashish', email: 'me@test.in', password: 'password123' } });
  assert.equal(a.status, 201);
  const boot0 = await call(env, '/api/bootstrap', { cookie: a.cookie });
  const me = boot0.data.user.id;
  addUser(db, 'manoj', 'Manoj');
  addUser(db, 'deleted1', 'Deleted user');
  addUser(db, 'outsider', 'Outsider');

  // List 1: MA-List-like fixture -> Ashish exactly -₹77,880.
  addList(db, 'ma', 'MA List', [me, 'manoj'], 1000);
  const maEntries = [
    { type: 'expense', amount_paise: 50000, payer_id: me, splits: [{ member_id: me, amount_paise: 25000 }, { member_id: 'manoj', amount_paise: 25000 }] },
    { type: 'expense', amount_paise: 463000, payer_id: me, splits: [{ member_id: 'manoj', amount_paise: 463000 }] },
    { type: 'expense', amount_paise: 500000, payer_id: me, splits: [{ member_id: me, amount_paise: 250000 }, { member_id: 'manoj', amount_paise: 250000 }] },
    { type: 'expense', amount_paise: 260000, payer_id: me, splits: [{ member_id: 'manoj', amount_paise: 260000 }] },
    { type: 'expense', amount_paise: 1200000, payer_id: me, splits: [{ member_id: me, amount_paise: 600000 }, { member_id: 'manoj', amount_paise: 600000 }] },
    { type: 'expense', amount_paise: 2500000, payer_id: 'manoj', splits: [{ member_id: me, amount_paise: 2500000 }] },
    { type: 'expense', amount_paise: 6886000, payer_id: 'manoj', splits: [{ member_id: me, amount_paise: 6886000 }] },
  ];
  maEntries.forEach((e) => addEntry(db, 'ma', e));

  // List 2: every type + deleted entry + deleted-user member + all settlement statuses.
  addList(db, 'mixed', 'Mixed', [me, 'manoj', 'deleted1'], 2000);
  const mixedEntries = [
    { type: 'expense', amount_paise: 90000, payer_id: 'deleted1', splits: [{ member_id: me, amount_paise: 30000 }, { member_id: 'manoj', amount_paise: 30000 }, { member_id: 'deleted1', amount_paise: 30000 }] },
    { type: 'income', amount_paise: 40000, payer_id: me, splits: [{ member_id: me, amount_paise: 20000 }, { member_id: 'manoj', amount_paise: 20000 }] },
    { type: 'transfer', amount_paise: 50000, payer_id: 'manoj', splits: [{ member_id: me, amount_paise: 50000 }] },
    { type: 'expense', amount_paise: 12345, payer_id: me, splits: [{ member_id: me, amount_paise: 12345 }] },
    { type: 'expense', amount_paise: 999999, payer_id: 'manoj', deleted_at: 5, splits: [{ member_id: me, amount_paise: 999999 }] },
  ];
  mixedEntries.forEach((e) => addEntry(db, 'mixed', e));
  const mixedSettlements = [
    { from_id: 'manoj', to_id: me, amount_paise: 10000, status: 'confirmed' },
    { from_id: me, to_id: 'manoj', amount_paise: 777700, status: 'paid' },      // pending: must NOT count
    { from_id: me, to_id: 'deleted1', amount_paise: 55500, status: 'rejected' }, // must NOT count
    { from_id: me, to_id: 'deleted1', amount_paise: 3000, status: 'confirmed' },
  ];
  mixedSettlements.forEach((s) => addSettlement(db, 'mixed', s));

  // List 3: empty. List 4: viewer not a member (must be excluded).
  addList(db, 'empty', 'Empty', [me], 3000);
  addList(db, 'notmine', 'Not Mine', ['manoj', 'outsider'], 4000);
  addEntry(db, 'notmine', { type: 'expense', amount_paise: 500000, payer_id: 'manoj', splits: [{ member_id: 'outsider', amount_paise: 500000 }] });

  const boot = await call(env, '/api/bootstrap', { cookie: a.cookie });
  assert.equal(boot.status, 200);
  assert.equal(boot.data.lists.length, 3, 'only member lists');
  const byId = Object.fromEntries(boot.data.lists.map((l) => [l.id, l]));

  const maExp = oldExpected([me, 'manoj'], maEntries, [], me);
  assert.equal(maExp.my_net_paise, -7788000);
  for (const k of Object.keys(maExp)) assert.equal(byId.ma[k], maExp[k], `ma.${k}`);
  assert.equal(byId.ma.member_count, 2);
  assert.deepEqual(byId.ma.member_names, ['Ashish', 'Manoj']);

  const mixedExp = oldExpected([me, 'manoj', 'deleted1'], mixedEntries, mixedSettlements, me);
  for (const k of Object.keys(mixedExp)) assert.equal(byId.mixed[k], mixedExp[k], `mixed.${k}`);
  assert.deepEqual(byId.mixed.member_names, ['Ashish', 'Manoj', 'Deleted user']);

  assert.deepEqual(
    { n: byId.empty.my_net_paise, t: byId.empty.total_spent_paise, s: byId.empty.spent_by_me_paise, c: byId.empty.entry_count },
    { n: 0, t: 0, s: 0, c: 0 });

  // Overall = sum of per-list nets (additive field; old clients ignore it).
  assert.equal(boot.data.overall_net_paise, maExp.my_net_paise + mixedExp.my_net_paise);

  // Backward compat: old fields + additive chat summary, no entries shipped.
  assert.deepEqual(Object.keys(byId.ma).sort(),
    ['chat_hidden', 'chat_last_message', 'chat_last_read_created_at', 'chat_muted', 'chat_unread_count', 'color', 'created_at', 'entry_count', 'icon', 'id', 'member_count', 'member_names',
     'my_net_paise', 'name', 'objection_amount_paise', 'objection_count', 'owner_id', 'spent_by_me_paise', 'total_spent_paise'].sort());
  assert.ok(!('entries' in byId.ma));

  // /api/lists agrees with bootstrap.
  const listsRes = await call(env, '/api/lists', { cookie: a.cookie });
  assert.deepEqual(listsRes.data.lists, boot.data.lists);

  // List detail (lazy entries) still reconciles with the aggregate.
  const detail = await call(env, '/api/lists/mixed', { cookie: a.cookie });
  assert.equal(detail.data.summary.my_net_paise, byId.mixed.my_net_paise);
  assert.equal(detail.data.summary.total_spent_paise, byId.mixed.total_spent_paise);
  assert.equal(detail.data.entries.length, 4, 'deleted entry hidden');

  // Offline pending merge: server net + pending entry effect == balance
  // computed with the pending entry included (client mergedLists maths).
  const pending = { type: 'expense', amount_paise: 30000, payer_id: me,
    splits: [{ member_id: me, amount_paise: 10000 }, { member_id: 'manoj', amount_paise: 10000 }, { member_id: 'deleted1', amount_paise: 10000 }] };
  const withPending = oldExpected([me, 'manoj', 'deleted1'], [...mixedEntries, pending], mixedSettlements, me);
  const pendingEffect = pending.amount_paise - 10000; // payer +amount, own share -10000
  assert.equal(byId.mixed.my_net_paise + pendingEffect, withPending.my_net_paise);
  const app = readAppSource();
  assert.ok(app.includes('function mergedLists()'), 'client pending merge intact');
  assert.ok(app.includes('out.my_net_paise += entryEffectFor(x.entry, state.me.id)'));
});

test('rows returned to Worker: 5 lists x 20 entries fixture', async () => {
  const { db, env, counter } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST', body: { name: 'Ashish', email: 'me2@test.in', password: 'password123' } });
  const boot0 = await call(env, '/api/bootstrap', { cookie: a.cookie });
  const me = boot0.data.user.id;
  addUser(db, 'friend1', 'Friend');
  for (let l = 0; l < 5; l++) {
    addList(db, `list${l}`, `List ${l}`, [me, 'friend1'], 1000 + l);
    for (let i = 0; i < 20; i++) {
      addEntry(db, `list${l}`, { type: 'expense', amount_paise: 10000 + i, payer_id: i % 2 ? me : 'friend1',
        splits: [{ member_id: me, amount_paise: Math.floor((10000 + i) / 2) }, { member_id: 'friend1', amount_paise: (10000 + i) - Math.floor((10000 + i) / 2) }] });
    }
  }
  counter.rows = 0;
  const boot = await call(env, '/api/bootstrap', { cookie: a.cookie });
  assert.equal(boot.data.lists.length, 5);
  assert.ok(boot.data.lists.every((l) => l.entry_count === 20));
  // New path rows: session(1) + lists+member names ek query(5) = 6.
  // Old path rows: session(1) + lists(5) + members(10) + entries(100)
  //                + splits(200) + settlements(0) = 316.
  console.log(`bootstrap rows returned: new=${counter.rows} old=316 payload=${boot.text.length}B`);
  assert.equal(counter.rows, 6);
  assert.ok(boot.text.length < 4000, `payload ${boot.text.length}B`);
});
