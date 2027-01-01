import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { normalizeCashCsvImport } from '../src/csv-import.js';
import { readAppSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/pdf-import.js');
const { parseKhatabookStatement, parseGenericPdfTable, detectImportFileKind,
  sanitizeImportText, pdfRowsToCsv, PDF_IMPORT_MAX_PAGES,
  makePdfDateResolver, pdfValidDate } = globalThis.__sabkaPdfImport;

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
  return { db, DB: { prepare: (sql) => wrap(sql),
    batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, B, bookId, splitListId;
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
  A = await call('/api/signup', { method: 'POST', body: { name: 'Owner', email: 'cash-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'Friend', email: 'cash-b@test.in', password: 'password123' } });
  const book = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Test Shop', opening_balance_paise: 100000 } });
  bookId = book.data.cashbook.id;
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Trip' } });
  splitListId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
});

test('cash csv parser: type/credit, in-out columns, signed, mode, balance ignored', () => {
  const a = normalizeCashCsvImport({ csvText: [
    'Date,Time,Type,Note,Amount,Payment mode,Balance',
    '2026-01-05,10:30 AM,IN,Collection,5000,Cash,6000',
    '2026-01-05,1:15 PM,Debit,Tea,250,UPI,5750',
    '2026-01-06,,Credit,Bank receipt,1000,Bank,6750',
  ].join('\n'), balanceBeforePaise: 100000, cashBeforePaise: 100000 });
  assert.equal(a.ready_count, 3);
  assert.equal(a.total_in_paise, 600000);
  assert.equal(a.total_out_paise, 25000);
  assert.equal(a.online_out_paise, 25000);
  assert.equal(a.balance_after_paise, 100000 + 575000);
  assert.equal(a.rows[0].time_seconds, 10 * 3600 + 30 * 60);

  const b = normalizeCashCsvImport({ csvText: [
    'Date,Details,Cash In,Cash Out,Balance',
    '05/01/2026,Sale,2000,,3000',
    '05/01/2026,Tea,,100,2900',
    '06/01/2026,Both,500,500,2900',
  ].join('\n') });
  assert.equal(b.ready_count, 2);
  assert.equal(b.skipped_count, 1);
  assert.match(b.issues[0].reason, /Both Cash In and Cash Out/);

  const c = normalizeCashCsvImport({ csvText: [
    'Date,Remark,Amount,Currency',
    '2026-01-05,=SUM(A1:A2),500,INR',
    '2026-01-05,Refund,-200,INR',
    '2026-01-05,Dollar,100,USD',
  ].join('\n'), defaultMode: 'online' });
  assert.equal(c.ready_count, 2);
  assert.equal(c.rows[0].type, 'in');
  assert.equal(c.rows[1].type, 'out');
  assert.equal(c.rows[0].mode, 'online');
  assert.match(c.rows[0].note, /^'=SUM/);
  assert.ok(c.issues.some((i) => /INR only/.test(i.reason)));
});

test('cash csv duplicates: identical legit repeats preserved, count-based dedupe', () => {
  const csv = ['Date,Type,Note,Amount,Payment mode',
    '2026-01-05,OUT,Tea,100,Cash',
    '2026-01-05,OUT,Tea,100,Cash',
    '2026-01-05,OUT,Tea,100,Cash'].join('\n');
  const fresh = normalizeCashCsvImport({ csvText: csv });
  assert.equal(fresh.ready_count, 3, 'teen ek jaisi entries teeno ready');
  const sig = fresh.rows[0].signature;
  const overlap = normalizeCashCsvImport({ csvText: csv,
    existingSignatureCounts: new Map([[sig, 2]]) });
  assert.equal(overlap.duplicate_count, 2);
  assert.equal(overlap.ready_count, 1);
  assert.equal(overlap.rows[0].occurrence, 3);
});

test('cash import API: sample save, dedupe, separate batches, undo + reimport', async () => {
  const sample = readFileSync(
    new URL('../public/SabkaSplit-Cashbook-CSV-Import-Sample.csv', import.meta.url), 'utf8');
  const payload = { file_name: 'SabkaSplit-Cashbook-CSV-Import-Sample.csv',
    csv_text: sample, target: { mode: 'existing', list_id: bookId } };
  const preview = await call('/api/import/cashbook-csv/preview',
    { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.preview.ready_count, 4);
  assert.equal(preview.data.preview.total_in_paise, 820000);
  assert.equal(preview.data.preview.total_out_paise, 205000);
  assert.equal(preview.data.preview.balance_before_paise, 100000);
  assert.equal(preview.data.preview.balance_after_paise, 100000 + 615000);

  const saved = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...payload, confirm: true } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.imported_count, 4);
  let detail = await call(`/api/cashbooks/${bookId}?today=2026-01-06&date=2026-01-06`,
    { cookie: A.cookie });
  assert.equal(detail.data.summary.entry_count, 4);
  assert.equal(detail.data.summary.cash_in_hand_paise, 100000 + 500000 - 25000);
  assert.equal(detail.data.summary.online_balance_paise, 320000 - 180000);

  const again = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...payload, confirm: true } });
  assert.equal(again.data.deduped, true);
  detail = await call(`/api/cashbooks/${bookId}?today=2026-01-06`, { cookie: A.cookie });
  assert.equal(detail.data.summary.entry_count, 4, 'same file double-save nahi');

  const cashBatches = await call('/api/import/csv/batches?kind=cashbook', { cookie: A.cookie });
  assert.equal(cashBatches.data.batches.length, 1);
  assert.equal(cashBatches.data.batches[0].kind, 'cashbook');
  const splitBatches = await call('/api/import/csv/batches?kind=split', { cookie: A.cookie });
  assert.equal(splitBatches.data.batches.length, 0, 'recent imports alag');

  const undo = await call(`/api/import/csv/${saved.data.batch_id}/undo`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(undo.status, 200, JSON.stringify(undo.data));
  detail = await call(`/api/cashbooks/${bookId}?today=2026-01-06`, { cookie: A.cookie });
  assert.equal(detail.data.summary.entry_count, 0);

  const reimport = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...payload, confirm: true } });
  assert.equal(reimport.status, 201, JSON.stringify(reimport.data));
  assert.equal(reimport.data.imported_count, 4, 'undo ke baad reimport chalega');

  // Edited imported entry undo block karega.
  const entry = env.db.prepare(
    'SELECT id FROM cash_entries WHERE import_batch_id = ? LIMIT 1')
    .get(reimport.data.batch_id);
  await call(`/api/cashbooks/${bookId}/entries/${entry.id}`, { method: 'PATCH',
    cookie: A.cookie, body: { type: 'in', amount_paise: 99900, mode: 'cash',
      note: 'Edited', entry_date: '2026-01-05' } });
  const blocked = await call(`/api/import/csv/${reimport.data.batch_id}/undo`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(blocked.status, 409);
});

test('cash import access: member-only, split list rejected, new book opening', async () => {
  const csv = 'Date,Type,Note,Amount\n2026-02-01,IN,Sale,1000';
  const denied = await call('/api/import/cashbook-csv/preview', { method: 'POST',
    cookie: B.cookie, body: { file_name: 'x.csv', csv_text: csv,
      target: { mode: 'existing', list_id: bookId } } });
  assert.equal(denied.status, 403);
  const wrongKind = await call('/api/import/cashbook-csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'x.csv', csv_text: csv,
      target: { mode: 'existing', list_id: splitListId } } });
  assert.equal(wrongKind.status, 400);

  const saved = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { confirm: true, file_name: 'x.csv', csv_text: csv,
      target: { mode: 'new', name: 'Imported Book', opening_balance_paise: 50000,
        friend_ids: [] } } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const detail = await call(`/api/cashbooks/${saved.data.book_id}?today=2026-02-01`,
    { cookie: A.cookie });
  assert.equal(detail.data.cashbook.opening_balance_paise, 50000);
  assert.equal(detail.data.summary.cash_in_hand_paise, 150000);
});

