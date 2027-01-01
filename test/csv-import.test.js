import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { normalizeCsvImport, parseCsvAmount, parseCsvDate } from '../src/csv-import.js';
import { readAppSource } from './source-bundle.js';

const MIGRATIONS = ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'];
function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, B, C, listId, idA, idB, idC;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  return { status: res.status, data: await res.json().catch(() => ({})),
    cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'Ashish', email: 'csv-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'Manoj', email: 'csv-b@test.in', password: 'password123' } });
  C = await call('/api/signup', { method: 'POST', body: { name: 'Rajat', email: 'csv-c@test.in', password: 'password123' } });
  idA = A.data.user.id; idB = B.data.user.id; idC = C.data.user.id;
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'CSV Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: C.cookie, body: {} });
});

test('csv parser: semicolon, quoted commas/newlines, amount and date correction', () => {
  assert.equal(parseCsvAmount('₹1,20,000.50').paise, 12000050);
  assert.equal(parseCsvAmount('(Rs 250)').paise, -25000);
  assert.equal(parseCsvDate('05/01/2026').date, '2026-01-05');
  assert.equal(parseCsvDate('5 Jan 2026').date, '2026-01-05');
  const csv = 'Title row\nDate;Description;Category;Amount;Paid by;Participants\n05/01/2026;"Dinner, hotel\nsecond line";Dining;"₹1,200";Ashish;"Ashish; Manoj"';
  const out = normalizeCsvImport({ csvText: csv, members: [
    { id: idA, name: 'Ashish' }, { id: idB, name: 'Manoj' },
  ] });
  assert.equal(out.delimiter, 'semicolon');
  assert.equal(out.ready_count, 1);
  assert.equal(out.rows[0].category, 'khana');
  assert.match(out.rows[0].description, /Dinner, hotel second line/);
  assert.equal(out.issues[0].reason.includes('Title row'), true);
});

test('csv sample: downloads format imports cleanly, balances, re-import dedupe and undo', async () => {
  const sample = readFileSync(new URL('../public/SabkaSplit-CSV-Import-Sample.csv', import.meta.url), 'utf8');
  const payload = { file_name: 'SabkaSplit-CSV-Import-Sample.csv', csv_text: sample,
    target: { mode: 'existing', list_id: listId } };
  const preview = await call('/api/import/csv/preview', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.preview.ready_count, 5);
  assert.equal(preview.data.preview.skipped_count, 0);
  assert.equal(preview.data.preview.duplicate_count, 0);
  assert.equal(preview.data.preview.can_save, true);
  const balances = Object.fromEntries(preview.data.preview.balances_after.map((b) => [b.member_id, b.net_paise]));
  assert.equal(balances[idA], 65000);
  assert.equal(balances[idB], -65000);

  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { ...payload, confirm: true, column_mapping: preview.data.preview.mapping,
      member_mapping: preview.data.preview.member_mapping } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.imported_count, 5);
  let detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.entries.length, 4);
  assert.equal(detail.data.settlements.length, 1);
  assert.equal(detail.data.balances.find((b) => b.member_id === idA).net_paise, 65000);

  const again = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { ...payload, confirm: true } });
  assert.equal(again.data.deduped, true);
  assert.equal(again.data.imported_count, 0);
  detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.entries.length, 4, 'same file does not double-save');

  const undo = await call(`/api/import/csv/${saved.data.batch_id}/undo`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(undo.status, 200, JSON.stringify(undo.data));
  detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.entries.length, 0);
  assert.equal(detail.data.settlements.length, 0);
  assert.equal(detail.data.balances.find((b) => b.member_id === idA).net_paise, 0);
});

test('csv splitwise net columns: expense, payment and multi-payer balances reconcile exactly', async () => {
  const csv = [
    'Date,Description,Category,Cost,Currency,Ashish,Manoj,Rajat',
    '2026-01-05,Hotel,Travel,1000.00,INR,300.00,-300.00,0',
    '2026-01-06,Payment,Payment,300.00,INR,-300.00,300.00,0',
    '2026-01-07,Group dinner,Food,1000.00,INR,200.00,100.00,-300.00',
  ].join('\n');
  const payload = { file_name: 'splitwise.csv', csv_text: csv,
    target: { mode: 'existing', list_id: listId } };
  const preview = await call('/api/import/csv/preview', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.preview.format, 'Splitwise-style member balances');
  assert.equal(preview.data.preview.total_expense_paise, 200000);
  const balances = Object.fromEntries(preview.data.preview.balances_after.map((b) => [b.member_id, b.net_paise]));
  assert.deepEqual([balances[idA], balances[idB], balances[idC]], [20000, 10000, -30000]);
  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { ...payload, confirm: true } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.summary.total_spent_paise, 200000);
  assert.deepEqual(detail.data.balances.map((b) => b.net_paise).sort((x, y) => x - y),
    [-30000, 10000, 20000]);
  await call(`/api/import/csv/${saved.data.batch_id}/undo`, { method: 'POST', cookie: A.cookie, body: {} });
});

