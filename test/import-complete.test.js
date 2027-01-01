import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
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
let env, A, B, listId, bookId;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data: await res.json().catch(() => ({})),
    cookie: setCookie ? setCookie.split(';')[0] : cookie };
}
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'Ashish', email: 'complete-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'Manoj', email: 'complete-b@test.in', password: 'password123' } });
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Complete Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  const book = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Complete Shop', opening_balance_paise: 0 } });
  bookId = book.data.cashbook.id;
});

test('import complete UI: Complete beside Undo, two warnings, All done', () => {
  const app = readAppSource();
  assert.ok(app.includes('id="csv-complete-success"'));
  assert.ok(app.includes('id="cash-csv-complete-success"'));
  assert.ok(app.includes('data-csv-complete='));
  assert.ok(app.includes('data-cash-csv-complete='));
  assert.ok(app.includes('Warning 1 of 2: Have you checked all entries?'));
  assert.ok(app.includes('Warning 2 of 2: Complete this import?'));
  assert.ok(app.includes('disappear forever'));
  assert.ok(app.includes("'All done'"));
  assert.ok(app.includes("VERSION = 'ss-v1.12.81'"));
  // Extra useless text hatao: lambe format/PDF paragraphs nahi, sirf ek tiny line.
  assert.equal(app.includes('Sample format:'), false);
  assert.equal(app.includes('CSV format:'), false);
  assert.ok(app.includes('INR only · CSV max 1 MB / 500 rows'));
  assert.ok(app.includes('INR only · CSV max 5 MB / 10,000 rows'));
  assert.ok(app.includes('Upload a CSV or PDF, check the preview, then confirm.'));
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('ss-v1.12.80 local: competitor'));
  assert.ok(block.includes('.cash-report-day{min-height:44px'));
  assert.ok(block.includes('.cash-report-day-date{font-size:11.5px'));
  assert.ok(block.includes('.cash-entry{min-height:48px'));
});

test('split import complete: edited allowed, recent gone, undo blocked, reimport deduped', async () => {
  const sample = readFileSync(new URL('../public/SabkaSplit-CSV-Import-Sample.csv', import.meta.url), 'utf8');
  const payload = { file_name: 'sample.csv', csv_text: sample,
    target: { mode: 'existing', list_id: listId }, confirm: true };
  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const batchId = saved.data.batch_id;
  // Ek entry edited: check me exact count, Complete phir bhi allowed.
  env.db.prepare(`UPDATE entries SET updated_at = updated_at + 1000
    WHERE id = (SELECT id FROM entries WHERE import_batch_id = ? LIMIT 1)`).run(batchId);
  const denied = await call(`/api/import/csv/${batchId}/complete-check`, { cookie: B.cookie });
  assert.equal(denied.status, 403);
  const check = await call(`/api/import/csv/${batchId}/complete-check`, { cookie: A.cookie });
  assert.equal(check.status, 200, JSON.stringify(check.data));
  assert.equal(check.data.check.imported_count, 5);
  assert.equal(check.data.check.present_count, 5);
  assert.equal(check.data.check.edited_count, 1);
  assert.equal(check.data.check.missing_count, 0);
  const before = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  const done = await call(`/api/import/csv/${batchId}/complete`, { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.completed, true);
  const again = await call(`/api/import/csv/${batchId}/complete`, { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(again.data.deduped, true);
  const batches = await call('/api/import/csv/batches?kind=split', { cookie: A.cookie });
  assert.equal(batches.data.batches.some((b) => b.id === batchId), false);
  const undo = await call(`/api/import/csv/${batchId}/undo`, { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(undo.status, 409);
  assert.match(undo.data.error, /already completed/);
  const after = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(after.data.entries.length, before.data.entries.length);
  assert.deepEqual(after.data.balances, before.data.balances);
  const reimport = await call('/api/import/csv', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(reimport.data.deduped, true);
  const row = env.db.prepare('SELECT completed_at, completed_by_id FROM import_batches WHERE id = ?').get(batchId);
  assert.ok(row.completed_at > 0);
  assert.equal(row.completed_by_id, A.data.user.id);
});

test('split import complete: missing entry blocks with exact count', async () => {
  const csv = ['Date,Type,Description,Category,Amount,Currency,Paid by,Participants,Split type',
    '2026-02-01,expense,Tea,Food & Drink,100,INR,Ashish,"Ashish, Manoj",equal'].join('\n');
  const saved = await call('/api/import/csv', { method: 'POST', cookie: A.cookie,
    body: { file_name: 'tea.csv', csv_text: csv, confirm: true,
      target: { mode: 'existing', list_id: listId } } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  env.db.prepare('UPDATE entries SET deleted_at = ? WHERE import_batch_id = ?')
    .run(Date.now(), saved.data.batch_id);
  const check = await call(`/api/import/csv/${saved.data.batch_id}/complete-check`, { cookie: A.cookie });
  assert.equal(check.data.check.missing_count, 1);
  const done = await call(`/api/import/csv/${saved.data.batch_id}/complete`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(done.status, 409);
  assert.match(done.data.error, /1 of 1 imported entries are missing/);
});

test('cashbook import complete: edited allowed, missing blocks, undo blocked, reimport deduped', async () => {
  const csv = ['Date,Type,Note,Amount,Payment mode',
    '2026-01-05,IN,Sale,5000,Cash', '2026-01-05,OUT,Tea,250,Cash'].join('\n');
  const payload = { file_name: 'shop.csv', csv_text: csv, confirm: true,
    target: { mode: 'existing', list_id: bookId } };
  const saved = await call('/api/import/cashbook-csv', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const batchId = saved.data.batch_id;
  env.db.prepare(`UPDATE cash_entries SET updated_at = updated_at + 1000
    WHERE id = (SELECT id FROM cash_entries WHERE import_batch_id = ? LIMIT 1)`).run(batchId);
  const check = await call(`/api/import/csv/${batchId}/complete-check`, { cookie: A.cookie });
  assert.equal(check.data.check.kind, 'cashbook');
  assert.equal(check.data.check.present_count, 2);
  assert.equal(check.data.check.edited_count, 1);
  assert.equal(check.data.check.missing_count, 0);
  const done = await call(`/api/import/csv/${batchId}/complete`, { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const batches = await call('/api/import/csv/batches?kind=cashbook', { cookie: A.cookie });
  assert.equal(batches.data.batches.some((b) => b.id === batchId), false);
  const undo = await call(`/api/import/csv/${batchId}/undo`, { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(undo.status, 409);
  const reimport = await call('/api/import/cashbook-csv', { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(reimport.data.deduped, true);
  const detail = await call(`/api/cashbooks/${bookId}`, { cookie: A.cookie });
  assert.equal(detail.data.summary.cash_in_hand_paise, 475000);

  const csv2 = ['Date,Type,Note,Amount,Payment mode', '2026-01-06,OUT,Pen,50,Cash'].join('\n');
  const saved2 = await call('/api/import/cashbook-csv', { method: 'POST', cookie: A.cookie,
    body: { file_name: 'pen.csv', csv_text: csv2, confirm: true,
      target: { mode: 'existing', list_id: bookId } } });
  assert.equal(saved2.status, 201, JSON.stringify(saved2.data));
  env.db.prepare('DELETE FROM cash_entries WHERE import_batch_id = ?').run(saved2.data.batch_id);
  const done2 = await call(`/api/import/csv/${saved2.data.batch_id}/complete`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(done2.status, 409);
  assert.match(done2.data.error, /1 of 1 imported entries are missing/);
});