test('cash import large: 10,000 rows chunked save + resume partial batch', async () => {
  const rows = ['Date,Type,Note,Amount,Payment mode'];
  for (let i = 0; i < 10000; i++) {
    rows.push(`2026-01-${String(1 + (i % 28)).padStart(2, '0')},${i % 2 ? 'OUT' : 'IN'},Entry ${i},${100 + (i % 50)},Cash`);
  }
  const payload = { file_name: 'big.csv', csv_text: rows.join('\n'),
    target: { mode: 'new', name: 'Big Book', opening_balance_paise: 0, friend_ids: [] } };
  const preview = await call('/api/import/cashbook-csv/preview',
    { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.data.preview.ready_count, 10000);
  const saved = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...payload, confirm: true } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.imported_count, 10000);

  // Partial failure simulate: aadhi entries gayab + batch importing.
  env.db.prepare(`DELETE FROM cash_entries WHERE import_batch_id = ?
    AND id IN (SELECT id FROM cash_entries WHERE import_batch_id = ? LIMIT 4000)`)
    .run(saved.data.batch_id, saved.data.batch_id);
  env.db.prepare("UPDATE import_batches SET status = 'importing' WHERE id = ?")
    .run(saved.data.batch_id);
  const resumePayload = { ...payload,
    target: { mode: 'existing', list_id: saved.data.book_id } };
  const resumePreview = await call('/api/import/cashbook-csv/preview',
    { method: 'POST', cookie: A.cookie, body: resumePayload });
  assert.equal(resumePreview.data.preview.resume_import, true);
  assert.equal(resumePreview.data.preview.ready_count, 10000);
  const resumed = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...resumePayload, confirm: true } });
  assert.equal(resumed.status, 201, JSON.stringify(resumed.data));
  assert.equal(resumed.data.imported_count, 10000, 'resume par duplicate nahi');
  const count = env.db.prepare(
    'SELECT COUNT(*) n FROM cash_entries WHERE list_id = ? AND deleted_at IS NULL')
    .get(saved.data.book_id).n;
  assert.equal(count, 10000);
});

// Synthetic positioned-text fixtures (real PDF data repo me nahi).
const item = (str, x, y, width = 40) => ({ str, x, y, width });
const lineItems = (y, parts) => parts.map(([str, x, w]) => item(str, x, y, w || 40));
function khatabookFixture() {
  const items = [
    ...lineItems(20, [['Test Shop', 60, 70], ['Cashbook', 500, 60]]),
    ...lineItems(90, [['Cashbook Statement', 230, 130]]),
    ...lineItems(115, [['01 Dec 2026 - 02 Jan 2027 (Date Range)', 180, 230]]),
    ...lineItems(150, [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]]),
    ...lineItems(175, [['₹700.00', 60, 60], ['₹100.00', 230, 60], ['₹600.00 Cr', 400, 70]]),
    ...lineItems(200, [['Cash : ₹200.00', 60, 90], ['Cash : ₹100.00', 230, 90],
      ["Total balance on 30 Nov '26: ₹1,000.00", 400, 150]]),
    ...lineItems(225, [['Online : ₹500.00', 60, 100], ['Online : ₹0.00', 230, 90],
      ["Total balance on 02 Jan '27: ₹1,100.00", 400, 150]]),
    ...lineItems(260, [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
      ['Daily Balance', 380, 80], ['Total Balance', 490, 80]]),
    ...lineItems(300, [['01 Dec', 30, 45]]),
    ...lineItems(315, [['₹500.00', 170, 55], ['₹100.00', 280, 55],
      ['₹400.00', 390, 55], ['₹900.00', 500, 55]]),
    ...lineItems(330, [['2 Entries', 30, 50]]),
    ...lineItems(350, [['10:00AM', 30, 50]]),
    ...lineItems(365, [['₹100.00', 280, 55]]),
    ...lineItems(380, [['tea', 30, 30]]),
    ...lineItems(400, [['11:00AM', 30, 50]]),
    ...lineItems(415, [['ONLINE', 38, 35], ['₹500.00', 170, 55]]),
    ...lineItems(430, [['upi collection', 30, 80]]),
    ...lineItems(460, [['02 Jan', 30, 45]]),
    ...lineItems(475, [['₹200.00', 170, 55], ['₹0.00', 280, 45],
      ['₹200.00', 390, 55], ['₹1,100.00', 500, 60]]),
    ...lineItems(490, [['1 Entry', 30, 45]]),
    ...lineItems(510, [['09:00AM', 30, 50]]),
    ...lineItems(525, [['counter sale online', 30, 95], ['₹200.00', 170, 55]]),
    ...lineItems(570, [['Grand Total', 30, 70], ['₹700.00', 170, 55], ['₹100.00', 280, 55]]),
  ];
  return [{ width: 596, height: 842, items }];
}

test('pdf khatabook statement: entries, ONLINE mode, summary, reconciliation', () => {
  const parsed = parseKhatabookStatement(khatabookFixture());
  assert.ok(parsed);
  assert.equal(parsed.entries.length, 3);
  assert.deepEqual(parsed.entries.map((e) => [e.date, e.type, e.mode, e.amount_paise]),
    [['2026-12-01', 'out', 'cash', 10000],
     ['2026-12-01', 'in', 'online', 50000],
     ['2027-01-02', 'in', 'cash', 20000]]);
  assert.equal(parsed.entries[1].note, 'upi collection');
  assert.equal(parsed.summary.opening_balance_paise, 100000);
  assert.equal(parsed.summary.closing_cash_paise, 110000);
  assert.equal(parsed.summary.total_in_paise, 70000);
  assert.deepEqual(parsed.warnings, []);
});

test('pdf generic table: bank debit/credit + split paid-by headers', () => {
  const bank = [{ width: 596, height: 842, items: [
    ...lineItems(100, [['Date', 30, 35], ['Narration', 120, 60], ['Debit', 330, 40],
      ['Credit', 420, 40], ['Balance', 500, 50]]),
    ...lineItems(140, [['05/01/2026', 30, 60], ['UPI payment', 120, 70], ['250.00', 330, 45], ['9,750.00', 500, 55]]),
    ...lineItems(180, [['06/01/2026', 30, 60], ['Salary', 120, 45], ['5,000.00', 415, 55], ['14,750.00', 495, 60]]),
  ] }];
  const table = parseGenericPdfTable(bank);
  assert.deepEqual(table.headers, ['Date', 'Narration', 'Debit', 'Credit', 'Balance']);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][2], '250.00');
  assert.equal(table.rows[1][3], '5,000.00');
  const cash = normalizeCashCsvImport({
    csvText: [table.headers.join(','), ...table.rows.map((r) =>
      r.map((c) => c.includes(',') ? `"${c}"` : c).join(','))].join('\n'),
  });
  assert.equal(cash.ready_count, 2);
  assert.equal(cash.total_out_paise, 25000);
  assert.equal(cash.total_in_paise, 500000);
});