test('csv safety: duplicates, invalid, non-INR, formula text and unmatched member handling', async () => {
  const csv = [
    'Date,Description,Category,Amount,Currency,Paid by,Participants',
    '2026-02-01,=SUM(A1:A2),Other,100,INR,Ashish,Ashish; Manoj',
    '2026-02-01,=SUM(A1:A2),Other,100,INR,Ashish,Ashish; Manoj',
    'bad-date,Broken,Other,100,INR,Ashish,Ashish; Manoj',
    '2026-02-02,Dollar row,Other,100,USD,Ashish,Ashish; Manoj',
    '2026-02-03,Unknown person,Other,100,INR,Stranger,Ashish; Manoj',
  ].join('\n');
  const payload = { file_name: 'mixed.csv', csv_text: csv,
    target: { mode: 'existing', list_id: listId } };
  let preview = await call('/api/import/csv/preview', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.data.preview.ready_count, 1);
  assert.equal(preview.data.preview.duplicate_count, 1);
  assert.equal(preview.data.preview.can_save, false);
  assert.deepEqual(preview.data.preview.unresolved_used_names, ['Stranger']);
  assert.match(preview.data.preview.sample[0].description, /^'=SUM/);
  assert.ok(preview.data.preview.issues.some((i) => /INR only/.test(i.reason)));

  preview = await call('/api/import/csv/preview', { method: 'POST', cookie: A.cookie,
    body: { ...payload, member_mapping: { Stranger: '__skip__' } } });
  assert.equal(preview.data.preview.can_save, true);
  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { ...payload, confirm: true, member_mapping: { Stranger: '__skip__' } } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.entries[0].description, "'=SUM(A1:A2)");
  await call(`/api/import/csv/${saved.data.batch_id}/undo`, { method: 'POST', cookie: A.cookie, body: {} });
});

test('csv access and new list: member-only, accepted friends only, no fake users', async () => {
  const outsider = await call('/api/signup', { method: 'POST',
    body: { name: 'Outsider', email: 'csv-out@test.in', password: 'password123' } });
  const csv = 'Date,Description,Amount,Paid by,Participants\n2026-03-01,Tea,100,Ashish,Ashish; Manoj';
  const denied = await call('/api/import/csv/preview', { method: 'POST', cookie: outsider.cookie,
    body: { file_name: 'tea.csv', csv_text: csv, target: { mode: 'existing', list_id: listId } } });
  assert.equal(denied.status, 403);

  const badFriend = await call('/api/import/csv/preview', { method: 'POST', cookie: A.cookie,
    body: { file_name: 'tea.csv', csv_text: csv,
      target: { mode: 'new', name: 'Imported Tea', friend_ids: [outsider.data.user.id] } } });
  assert.equal(badFriend.status, 403);

  const usersBefore = env.db.prepare('SELECT COUNT(*) n FROM users').get().n;
  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { confirm: true, file_name: 'tea.csv', csv_text: csv,
      target: { mode: 'new', name: 'Imported Tea', friend_ids: [idB] } } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM users').get().n, usersBefore);
  const detail = await call(`/api/lists/${saved.data.list_id}`, { cookie: B.cookie });
  assert.equal(detail.data.entries.length, 1);
  assert.equal(detail.data.members.length, 2);
});

test('csv UI markers: Settings row, sample download, mapping, preview and undo', () => {
  const app = readAppSource();
  for (const marker of ['Import Split Data', 'Download sample Split CSV',
    '/SabkaSplit-CSV-Import-Sample.csv', 'SabkaSplit-CSV-Import-Sample.csv',
    'Column mapping', 'Member mapping', 'Preview before saving',
    'Confirm import', 'Undo import', 'Open list', 'max 1 MB / 500 rows', 'INR only']) {
    assert.ok(app.includes(marker), marker);
  }
  const sample = readFileSync(new URL('../public/SabkaSplit-CSV-Import-Sample.csv', import.meta.url), 'utf8');
  assert.match(sample, /^Date,Type,Description,Category,Amount,Currency,Paid by,Participants,Split type,Split values,From,To/m);
  assert.match(sample, /Settlement,Settlement payment/);
});

test('ss-v1.12.75 split auto columns: fuzzy, money-out, headerless, ambiguous', () => {
  const members = [{ id: 'a', name: 'Ashish' }, { id: 'm', name: 'Manoj' }];
  const fuzzy = normalizeCsvImport({ csvText: [
    'Txn Dt,Narration,Withdrawal Amt,Paid By Name,Split Among',
    '01/01/2022,Dinner,900,Ashish,Ashish; Manoj',
  ].join('\n'), members });
  assert.deepEqual(fuzzy.mapping, { 0: 'date', 1: 'description',
    2: 'amount_out', 3: 'paid_by', 4: 'participants' });
  assert.equal(fuzzy.mapping_meta.confidence, 'high');
  assert.equal(fuzzy.ready_count, 1);
  assert.equal(fuzzy.needs_defaults.payer, false);

  const headerless = normalizeCsvImport({ csvText: [
    '2026-01-01,Tea,100,Ashish,Ashish; Manoj',
    '2026-01-02,Food,200,Manoj,Ashish; Manoj',
  ].join('\n'), members });
  assert.deepEqual(headerless.mapping, { 0: 'date', 1: 'description',
    2: 'amount', 3: 'paid_by', 4: 'participants' });
  assert.equal(headerless.ready_count, 2);

  const ambiguous = normalizeCsvImport({ csvText: [
    'Date,Description,Amount,Total,Paid by,Participants',
    '2026-01-01,Tea,100,100,Ashish,Ashish; Manoj',
  ].join('\n'), members });
  assert.equal(ambiguous.mapping_meta.confidence, 'review',
    'do amount jaise columns hon to mapping khulegi');
});
