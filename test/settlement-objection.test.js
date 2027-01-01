import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { computeBalances } from '../src/money.js';
import { settlementPushRecipients } from '../src/settlements.js';
import { settlementPushRecipientIds } from '../src/push.js';
import { readAppSource, readStyleSource, readWorkerSource } from './source-bundle.js';

const MIGRATIONS = ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'];

function makeEnv({ through = MIGRATIONS.length } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS.slice(0, through)) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => {
      const r = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(r.changes) } };
    },
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    db,
    DB: {
      prepare: (sql) => wrap(sql),
      batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
    },
  };
}

async function setup() {
  const env = makeEnv();
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const res = await worker.fetch(new Request('http://localhost' + path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }), env, { waitUntil: (p) => Promise.resolve(p).catch(() => {}) });
    return {
      status: res.status,
      data: await res.json().catch(() => ({})),
      cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie,
    };
  };
  const signup = (name, email) => call('/api/signup', {
    method: 'POST', body: { name, email, password: 'password123' },
  });
  const A = await signup('Ashish', 'obj-a@test.in');
  const B = await signup('Rajat', 'obj-b@test.in');
  const C = await signup('Ashish Jaipur', 'obj-c@test.in');
  const D = await signup('Outsider', 'obj-d@test.in');
  const list = await call('/api/lists', {
    method: 'POST', cookie: A.cookie, body: { name: 'Jibhi' },
  });
  const listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: C.cookie, body: {} });
  const ids = { A: A.data.user.id, B: B.data.user.id, C: C.data.user.id, D: D.data.user.id };
  const expense = await call(`/api/lists/${listId}/entries`, {
    method: 'POST', cookie: A.cookie,
    body: {
      type: 'expense', description: 'Hotel', amount_paise: 30000, payer_id: ids.A,
      entry_date: '2026-12-31', split_type: 'equal',
      parts: [{ member_id: ids.A }, { member_id: ids.B }, { member_id: ids.C }],
    },
  });
  assert.equal(expense.status, 201, JSON.stringify(expense.data));
  const detail = async (cookie = A.cookie) => {
    const out = await call(`/api/lists/${listId}`, { cookie });
    assert.equal(out.status, 200, JSON.stringify(out.data));
    return out.data;
  };
  const nets = async (cookie = A.cookie) => Object.fromEntries(
    (await detail(cookie)).balances.map((b) => [b.member_id, b.net_paise]));
  const mark = (cookie, from, to, amount, extra = {}) => call(
    `/api/lists/${listId}/settlements`,
    { method: 'POST', cookie, body: { from_id: from, to_id: to, amount_paise: amount, ...extra } });
  return { env, call, A, B, C, D, ids, listId, detail, nets, mark };
}

test('immediate settle: third member, receiver and payer can mark; part, cap and duplicate guard', async () => {
  const { A, B, C, ids, nets, mark, detail } = await setup();
  assert.deepEqual(await nets(), { [ids.A]: 20000, [ids.B]: -10000, [ids.C]: -10000 });

  // Third member marks a part payment for B -> A.
  const part = await mark(C.cookie, ids.B, ids.A, 4000, { client_uuid: 'third-part-0001' });
  assert.equal(part.status, 201, JSON.stringify(part.data));
  assert.equal(part.data.settlement.status, 'confirmed');
  assert.equal(part.data.settlement.effective_status, 'settled');
  assert.equal(part.data.settlement.marked_by_id, ids.C);
  assert.deepEqual(await nets(), { [ids.A]: 16000, [ids.B]: -6000, [ids.C]: -10000 });

  // Double-tap/retry with same client_uuid does not double-count.
  const dup = await mark(C.cookie, ids.B, ids.A, 4000, { client_uuid: 'third-part-0001' });
  assert.equal(dup.status, 200);
  assert.equal(dup.data.deduped, true);
  assert.deepEqual(await nets(), { [ids.A]: 16000, [ids.B]: -6000, [ids.C]: -10000 });

  // Receiver marks the remaining B payment; payer marks own C payment.
  assert.equal((await mark(A.cookie, ids.B, ids.A, 6000)).status, 201);
  assert.equal((await mark(C.cookie, ids.C, ids.A, 10000)).status, 201);
  assert.deepEqual(await nets(), { [ids.A]: 0, [ids.B]: 0, [ids.C]: 0 });
  assert.equal((await detail()).payments.length, 0);

  const over = await mark(B.cookie, ids.B, ids.A, 100);
  assert.equal(over.status, 409);
  assert.match(over.data.error, /Nothing is left/);
});