test('pdf server validation: cash totals match/mismatch, split defaults + total', async () => {
  const csv = ['Date,Time,Type,Note,Amount,Payment mode',
    '2026-12-01,10:00AM,OUT,tea,100.00,Cash',
    '2026-12-01,11:00AM,IN,upi collection,500.00,Online'].join('\n');
  const summary = { book_name: 'Test Shop', date_from: '2026-12-01',
    date_to: '2026-12-01', entry_count: 2, total_in_paise: 50000,
    total_out_paise: 10000, cash_in_paise: 0, cash_out_paise: 10000,
    online_in_paise: 50000, online_out_paise: 0,
    opening_balance_paise: 100000, closing_cash_paise: 90000 };
  const okPreview = await call('/api/import/cashbook-csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'statement.pdf', source: 'pdf',
      csv_text: csv, pdf_summary: summary,
      target: { mode: 'new', name: 'PDF Book', opening_balance_paise: 100000 } } });
  assert.equal(okPreview.data.preview.pdf_check.ok, true, JSON.stringify(okPreview.data));
  assert.equal(okPreview.data.preview.can_save, true);

  const badPreview = await call('/api/import/cashbook-csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'statement.pdf', source: 'pdf',
      csv_text: csv, pdf_summary: { ...summary, total_in_paise: 99900 },
      target: { mode: 'new', name: 'PDF Book', opening_balance_paise: 100000 } } });
  assert.equal(badPreview.data.preview.pdf_check.ok, false);
  assert.equal(badPreview.data.preview.can_save, false, 'mismatch par save block');

  // Split PDF bina payer/participants: defaults user choose karta hai.
  const splitCsv = ['Date,Description,Amount',
    '2026-01-05,Hotel,1000', '2026-01-06,Taxi,300'].join('\n');
  const noDefaults = await call('/api/import/csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'split.pdf', source: 'pdf',
      csv_text: splitCsv, pdf_summary: { total_amount_paise: 130000 },
      target: { mode: 'existing', list_id: splitListId } } });
  assert.equal(noDefaults.data.preview.ready_count, 0);
  assert.equal(noDefaults.data.preview.pdf_check.ok, true);
  const members = noDefaults.data.preview.members;
  const withDefaults = await call('/api/import/csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'split.pdf', source: 'pdf',
      csv_text: splitCsv, pdf_summary: { total_amount_paise: 130000 },
      defaults: { payer_id: members[0].id,
        participant_ids: members.map((m) => m.id), split_type: 'equal' },
      target: { mode: 'existing', list_id: splitListId } } });
  assert.equal(withDefaults.data.preview.ready_count, 2);
  assert.equal(withDefaults.data.preview.can_save, true);
});

test('import UI markers: separate names, subtitles, samples, scanned message', () => {
  const app = readAppSource();
  for (const marker of ['Import Split Data', 'Import Cashbook Data',
    'Upload a CSV or PDF file into a split list',
    'Upload a CSV or PDF file into a cashbook',
    'Download sample Split CSV', 'Download sample Cashbook CSV',
    '/SabkaSplit-Cashbook-CSV-Import-Sample.csv',
    'scanned PDFs are not imported',
    'Use file starting balance as opening balance',
    'If Paid by / Participants are missing',
    'Recent cashbook imports', 'max 5 MB / 10,000 rows',
    'pdfjs-dist@3.11.174']) {
    assert.ok(app.includes(marker), marker);
  }
  const sample = readFileSync(
    new URL('../public/SabkaSplit-Cashbook-CSV-Import-Sample.csv', import.meta.url), 'utf8');
  assert.match(sample, /^Date,Time,Type,Note,Amount,Payment mode,Currency,Balance/m);
});


test('import file detection: PDF magic wins over iOS name/MIME, CSV fallback', async () => {
  const fake = (name, type, head) => ({ name, type,
    slice: () => ({ arrayBuffer: async () =>
      new TextEncoder().encode(head).buffer }) });
  assert.equal(await detectImportFileKind(
    fake('statement.csv', '', '%PDF-1.4\nbinary')), 'pdf',
    'PDF renamed .csv bhi PDF parser me jayega');
  assert.equal(await detectImportFileKind(
    fake('STATEMENT.PDF', 'application/octet-stream', '%PDF-1.7')), 'pdf');
  assert.equal(await detectImportFileKind(
    fake('statement', '', '%PDF-1.4')), 'pdf', 'bina extension PDF');
  assert.equal(await detectImportFileKind(
    fake('statement', 'application/pdf', 'not checked')), 'pdf');
  assert.equal(await detectImportFileKind(
    fake('statement.PDF', 'application/octet-stream', 'junk')), 'pdf');
  assert.equal(await detectImportFileKind(
    fake('entries', '', 'Date,Type,Note,Amount\n2026-01-01,IN,Sale,100')), 'csv',
    'bina extension CSV');
  assert.equal(await detectImportFileKind(
    fake('entries.csv', 'application/octet-stream', 'Date,Amount\n2026-01-01,100')), 'csv');
  assert.equal(await detectImportFileKind(
    fake('photo.jpg', 'image/jpeg', '\xff\xd8\xff\x00binary')), '');
  assert.equal(sanitizeImportText('tea\0\u0007 stall'), 'tea  stall');
  assert.equal(PDF_IMPORT_MAX_PAGES, 1000);
});

test('import server: NUL in PDF note cleaned, raw PDF and renamed file handled', async () => {
  const withNul = normalizeCashCsvImport({ csvText: [
    'Date,Time,Type,Note,Amount,Payment mode',
    '2026-01-05,10:00AM,OUT,tea\0 stall,100,Cash',
  ].join('\n') });
  assert.equal(withNul.ready_count, 1, 'ek NUL par poori file reject nahi');
  assert.equal(withNul.rows[0].note, 'tea stall');
  const rawPdf = normalizeCashCsvImport({ csvText: '%PDF-1.4\nbinary\0data' });
  assert.match(rawPdf.error, /This is a PDF file/);

  const csv = 'Date,Time,Type,Note,Amount,Payment mode\n'
    + '2026-03-01,10:00AM,IN,Collection,500,Cash';
  const renamed = await call('/api/import/cashbook-csv/preview', { method: 'POST',
    cookie: A.cookie, body: { file_name: 'statement', source: 'pdf',
      csv_text: csv, pdf_summary: { entry_count: 1, total_in_paise: 50000,
        total_out_paise: 0, cash_in_paise: 50000, cash_out_paise: 0,
        online_in_paise: 0, online_out_paise: 0 },
      target: { mode: 'existing', list_id: bookId } } });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
  assert.equal(renamed.data.preview.ready_count, 1);
});

test('pdf full-year synthetic: 365 days, 8395 entries, many pages reconcile', () => {
  const entriesPerDay = 23;
  const all = [];
  let totalIn = 0, totalOut = 0, cashIn = 0, cashOut = 0;
  let onlineIn = 0, onlineOut = 0, runningCash = 100000;
  const days = [];
  for (let d = 0; d < 365; d++) {
    const date = new Date(Date.UTC(2022, 0, 1 + d));
    const label = `${String(date.getUTCDate()).padStart(2, '0')} `
      + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][date.getUTCMonth()];
    const day = { label, entries: [], inPaise: 0, outPaise: 0 };
    for (let i = 0; i < entriesPerDay; i++) {
      const type = i % 3 === 0 ? 'in' : 'out';
      const mode = i % 10 === 0 ? 'online' : 'cash';
      const amount = (100 + ((d + i) % 40)) * 100;
      const entry = { type, mode, amount, note: `entry ${d}-${i}` };
      day.entries.push(entry); all.push(entry);
      if (type === 'in') { day.inPaise += amount; totalIn += amount; }
      else { day.outPaise += amount; totalOut += amount; }
      if (mode === 'cash') {
        runningCash += type === 'in' ? amount : -amount;
        if (type === 'in') cashIn += amount; else cashOut += amount;
      } else if (type === 'in') onlineIn += amount;
      else onlineOut += amount;
    }
    day.daily = day.inPaise - day.outPaise;
    day.totalBalance = runningCash;
    days.push(day);
  }
  const rsText = (paise) => `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2 })}`;
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['01 Jan 2022 - 31 Dec 2022 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [[rsText(totalIn), 60, 80], [rsText(totalOut), 230, 80],
      [`${rsText(Math.abs(totalIn - totalOut))} Cr`, 400, 90]],
    [[`Cash : ${rsText(cashIn)}`, 60, 120], [`Cash : ${rsText(cashOut)}`, 230, 120],
      [`Total balance on 31 Dec '21: ${rsText(100000)}`, 400, 170]],
    [[`Online : ${rsText(onlineIn)}`, 60, 130],
      [`Online : ${rsText(onlineOut)}`, 230, 130],
      [`Total balance on 31 Dec '22: ${rsText(runningCash)}`, 400, 170]],
    [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
      ['Daily Balance', 380, 80], ['Total Balance', 490, 80]],
  ];
  for (const day of days) {
    lines.push([[day.label, 30, 50]]);
    lines.push([[rsText(day.inPaise), 170, 70], [rsText(day.outPaise), 280, 70],
      [rsText(day.daily), 390, 70], [rsText(day.totalBalance), 500, 80]]);
    lines.push([[`${entriesPerDay} Entries`, 30, 55]]);
    day.entries.forEach((entry, i) => {
      lines.push([[`${String(9 + (i % 10)).padStart(2, '0')}:00AM`, 30, 55]]);
      const amountLine = [[rsText(entry.amount),
        entry.type === 'in' ? 170 : 280, 60]];
      if (entry.mode === 'online') amountLine.unshift(['ONLINE', 38, 35]);
      lines.push(amountLine);
      lines.push([[entry.note, 30, 80]]);
    });
  }
  const pages = [];
  for (let i = 0; i < lines.length; i += 45) {
    pages.push({ width: 596, height: 842,
      items: lines.slice(i, i + 45).flatMap((parts, j) =>
        lineItems(30 + j * 16, parts)) });
  }
  assert.ok(pages.length > 300, `full-year pages ${pages.length} > old 300 limit`);
  const started = Date.now();
  const parsed = parseKhatabookStatement(pages);
  assert.ok(parsed);
  assert.equal(parsed.entries.length, 8395);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.summary.total_in_paise, totalIn);
  assert.equal(parsed.summary.total_out_paise, totalOut);
  assert.equal(parsed.summary.cash_in_paise, cashIn);
  assert.equal(parsed.summary.online_out_paise, onlineOut);
  assert.equal(parsed.summary.closing_cash_paise, runningCash);
  const csvText = pdfRowsToCsv(['Date', 'Time', 'Type', 'Note', 'Amount', 'Payment mode'],
    parsed.entries.map((e) => [e.date, e.time, e.type.toUpperCase(), e.note,
      (e.amount_paise / 100).toFixed(2), e.mode === 'online' ? 'Online' : 'Cash']));
  const preview = normalizeCashCsvImport({ csvText });
  assert.equal(preview.ready_count, 8395);
  assert.equal(preview.total_in_paise, totalIn);
  assert.equal(preview.total_out_paise, totalOut);
  assert.ok(Date.now() - started < 10000, 'full-year parse phone par atakna nahi chahiye');
});

test('ss-v1.12.75 pdf auto-adapt: opening offset + Cash+Online Total Balance', () => {
  const rsText = (paise) => `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2 })}`;
  const opening = 4331800; // ₹43,318 offset, screenshot jaisa case
  const days = [
    { label: '01 Jan', date: '2022-01-01', inPaise: 100000, outPaise: 30000,
      entries: [
        { time: '10:00AM', type: 'in', mode: 'cash', amount: 100000, note: 'sale' },
        { time: '11:00AM', type: 'out', mode: 'online', amount: 30000, note: 'upi rent' },
      ] },
    { label: '02 Jan', date: '2022-01-02', inPaise: 0, outPaise: 30000,
      entries: [
        { time: '10:00AM', type: 'out', mode: 'cash', amount: 20000, note: 'tea' },
        { time: '11:00AM', type: 'out', mode: 'online', amount: 10000, note: 'bank fee' },
      ] },
    { label: '03 Jan', date: '2022-01-03', inPaise: 50000, outPaise: 0,
      entries: [
        { time: '10:00AM', type: 'in', mode: 'cash', amount: 50000, note: 'fees' },
      ] },
  ];
  let running = opening;
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['01 Jan 2022 - 03 Jan 2022 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [[rsText(150000), 60, 80], [rsText(60000), 230, 80], [`${rsText(90000)} Cr`, 400, 90]],
    [[`Cash : ${rsText(150000)}`, 60, 120], [`Cash : ${rsText(20000)}`, 230, 120],
      [`Total balance on 31 Dec '21: ${rsText(0)}`, 400, 170]],
    [[`Online : ${rsText(0)}`, 60, 130], [`Online : ${rsText(40000)}`, 230, 130],
      [`Total balance on 03 Jan '22: ${rsText(opening + 90000)}`, 400, 170]],
    [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
      ['Daily Balance', 380, 80], ['Total Balance', 490, 80]],
  ];
  for (const day of days) {
    running += day.inPaise - day.outPaise;
    lines.push([[day.label, 30, 50]]);
    lines.push([[rsText(day.inPaise), 170, 70], [rsText(day.outPaise), 280, 70],
      [rsText(day.inPaise - day.outPaise), 390, 70], [rsText(running), 500, 80]]);
    lines.push([[`${day.entries.length} Entries`, 30, 55]]);
    for (const entry of day.entries) {
      lines.push([[entry.time, 30, 55]]);
      const amountLine = [[rsText(entry.amount),
        entry.type === 'in' ? 170 : 280, 60]];
      if (entry.mode === 'online') amountLine.unshift(['ONLINE', 38, 35]);
      lines.push(amountLine);
      lines.push([[entry.note, 30, 80]]);
    }
  }
  const parsed = parseKhatabookStatement([{ width: 596, height: 842,
    items: lines.flatMap((parts, i) => lineItems(30 + i * 16, parts)) }]);
  assert.ok(parsed);
  assert.equal(parsed.summary.balance_formula, 'total');
  assert.equal(parsed.summary.balance_formula_label, 'Cash + Online');
  assert.equal(parsed.summary.opening_balance_paise, opening,
    'summary opening galat ho to daily column se offset infer');
  assert.equal(parsed.summary.closing_balance_paise, opening + 90000);
  assert.equal(parsed.summary.balance_matched_days, 3);
  assert.ok(parsed.warnings.length <= 2, 'warnings flood nahi');
  assert.match(parsed.warnings.join(' '), /different opening offsets/);
});

test('ss-v1.12.75 generic columns auto-map + balance opening inference', () => {
  const cash = normalizeCashCsvImport({ csvText: [
    'Txn Dt,Narration,Withdrawal Amt,Deposit Amt,Closing Balance',
    '01/01/2022,Sale,,1000,44318',
    '02/01/2022,UPI rent,200,,44118',
    '03/01/2022,Fees,,500,44618',
  ].join('\n'), defaultMode: 'online' });
  assert.deepEqual(cash.mapping, { 0: 'date', 1: 'note', 2: 'cash_out',
    3: 'cash_in', 4: 'balance' });
  assert.equal(cash.mapping_meta.confidence, 'high');
  assert.equal(cash.file_balance_check.opening_balance_paise, 4331800);
  assert.equal(cash.file_balance_check.balance_formula, 'total');
  assert.equal(cash.online_after_paise, 130000);

  const headerless = normalizeCashCsvImport({ csvText: [
    '100,2026-01-01,Tea sale,IN,Cash',
    '50,2026-01-02,Rent,OUT,Online',
  ].join('\n') });
  assert.deepEqual(headerless.mapping, { 0: 'amount', 1: 'date', 2: 'note',
    3: 'type', 4: 'mode' });
  assert.equal(headerless.ready_count, 2);

  const manyDuplicates = normalizeCashCsvImport({
    csvText: ['Date,Type,Note,Amount,Payment mode',
      ...Array.from({ length: 30 }, () => '2026-01-05,OUT,Tea,100,Cash')].join('\n'),
    existingSignatureCounts: new Map(),
  });
  assert.equal(manyDuplicates.ready_count, 30);
});