test('objection: marker/non-member blocked, amount reopens, multiple objections, edit and withdraw re-settles', async () => {
  const { env, call, A, B, C, D, ids, listId, nets, mark, detail } = await setup();
  const settled = await mark(B.cookie, ids.B, ids.A, 10000);
  assert.equal(settled.status, 201);
  const sid = settled.data.settlement_id;
  assert.deepEqual(await nets(), { [ids.A]: 10000, [ids.B]: 0, [ids.C]: -10000 });

  const self = await call(`/api/lists/${listId}/settlements/${sid}/objections`, {
    method: 'POST', cookie: B.cookie, body: { reason: 'other' },
  });
  assert.equal(self.status, 403);
  const outsider = await call(`/api/lists/${listId}/settlements/${sid}/objections`, {
    method: 'POST', cookie: D.cookie, body: { reason: 'other' },
  });
  assert.equal(outsider.status, 403);

  const objection = await call(`/api/lists/${listId}/settlements/${sid}/objections`, {
    method: 'POST', cookie: A.cookie,
    body: { reason: 'payment_not_received', note: '<script>alert(1)</script>' },
  });
  assert.equal(objection.status, 201, JSON.stringify(objection.data));
  assert.equal(objection.data.settlement.status, 'disputed');
  assert.equal(objection.data.settlement.effective_status, 'objection_raised');
  assert.deepEqual(await nets(), { [ids.A]: 20000, [ids.B]: -10000, [ids.C]: -10000 },
    'disputed amount immediately reopens');

  const d = await detail(C.cookie);
  const row = d.settlements.find((s) => s.id === sid);
  assert.equal(row.active_objection_count, 1);
  assert.equal(row.active_objections[0].note, '<script>alert(1)</script>',
    'note stored as text; UI escapes it');
  assert.ok(d.history.some((h) => h.action === 'settlement_objection' && h.settlement_id === sid));
  const lists = await call('/api/lists', { cookie: A.cookie });
  assert.equal(lists.data.lists[0].objection_count, 1);
  assert.equal(lists.data.lists[0].objection_amount_paise, 10000);
  const activity = await call('/api/activity', { cookie: C.cookie });
  const act = activity.data.rows.find((h) => h.settlement_id === sid
    && h.action === 'settlement_objection');
  assert.ok(act);
  assert.equal(act.settlement_status, 'disputed');
  assert.equal(act.active_objection_count, 1);

  // Third member can also object; one active objection per member.
  const third = await call(`/api/lists/${listId}/settlements/${sid}/objections`, {
    method: 'POST', cookie: C.cookie, body: { reason: 'wrong_amount' },
  });
  assert.equal(third.status, 201);
  const duplicate = await call(`/api/lists/${listId}/settlements/${sid}/objections`, {
    method: 'POST', cookie: A.cookie, body: { reason: 'other' },
  });
  assert.equal(duplicate.status, 409);

  // Edit own objection, then withdraw one by one. Still disputed until last.
  const edited = await call(
    `/api/lists/${listId}/settlements/${sid}/objections/${objection.data.objection.id}`,
    { method: 'PATCH', cookie: A.cookie, body: { reason: 'other', note: 'Bank entry not seen' } });
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal(edited.data.objection.reason, 'other');

  const withdrawThird = await call(
    `/api/lists/${listId}/settlements/${sid}/objections/${third.data.objection.id}/withdraw`,
    { method: 'POST', cookie: C.cookie, body: {} });
  assert.equal(withdrawThird.status, 200);
  assert.equal(withdrawThird.data.settlement.status, 'disputed');
  assert.deepEqual(await nets(), { [ids.A]: 20000, [ids.B]: -10000, [ids.C]: -10000 });

  const withdrawLast = await call(
    `/api/lists/${listId}/settlements/${sid}/objections/${objection.data.objection.id}/withdraw`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(withdrawLast.status, 200);
  assert.equal(withdrawLast.data.settlement.status, 'confirmed');
  assert.deepEqual(await nets(), { [ids.A]: 10000, [ids.B]: 0, [ids.C]: -10000 },
    'withdraw re-settles');
  assert.equal(env.db.prepare(
    "SELECT COUNT(*) n FROM settlement_objections WHERE settlement_id = ? AND status = 'withdrawn'")
    .get(sid).n, 2, 'audit history retained');
});

test('accept objection cancels/reopens; corrected payment links and only corrected counts', async () => {
  const { call, A, B, C, ids, listId, nets, mark, detail } = await setup();

  // Accept path.
  const first = await mark(B.cookie, ids.B, ids.A, 10000);
  await call(`/api/lists/${listId}/settlements/${first.data.settlement_id}/objections`, {
    method: 'POST', cookie: A.cookie, body: { reason: 'payment_not_received' },
  });
  const thirdAccept = await call(
    `/api/lists/${listId}/settlements/${first.data.settlement_id}/accept-objection`,
    { method: 'POST', cookie: C.cookie, body: {} });
  assert.equal(thirdAccept.status, 403, 'third objector/marker-less member cannot accept for others');
  const accepted = await call(
    `/api/lists/${listId}/settlements/${first.data.settlement_id}/accept-objection`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  assert.equal(accepted.data.settlement.status, 'cancelled');
  assert.deepEqual(await nets(), { [ids.A]: 20000, [ids.B]: -10000, [ids.C]: -10000 });

  // Corrected wrong-person path: C marks B -> A, A objects, normal re-mark
  // for same pair is blocked, corrected C -> A cancels old and counts once.
  const wrong = await mark(C.cookie, ids.B, ids.A, 10000);
  assert.equal(wrong.status, 201);
  await call(`/api/lists/${listId}/settlements/${wrong.data.settlement_id}/objections`, {
    method: 'POST', cookie: A.cookie, body: { reason: 'wrong_person' },
  });
  const normalAgain = await mark(B.cookie, ids.B, ids.A, 10000);
  assert.equal(normalAgain.status, 409);
  assert.match(normalAgain.data.error, /not counted twice/);

  const corrected = await mark(C.cookie, ids.C, ids.A, 10000, {
    replaces_settlement_id: wrong.data.settlement_id,
    client_uuid: 'corrected-0001',
  });
  assert.equal(corrected.status, 201, JSON.stringify(corrected.data));
  assert.equal(corrected.data.settlement.replaces_settlement_id, wrong.data.settlement_id);
  assert.deepEqual(await nets(), { [ids.A]: 10000, [ids.B]: -10000, [ids.C]: 0 },
    'only corrected C payment counts; B still owes');
  const d = await detail();
  const old = d.settlements.find((s) => s.id === wrong.data.settlement_id);
  assert.equal(old.status, 'cancelled');
  assert.equal(old.cancellation_reason, 'corrected');
  assert.equal(old.objections[0].status, 'resolved_corrected');
  assert.ok(d.history.some((h) => h.action === 'settlement_corrected'
    && h.settlement_id === corrected.data.settlement_id));
});

test('migration 0022: legacy pending auto-settles with Activity row, imported marker preserved', () => {
  const env = makeEnv({ through: MIGRATIONS.indexOf('0022_settlement_objections.sql') });
  const t = 1767225600000;
  env.db.exec(`
    INSERT INTO users (id,name,email,password_hash,recovery_hash,created_at) VALUES
      ('a','Ashish','a@x.in','x','x',${t}),('b','Rajat','b@x.in','x','x',${t}),
      ('c','Importer','c@x.in','x','x',${t});
    INSERT INTO lists (id,name,owner_id,invite_token,created_at,kind)
      VALUES ('l1','Jibhi','a','tok',${t},'split');
    INSERT INTO list_members (list_id,user_id,role,joined_at) VALUES
      ('l1','a','owner',${t}),('l1','b','member',${t}),('l1','c','member',${t});
    INSERT INTO entries (id,list_id,type,description,amount_paise,category,payer_id,entry_date,split_type,created_by,created_at,updated_at)
      VALUES ('e1','l1','expense','Hotel',20000,'stay','a','2026-01-01','equal','a',${t},${t});
    INSERT INTO entry_splits (entry_id,member_id,amount_paise) VALUES
      ('e1','a',10000),('e1','b',10000);
    INSERT INTO settlements (id,list_id,from_id,to_id,amount_paise,status,created_at)
      VALUES ('s-pending','l1','b','a',10000,'paid',${t});
    INSERT INTO import_batches (id,list_id,user_id,file_name,file_hash,created_at)
      VALUES ('batch1','l1','c','old.csv','hash',${t});
    INSERT INTO settlements (id,list_id,from_id,to_id,amount_paise,status,created_at,confirmed_at,import_batch_id,import_row_hash)
      VALUES ('s-imported','l1','b','a',1000,'confirmed',${t},${t},'batch1','row1');
    INSERT INTO settlements (id,list_id,from_id,to_id,amount_paise,status,created_at,confirmed_at)
      VALUES ('s-rejected','l1','b','a',500,'rejected',${t},${t});
  `);
  env.db.exec(readFileSync(
    new URL('../migrations/0022_settlement_objections.sql', import.meta.url), 'utf8'));

  const pending = env.db.prepare("SELECT * FROM settlements WHERE id = 's-pending'").get();
  assert.equal(pending.status, 'confirmed');
  assert.equal(pending.marked_by_id, 'b');
  assert.ok(pending.settled_at > 0);
  const conversion = env.db.prepare(
    "SELECT * FROM history WHERE settlement_id = 's-pending'").get();
  assert.equal(conversion.action, 'settlement_auto_settled');
  assert.match(conversion.summary, /settled automatically/);
  const imported = env.db.prepare("SELECT * FROM settlements WHERE id = 's-imported'").get();
  assert.equal(imported.marked_by_id, 'c');
  assert.equal(imported.import_row_hash, 'row1');
  const rejected = env.db.prepare("SELECT * FROM settlements WHERE id = 's-rejected'").get();
  assert.equal(rejected.cancellation_reason, 'legacy_not_received');
  const balances = computeBalances(['a', 'b', 'c'],
    [{ type: 'expense', payer_id: 'a', amount_paise: 20000,
      splits: [{ member_id: 'a', amount_paise: 10000 }, { member_id: 'b', amount_paise: 10000 }] }],
    env.db.prepare('SELECT * FROM settlements').all());
  assert.deepEqual(Object.fromEntries(balances.map((b) => [b.member_id, b.net_paise])),
    { a: -1000, b: 1000, c: 0 });
});

test('push recipients: mark/objection/resolution selection + master/per-list preferences', async () => {
  const settlement = { from_id: 'b', to_id: 'a', marked_by_id: 'c' };
  assert.deepEqual(settlementPushRecipients('marked', settlement, 'c'), ['b', 'a']);
  assert.deepEqual(settlementPushRecipients('marked', settlement, 'b'), ['a']);
  assert.deepEqual(settlementPushRecipients('objection', settlement, 'a'), ['c', 'b']);
  assert.deepEqual(
    settlementPushRecipients('withdrawn', settlement, 'a',
      [{ objector_id: 'a' }, { objector_id: 'd' }]),
    ['c', 'b', 'd']);
  assert.deepEqual(
    settlementPushRecipients('corrected',
      { ...settlement, corrected_from_id: 'c', corrected_to_id: 'a' }, 'c',
      [{ objector_id: 'a' }]),
    ['b', 'a']);

  const { env, call, A, B, C, ids, listId } = await setup();
  let allowed = await settlementPushRecipientIds(env, listId, [ids.A, ids.B, ids.C]);
  assert.deepEqual(allowed.map((r) => r.user_id).sort(), [ids.A, ids.B, ids.C].sort());
  await call('/api/push/preferences', {
    method: 'PATCH', cookie: B.cookie, body: { list_id: listId, enabled: false },
  });
  allowed = await settlementPushRecipientIds(env, listId, [ids.A, ids.B, ids.C]);
  assert.ok(!allowed.some((r) => r.user_id === ids.B), 'per-list off blocks settlement push');
  await call('/api/push/preferences', {
    method: 'PATCH', cookie: A.cookie, body: { master_enabled: false },
  });
  allowed = await settlementPushRecipientIds(env, listId, [ids.A, ids.B, ids.C]);
  assert.deepEqual(allowed.map((r) => r.user_id), [ids.C], 'master off blocks settlement push');
});

test('CSV imported settlement: objection blocks undo and audit remains', async () => {
  const { call, A, B, ids, listId, detail } = await setup();
  const csv = [
    'Date,Type,Description,Category,Amount,Currency,Paid by,Participants,Split type,Split values,From,To',
    '2026-01-01,settlement,Settlement payment,Other,50,INR,,,,,Rajat,Ashish',
  ].join('\n');
  const payload = {
    file_name: 'settlement.csv', csv_text: csv,
    target: { mode: 'existing', list_id: listId },
  };
  const saved = await call('/api/import/csv', {
    method: 'POST', cookie: A.cookie, body: { ...payload, confirm: true },
  });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const imported = (await detail()).settlements.find((s) => s.import_batch_id === saved.data.batch_id);
  assert.ok(imported);
  assert.equal(imported.imported, true);
  assert.equal(imported.marked_by_id, ids.A);

  const objection = await call(
    `/api/lists/${listId}/settlements/${imported.id}/objections`,
    { method: 'POST', cookie: B.cookie, body: { reason: 'payment_not_received' } });
  assert.equal(objection.status, 201, JSON.stringify(objection.data));
  const undo = await call(`/api/import/csv/${saved.data.batch_id}/undo`, {
    method: 'POST', cookie: A.cookie, body: {},
  });
  assert.equal(undo.status, 409);
  assert.match(undo.data.error, /objected to/);
  assert.ok((await detail()).settlements.some((s) => s.id === imported.id));
});

test('settlement objection UI markers: banner, cards, Activity/Payments actions, escaped note, no pending UI', () => {
  const app = readAppSource();
  const css = readStyleSource();
  const workerSrc = readWorkerSource();
  for (const marker of [
    'objection-banner', 'Settled payments', 'Raise objection', 'View objection',
    'Payment not received', 'Wrong amount', 'Wrong person',
    'Accept objection & reopen', 'Mark corrected payment', 'Withdraw my objection',
    'data-activity-settlement', 'data-settlement-detail', 'data-mark-settled',
    'Marked by', 'amount reopened', 'esc(o.note)',
  ]) assert.ok(app.includes(marker), marker);
  assert.ok(!app.includes('Pending confirmation'));
  assert.ok(!app.includes('Waiting for confirmation'));
  assert.ok(!app.includes('data-confirm=') && !app.includes('data-reject='));
  assert.ok(css.includes('.objection-banner{'));
  assert.ok(css.includes('.settlement-pill.disputed{'));
  assert.ok(workerSrc.includes('settlement_objections'));
  assert.ok(workerSrc.includes('pushSettlementEvent'));
  const backup = readFileSync(new URL('../scripts/backup-d1.py', import.meta.url), 'utf8');
  assert.ok(backup.includes('"settlement_objections"'));
});