test('ss-v1.12.75 existing empty book opening choice, signed online, undo restore', async () => {
  const created = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Opening Choice Book', opening_balance_paise: 0 } });
  const emptyBookId = created.data.cashbook.id;
  const csv = [
    'Txn Dt,Narration,Withdrawal Amt,Deposit Amt,Closing Balance',
    '01/01/2022,Sale,,1000,44318',
    '02/01/2022,UPI rent,314122,,-269804',
  ].join('\n');
  const payload = { file_name: '2022.csv', csv_text: csv,
    default_mode: 'online',
    target: { mode: 'existing', list_id: emptyBookId } };
  const preview = await call('/api/import/cashbook-csv/preview',
    { method: 'POST', cookie: A.cookie, body: payload });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  const p = preview.data.preview;
  assert.equal(p.opening_choice.file_opening_paise, 4331800);
  assert.equal(p.opening_choice.can_set_opening, true);
  assert.equal(p.opening_choice.selected_action, 'set_file');
  assert.equal(p.online_after_paise, 100000 - 31412200,
    'online balance signed, plus me nahi dikhega');
  assert.equal(p.balance_before_paise, 4331800);

  const saved = await call('/api/import/cashbook-csv', { method: 'POST',
    cookie: A.cookie, body: { ...payload, confirm: true,
      opening_action: 'set_file' } });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  let detail = await call(`/api/cashbooks/${emptyBookId}?today=2022-01-03`,
    { cookie: A.cookie });
  assert.equal(detail.data.cashbook.opening_balance_paise, 4331800);
  assert.equal(detail.data.summary.online_balance_paise, 100000 - 31412200);

  const undo = await call(`/api/import/csv/${saved.data.batch_id}/undo`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(undo.status, 200, JSON.stringify(undo.data));
  detail = await call(`/api/cashbooks/${emptyBookId}?today=2022-01-03`,
    { cookie: A.cookie });
  assert.equal(detail.data.cashbook.opening_balance_paise, 0,
    'undo purana opening wapas kare');
  assert.equal(detail.data.summary.entry_count, 0);
});

test('ss-v1.12.75 sample preview-only + saving hides sample markers', () => {
  const app = readAppSource();
  for (const marker of ['Sample entries', 'Preview only — not saved separately',
    'Saving the actual file entries once',
    'Column mapping', 'matched automatically',
    'Opening balance check', 'Set opening to file opening',
    'Online before → after', 's.saving']) {
    assert.ok(app.includes(marker), marker);
  }
});

test('ss-v1.12.75 pdf page-break Aug15 segment, online day98, formula score', () => {
  const rsText = (paise) => `₹${(Math.abs(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2 })}`;
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const opening = 4331800;
  const days = [];
  let running = opening;
  let totalIn = 0, totalOut = 0, cashIn = 0, cashOut = 0;
  let onlineIn = 0, onlineOut = 0;
  for (let d = 0; d < 228; d++) { // 01 Jan .. 16 Aug 2022
    const date = new Date(Date.UTC(2022, 0, 1 + d));
    const label = `${String(date.getUTCDate()).padStart(2, '0')} ${monthNames[date.getUTCMonth()]}`;
    const entries = [{ time: '10:00AM', type: 'in', mode: 'cash',
      amount: 100000, note: `sale ${d}` }];
    if (d >= 97) { // online day 98 se shuru: Cash only pehle 97 din match
      entries.push({ time: '11:00AM', type: 'out', mode: 'online',
        amount: 10000, note: `upi ${d}`,
        labelStyle: d % 3 === 0 ? 'before' : d % 3 === 1 ? 'after' : 'same' });
    }
    if (label === '15 Aug') {
      // Legit identical entries dono bachni chahiye.
      entries.push({ time: '12:00PM', type: 'out', mode: 'cash',
        amount: 10000, note: 'tea' });
      entries.push({ time: '12:00PM', type: 'out', mode: 'cash',
        amount: 10000, note: 'tea' });
    }
    if (label === '16 Aug') {
      entries.push({ time: '09:00AM', type: 'in', mode: 'cash',
        amount: 1234500, note: 'counter collection' });
      entries.push({ time: '09:30AM', type: 'out', mode: 'cash',
        amount: 50000, note: 'fuel' });
    }
    const inPaise = entries.filter((e) => e.type === 'in')
      .reduce((sum, e) => sum + e.amount, 0);
    const outPaise = entries.filter((e) => e.type === 'out')
      .reduce((sum, e) => sum + e.amount, 0);
    running += inPaise - outPaise;
    totalIn += inPaise; totalOut += outPaise;
    for (const e of entries) {
      if (e.mode === 'cash' && e.type === 'in') cashIn += e.amount;
      if (e.mode === 'cash' && e.type === 'out') cashOut += e.amount;
      if (e.mode === 'online' && e.type === 'in') onlineIn += e.amount;
      if (e.mode === 'online' && e.type === 'out') onlineOut += e.amount;
    }
    days.push({ label, entries, inPaise, outPaise,
      daily: inPaise - outPaise, totalBalance: running });
  }
  const aug15 = days.find((day) => day.label === '15 Aug');
  const aug16 = days.find((day) => day.label === '16 Aug');
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['01 Jan 2022 - 16 Aug 2022 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [[rsText(totalIn), 60, 80], [rsText(totalOut), 230, 80],
      [`${rsText(totalIn - totalOut)} Cr`, 400, 90]],
    [[`Cash : ${rsText(cashIn)}`, 60, 120], [`Cash : ${rsText(cashOut)}`, 230, 120],
      [`Total balance on 31 Dec '21: ${rsText(opening)}`, 400, 170]],
    [[`Online : ${rsText(onlineIn)}`, 60, 130],
      [`Online : ${rsText(onlineOut)}`, 230, 130],
      [`Total balance on 16 Aug '22: ${rsText(running)}`, 400, 170]],
    [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
      ['Daily Balance', 380, 80], ['Total Balance', 490, 80]],
  ];
  const pushDay = (day, entriesOverride) => {
    const entries = entriesOverride || day.entries;
    lines.push([[day.label, 30, 50]]);
    lines.push([[rsText(day.inPaise), 170, 70], [rsText(day.outPaise), 280, 70],
      [rsText(day.daily), 390, 70], [rsText(day.totalBalance), 500, 80]]);
    lines.push([[`${day.entries.length} Entries`, 30, 55]]);
    for (const entry of entries) {
      lines.push([[entry.time, 30, 55]]);
      const amountLine = [[rsText(entry.amount),
        entry.type === 'in' ? 170 : 280, 60]];
      if (entry.mode === 'online' && entry.labelStyle === 'before') {
        lines.push([['ONLINE', 38, 35]]);
      } else if (entry.mode === 'online' && entry.labelStyle !== 'after') {
        amountLine.unshift(['ONLINE', 38, 35]);
      }
      lines.push(amountLine);
      if (entry.mode === 'online' && entry.labelStyle === 'after') {
        lines.push([['ONLINE', 38, 35]]);
      }
      lines.push([[entry.note, 30, 80]]);
    }
  };
  for (const day of days) {
    // Aug 16 ki aakhri 2 entries asal segment me nahi, repeat segment me hain.
    pushDay(day, day.label === '16 Aug' ? day.entries.slice(0, -2) : undefined);
  }
  // Page-break repeat: Aug 16 ke baad Aug 15 header dobara, uske neeche
  // Aug 16 ki 2 entries repeat — referee deficit se transfer honi chahiye,
  // duplicate save nahi. (Aug 16 asal segment me woh entries hain hi;
  // repeat segment ki copies excess hain, isliye pehle dedupe/transfer
  // logic ko count+totals dono milane honge.)
  pushDay(aug15, aug16.entries.slice(-2));
  const pages = [];
  for (let i = 0; i < lines.length; i += 45) {
    pages.push({ width: 596, height: 842,
      items: lines.slice(i, i + 45).flatMap((parts, j) =>
        lineItems(30 + j * 16, parts)) });
  }
  const parsed = parseKhatabookStatement(pages);
  assert.ok(parsed);
  assert.equal(parsed.summary.day_count, 228, '366-groups jaisa duplicate date merge');
  assert.equal(parsed.summary.segment_count, 229);
  assert.deepEqual(parsed.warnings, [], JSON.stringify(parsed.warnings));
  assert.equal(parsed.summary.balance_formula, 'total',
    'online day98 ke baad Cash only lock nahi hoga');
  assert.equal(parsed.summary.opening_balance_paise, opening);
  assert.equal(parsed.summary.balance_matched_days, 228);
  const parsedCashIn = parsed.entries
    .filter((e) => e.mode === 'cash' && e.type === 'in')
    .reduce((sum, e) => sum + e.amount_paise, 0);
  const parsedOnlineOut = parsed.entries
    .filter((e) => e.mode === 'online' && e.type === 'out')
    .reduce((sum, e) => sum + e.amount_paise, 0);
  assert.equal(parsedCashIn, cashIn, 'Cash IN summary se exact');
  assert.equal(parsedOnlineOut, onlineOut, 'ONLINE alone-line entries online hi ginengi');
  assert.equal(parsed.entries.filter((e) => e.note === 'tea').length, 2,
    'legit identical entries preserve');
});

test('ss-v1.12.75 pdf duplicate segment dedupe + absolute negative balance', () => {
  const rsText = (paise) => `₹${(Math.abs(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2 })}`;
  // Opening 0, pehle din cash net negative: Total Balance bina minus ke
  // absolute dikhta hai. Aug 15 segment Aug 16 ke baad exact repeat.
  const days = [
    { label: '14 Aug', inPaise: 0, outPaise: 57000, daily: -57000,
      totalBalance: 57000, entries: [
        { time: '10:00AM', type: 'out', mode: 'cash', amount: 57000, note: 'rent' }] },
    { label: '15 Aug', inPaise: 100000, outPaise: 20000, daily: 80000,
      totalBalance: 23000, entries: [
        { time: '10:00AM', type: 'in', mode: 'cash', amount: 100000, note: 'sale' },
        { time: '12:00PM', type: 'out', mode: 'cash', amount: 10000, note: 'tea' },
        { time: '12:00PM', type: 'out', mode: 'cash', amount: 10000, note: 'tea' }] },
    { label: '16 Aug', inPaise: 50000, outPaise: 0, daily: 50000,
      totalBalance: 23000, entries: [
        { time: '10:00AM', type: 'in', mode: 'online', amount: 50000,
          note: 'upi sale', labelStyle: 'after' }] },
  ];
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['14 Aug 2022 - 16 Aug 2022 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [[rsText(150000), 60, 80], [rsText(77000), 230, 80], [`${rsText(73000)} Cr`, 400, 90]],
    [[`Cash : ${rsText(100000)}`, 60, 120], [`Cash : ${rsText(77000)}`, 230, 120],
      [`Total balance on 13 Aug '22: ${rsText(0)}`, 400, 170]],
    [[`Online : ${rsText(50000)}`, 60, 130], [`Online : ${rsText(0)}`, 230, 130],
      [`Total balance on 16 Aug '22: ${rsText(23000)}`, 400, 170]],
    [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
      ['Daily Balance', 380, 80], ['Total Balance', 490, 80]],
  ];
  const pushDay = (day) => {
    lines.push([[day.label, 30, 50]]);
    lines.push([[rsText(day.inPaise), 170, 70], [rsText(day.outPaise), 280, 70],
      [rsText(day.daily), 390, 70], [rsText(day.totalBalance), 500, 80]]);
    lines.push([[`${day.entries.length} Entries`, 30, 55]]);
    for (const entry of day.entries) {
      lines.push([[entry.time, 30, 55]]);
      const amountLine = [[rsText(entry.amount),
        entry.type === 'in' ? 170 : 280, 60]];
      if (entry.mode === 'online' && entry.labelStyle !== 'after') {
        amountLine.unshift(['ONLINE', 38, 35]);
      }
      lines.push(amountLine);
      if (entry.mode === 'online' && entry.labelStyle === 'after') {
        lines.push([['ONLINE', 38, 35]]);
      }
      lines.push([[entry.note, 30, 80]]);
    }
  };
  days.forEach(pushDay);
  pushDay(days[1]); // Aug 15 exact repeat segment
  const parsed = parseKhatabookStatement([{ width: 596, height: 842,
    items: lines.flatMap((parts, i) => lineItems(30 + i * 16, parts)) }]);
  assert.ok(parsed);
  assert.equal(parsed.summary.day_count, 3);
  assert.equal(parsed.summary.segment_count, 4);
  assert.equal(parsed.entries.length, 5, 'repeat segment duplicate save nahi');
  assert.equal(parsed.entries.filter((e) => e.note === 'tea').length, 2);
  assert.equal(parsed.summary.duplicate_entries_removed, 3);
  assert.equal(parsed.summary.balance_formula, 'cash');
  assert.equal(parsed.summary.opening_balance_paise, 0);
  assert.equal(parsed.summary.balance_matched_days, 3,
    'absolute negative Total Balance bhi match');
  assert.deepEqual(parsed.warnings, [], JSON.stringify(parsed.warnings));
});

test('pdf statement self-adjust: multi-year dates, shifted columns, plain amounts', () => {
  // 2023-2024 do saal ka statement: date header me year nahi, columns
  // +35px shifted, amounts bina ₹ symbol ke. Parser ko khud adjust
  // karna hai — 2024 ki entries 2023 me merge nahi honi chahiye.
  const plain = (paise) => (paise / 100).toFixed(2);
  const special = new Map([
    ['2023-01-02', [{ time: '10:00AM', type: 'out', mode: 'cash',
      amount: 53200, note: 'sep 26 bill clear' }]],
    ['2024-01-01', [{ time: '11:00AM', type: 'in', mode: 'online',
      amount: 100000, note: 'upi' }]],
    ['2024-12-31', [{ time: '12:00PM', type: 'in', mode: 'cash',
      amount: 50000, note: 'sale' }]],
  ]);
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['01 Jan 2023 - 31 Dec 2024 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [['₹1,500.00', 60, 80], ['₹532.00', 230, 80], ['₹968.00 Cr', 400, 90]],
    [['Cash : ₹500.00', 60, 110], ['Cash : ₹532.00', 230, 110],
      ["Total balance on 31 Dec '22: ₹1,000.00", 400, 170]],
    [['Online : ₹1,000.00', 60, 120], ['Online : ₹0.00', 230, 110],
      ["Total balance on 31 Dec '24: ₹968.00", 400, 170]],
    [['Date', 30, 35], ['Total IN', 205, 55], ['Total OUT', 315, 60],
      ['Daily Balance', 415, 80], ['Total Balance', 525, 70]],
  ];
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let runningCash = 100000;
  for (let t = Date.UTC(2023, 0, 1); t <= Date.UTC(2024, 11, 31); t += 86400000) {
    const d = new Date(t);
    const isoDate = d.toISOString().slice(0, 10);
    const dayEntries = special.get(isoDate) || [];
    const inPaise = dayEntries.filter((e) => e.type === 'in')
      .reduce((s, e) => s + e.amount, 0);
    const outPaise = dayEntries.filter((e) => e.type === 'out')
      .reduce((s, e) => s + e.amount, 0);
    runningCash += dayEntries.filter((e) => e.mode === 'cash')
      .reduce((s, e) => s + (e.type === 'in' ? e.amount : -e.amount), 0);
    lines.push([[`${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]}`, 30, 50]]);
    lines.push([[plain(inPaise), 205, 60], [plain(outPaise), 315, 60],
      [plain(Math.abs(inPaise - outPaise)), 425, 60],
      [plain(Math.abs(runningCash)), 525, 70]]);
    lines.push([[`${dayEntries.length} ${dayEntries.length === 1 ? 'Entry' : 'Entries'}`, 30, 55]]);
    for (const entry of dayEntries) {
      lines.push([[entry.time, 30, 55]]);
      const amountLine = [[plain(entry.amount),
        entry.type === 'in' ? 205 : 315, 60]];
      if (entry.mode === 'online') amountLine.unshift(['ONLINE', 38, 35]);
      lines.push(amountLine);
      lines.push([[entry.note, 30, 90]]);
    }
  }
  const parsed = parseKhatabookStatement([{ width: 640, height: 842,
    items: lines.flatMap((parts, i) => lineItems(30 + i * 16, parts)) }]);
  assert.ok(parsed);
  assert.equal(parsed.summary.day_count, 731, 'do saal ke saare din alag');
  assert.deepEqual(parsed.entries.map((e) => [e.date, e.type, e.mode]),
    [['2023-01-02', 'out', 'cash'], ['2024-01-01', 'in', 'online'],
     ['2024-12-31', 'in', 'cash']]);
  assert.equal(parsed.entries[0].note, 'sep 26 bill clear',
    'date-jaisa note day header nahi banta');
  assert.equal(parsed.summary.balance_matched_days, 731);
  assert.deepEqual(parsed.warnings, [], JSON.stringify(parsed.warnings));
});


test('ss-v1.12.78 pdf date resolver: leap day sirf leap year, Safari NaN poison nahi', () => {
  // Phone bug: 29 Feb ka candidate 2023-02-29 banta tha; Safari me
  // Date.parse NaN deta hai aur resolver uske baad poison ho jata tha
  // (672 din, 3813 entries). Ab invalid candidate banta hi nahi.
  assert.equal(pdfValidDate(29, 2, 2023), false);
  assert.equal(pdfValidDate(29, 2, 2024), true);
  const range = [null, '01', 'Jan', '2023', '31', 'Dec', '2024'];
  for (const mode of ['sequential', 'ascending']) {
    const r = makePdfDateResolver(range, mode);
    assert.equal(r.resolve('01', 'Jan'), '2023-01-01', mode);
    assert.equal(r.resolve('28', 'Feb'), '2023-02-28', mode);
    assert.equal(r.resolve('01', 'Mar'), '2023-03-01', mode);
    assert.equal(r.resolve('31', 'Dec'), '2023-12-31', mode);
    assert.equal(r.resolve('01', 'Jan'), '2024-01-01', mode);
    assert.equal(r.resolve('28', 'Feb'), '2024-02-28', mode);
    assert.equal(r.resolve('29', 'Feb'), '2024-02-29', mode + ' leap day');
    assert.equal(r.resolve('01', 'Mar'), '2024-03-01', mode);
    assert.equal(r.resolve('31', 'Dec'), '2024-12-31', mode);
  }
  {
    const r = makePdfDateResolver(range, 'descending');
    assert.equal(r.resolve('31', 'Dec'), '2024-12-31', 'range-end anchor');
    assert.equal(r.resolve('01', 'Mar'), '2024-03-01');
    assert.equal(r.resolve('29', 'Feb'), '2024-02-29', 'leap day');
    assert.equal(r.resolve('28', 'Feb'), '2024-02-28');
    assert.equal(r.resolve('02', 'Jan'), '2024-01-02');
    assert.equal(r.resolve('01', 'Jan'), '2024-01-01');
    assert.equal(r.resolve('31', 'Dec'), '2023-12-31');
    assert.equal(r.resolve('30', 'Dec'), '2023-12-30');
  }
  {
    // Sequential dense descending (har din header) bhi sahi saal rakhta hai.
    const r = makePdfDateResolver(range, 'sequential');
    assert.equal(r.resolve('31', 'Dec'), '2024-12-31');
    assert.equal(r.resolve('30', 'Dec'), '2024-12-30');
    assert.equal(r.resolve('02', 'Jan'), '2024-01-02');
    assert.equal(r.resolve('01', 'Jan'), '2024-01-01');
    assert.equal(r.resolve('31', 'Dec'), '2023-12-31');
    assert.equal(r.resolve('30', 'Dec'), '2023-12-30');
  }
});

test('ss-v1.12.78 pdf descending multi-year leap statement exact', () => {
  // Descending statement (31 Dec 2024 -> 01 Jan 2023), shifted columns:
  // din ulta order, 29 Feb sirf 2024, Total Balance chronological.
  const plain = (paise) => (paise / 100).toFixed(2);
  const special = new Map([
    ['2024-02-29', [{ time: '09:00AM', type: 'out', mode: 'cash',
      amount: 108000, note: 'leap day' }]],
    ['2024-01-01', [{ time: '11:00AM', type: 'in', mode: 'online',
      amount: 100000, note: 'upi' }]],
    ['2023-01-01', [{ time: '12:00PM', type: 'in', mode: 'cash',
      amount: 50000, note: 'sale' }]],
  ]);
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const dayRows = [];
  let runningCash = 100000;
  for (let t = Date.UTC(2023, 0, 1); t <= Date.UTC(2024, 11, 31); t += 86400000) {
    const d = new Date(t);
    const isoDate = d.toISOString().slice(0, 10);
    const dayEntries = special.get(isoDate) || [];
    runningCash += dayEntries.filter((e) => e.mode === 'cash')
      .reduce((sum, e) => sum + (e.type === 'in' ? e.amount : -e.amount), 0);
    dayRows.push({ d, dayEntries, runningCash });
  }
  const lines = [
    [['Test Shop', 60, 70]],
    [['Cashbook Statement', 230, 130]],
    [['01 Jan 2023 - 31 Dec 2024 (Date Range)', 180, 230]],
    [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
    [['₹1,500.00', 60, 80], ['₹1,080.00', 230, 80], ['₹420.00 Cr', 400, 90]],
    [['Cash : ₹500.00', 60, 110], ['Cash : ₹1,080.00', 230, 110],
      ["Total balance on 31 Dec '22: ₹1,000.00", 400, 170]],
    [['Online : ₹1,000.00', 60, 120], ['Online : ₹0.00', 230, 110],
      ["Total balance on 31 Dec '24: ₹420.00", 400, 170]],
    [['Date', 30, 35], ['Total IN', 205, 55], ['Total OUT', 315, 60],
      ['Daily Balance', 415, 80], ['Total Balance', 525, 70]],
  ];
  for (const { d, dayEntries, runningCash: running } of [...dayRows].reverse()) {
    const inPaise = dayEntries.filter((e) => e.type === 'in')
      .reduce((sum, e) => sum + e.amount, 0);
    const outPaise = dayEntries.filter((e) => e.type === 'out')
      .reduce((sum, e) => sum + e.amount, 0);
    lines.push([[`${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]}`, 30, 50]]);
    lines.push([[plain(inPaise), 205, 60], [plain(outPaise), 315, 60],
      [plain(Math.abs(inPaise - outPaise)), 425, 60],
      [plain(Math.abs(running)), 525, 70]]);
    lines.push([[`${dayEntries.length} ${dayEntries.length === 1 ? 'Entry' : 'Entries'}`, 30, 55]]);
    for (const entry of dayEntries) {
      lines.push([[entry.time, 30, 55]]);
      const amountLine = [[plain(entry.amount),
        entry.type === 'in' ? 205 : 315, 60]];
      if (entry.mode === 'online') amountLine.unshift(['ONLINE', 38, 35]);
      lines.push(amountLine);
      lines.push([[entry.note, 30, 90]]);
    }
  }
  const parsed = parseKhatabookStatement([{ width: 640, height: 842,
    items: lines.flatMap((parts, i) => lineItems(30 + i * 16, parts)) }]);
  assert.ok(parsed);
  assert.equal(parsed.summary.day_count, 731, 'descending do saal ke saare din');
  assert.deepEqual(parsed.entries.map((e) => [e.date, e.type, e.mode]),
    [['2023-01-01', 'in', 'cash'], ['2024-01-01', 'in', 'online'],
     ['2024-02-29', 'out', 'cash']]);
  assert.equal(parsed.summary.balance_matched_days, 731);
  assert.deepEqual(parsed.warnings, [], JSON.stringify(parsed.warnings));
});

test('ss-v1.12.79 pdf date-like notes, segment repair, balance discontinuity', () => {
  const rsText = (paise) => `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2 })}`;
  const build = ({ range, summary, days }) => {
    const lines = [
      [['Test Shop', 60, 70]],
      [['Cashbook Statement', 230, 130]],
      [[range, 180, 230]],
      [['Total IN (+)', 60, 70], ['Total OUT (-)', 230, 80], ['Net Balance', 400, 80]],
      [[rsText(summary.totalIn), 60, 80], [rsText(summary.totalOut), 230, 80],
        [`${rsText(Math.abs(summary.totalIn - summary.totalOut))} Cr`, 400, 90]],
      [[`Cash : ${rsText(summary.cashIn)}`, 60, 120],
        [`Cash : ${rsText(summary.cashOut)}`, 230, 120],
        [`Total balance before: ${rsText(summary.opening)}`, 400, 170]],
      [[`Online : ${rsText(summary.onlineIn || 0)}`, 60, 130],
        [`Online : ${rsText(summary.onlineOut || 0)}`, 230, 130],
        [`Total balance after: ${rsText(summary.closing)}`, 400, 170]],
      [['Date', 30, 35], ['Total IN', 170, 55], ['Total OUT', 280, 60],
        ['Daily Balance', 380, 80], ['Total Balance', 490, 80]],
    ];
    for (const day of days) {
      lines.push([[day.label, 30, 50]]);
      lines.push([[rsText(day.totalIn), 170, 70], [rsText(day.totalOut), 280, 70],
        [rsText(day.daily), 390, 70], [rsText(day.totalBalance), 500, 80]]);
      lines.push([[`${day.count} ${day.count === 1 ? 'Entry' : 'Entries'}`, 30, 55]]);
      for (const entry of day.entries) {
        lines.push([[entry.time, 30, 55]]);
        lines.push([[rsText(entry.amount), entry.type === 'in' ? 170 : 280, 60]]);
        for (const note of entry.notes || []) lines.push([[note, 30, 110]]);
      }
    }
    return parseKhatabookStatement([{ width: 596, height: 842,
      items: lines.flatMap((parts, i) => lineItems(30 + i * 16, parts)) }]);
  };

  // Note me date ("may 26 clear", "1 sep 26") day header nahi banti.
  const noted = build({
    range: '19 Sep 2026 - 19 Sep 2026 (Date Range)',
    summary: { totalIn: 17000, totalOut: 10000, cashIn: 17000,
      cashOut: 10000, opening: 100000, closing: 107000 },
    days: [{ label: '19 Sep', totalIn: 17000, totalOut: 10000, daily: 7000,
      totalBalance: 107000, count: 4, entries: [
        { time: '10:00AM', type: 'in', amount: 10000,
          notes: ['sale', 'may 26 clear'] },
        { time: '11:00AM', type: 'in', amount: 7000,
          notes: ['supplier', 'all clear till', '1 sep 26'] },
        { time: '12:00PM', type: 'out', amount: 8000, notes: ['card bill'] },
        { time: '01:00PM', type: 'out', amount: 2000, notes: ['rent'] },
      ] }],
  });
  assert.ok(noted);
  assert.deepEqual(noted.entries.map((e) => e.date),
    Array(4).fill('2026-09-19'), 'date-jaisi notes entries ko din nahi badalti');
  assert.match(noted.entries[0].note, /may 26 clear/);
  assert.match(noted.entries[1].note, /1 sep 26/);
  assert.deepEqual(noted.warnings, [], JSON.stringify(noted.warnings));

  // Segment repair: do alag dinon ka excess ek deficit din me exact fit.
  const repaired = build({
    range: '01 Jan 2026 - 03 Jan 2026 (Date Range)',
    summary: { totalIn: 7000, totalOut: 28000, cashIn: 7000,
      cashOut: 28000, opening: 100000, closing: 79000 },
    days: [
      { label: '01 Jan', totalIn: 0, totalOut: 10000, daily: 10000,
        totalBalance: 90000, count: 1, entries: [
          { time: '10:00AM', type: 'out', amount: 10000, notes: ['tea'] },
          { time: '11:00AM', type: 'in', amount: 7000, notes: ['sale'] },
        ] },
      { label: '02 Jan', totalIn: 0, totalOut: 10000, daily: 10000,
        totalBalance: 80000, count: 1, entries: [
          { time: '10:00AM', type: 'out', amount: 10000, notes: ['rent'] },
          { time: '11:00AM', type: 'out', amount: 8000, notes: ['card'] },
        ] },
      { label: '03 Jan', totalIn: 7000, totalOut: 8000, daily: 1000,
        totalBalance: 79000, count: 2, entries: [] },
    ],
  });
  assert.ok(repaired);
  assert.equal(repaired.summary.transferred_entries, 2);
  assert.deepEqual(repaired.entries.map((e) => [e.date, e.note]),
    [['2026-01-01', 'tea'], ['2026-01-02', 'rent'],
     ['2026-01-03', 'sale'], ['2026-01-03', 'card']]);
  assert.deepEqual(repaired.warnings, [], JSON.stringify(repaired.warnings));

  // Balance offset discontinuity: totals exact, sirf ek note, import allowed.
  const jump = build({
    range: '01 Jan 2026 - 03 Jan 2026 (Date Range)',
    summary: { totalIn: 30000, totalOut: 0, cashIn: 30000, cashOut: 0,
      opening: 100000, closing: 180000 },
    days: [110000, 120000, 180000].map((totalBalance, i) => ({
      label: `0${i + 1} Jan`, totalIn: 10000, totalOut: 0, daily: 10000,
      totalBalance, count: 1,
      entries: [{ time: '10:00AM', type: 'in', amount: 10000, notes: ['sale'] }],
    })),
  });
  assert.ok(jump);
  assert.equal(jump.summary.totals_exact, true);
  assert.equal(jump.summary.balance_offset_discontinuity, true);
  assert.equal(jump.warnings.length, 1, JSON.stringify(jump.warnings));
  assert.match(jump.warnings[0], /changes offset.*import is allowed/);
  return (async () => {
    const csv = ['Date,Time,Type,Note,Amount,Payment mode',
      ...jump.entries.map((e) => `${e.date},${e.time},IN,sale,100.00,Cash`),
    ].join('\n');
    const preview = await call('/api/import/cashbook-csv/preview', {
      method: 'POST', cookie: A.cookie,
      body: { file_name: 'statement.pdf', source: 'pdf', csv_text: csv,
        pdf_summary: jump.summary,
        target: { mode: 'new', name: 'Jump Book', opening_balance_paise: 100000 } },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.equal(preview.data.preview.pdf_check.ok, true,
      JSON.stringify(preview.data.preview.pdf_check));
    assert.equal(preview.data.preview.can_save, true,
      'discontinuity par bhi totals exact hon to import allowed');
  })();
});
