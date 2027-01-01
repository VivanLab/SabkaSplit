import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, B, C, bookId, idB;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, res, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
const today = new Date().toISOString().slice(0, 10);
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'Owner Cash', email: 'cash-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'Staff Cash', email: 'cash-b@test.in', password: 'password123' } });
  C = await call('/api/signup', { method: 'POST', body: { name: 'Outsider Cash', email: 'cash-c@test.in', password: 'password123' } });
  const meB = await call('/api/me', { cookie: B.cookie });
  idB = meB.data.user.id;
  const created = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Hospital Counter', opening_balance_paise: 100000, friend_ids: [idB] } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  bookId = created.data.cashbook.id;
});

test('cashbook: opening + IN/OUT cash/online balances, today, split home untouched', async () => {
  const inn = await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: B.cookie,
    body: { type: 'in', amount_paise: 85800, mode: 'cash', note: 'OPD fees', entry_date: today, client_uuid: 'cash-uuid-1' } });
  assert.equal(inn.status, 201, JSON.stringify(inn.data));
  const dup = await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: B.cookie,
    body: { type: 'in', amount_paise: 85800, mode: 'cash', note: 'OPD fees', entry_date: today, client_uuid: 'cash-uuid-1' } });
  assert.equal(dup.data.deduped, true, 'offline retry duplicate nahi');
  await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'out', amount_paise: 55500, mode: 'cash', note: 'Medicine', entry_date: today } });
  await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'in', amount_paise: 20000, mode: 'online', note: 'UPI fees', entry_date: today } });
  const detail = await call(`/api/cashbooks/${bookId}?today=${today}`, { cookie: A.cookie });
  assert.equal(detail.data.summary.cash_in_hand_paise, 100000 + 85800 - 55500);
  assert.equal(detail.data.summary.net_balance_paise, 100000 + 85800 + 20000 - 55500);
  assert.equal(detail.data.summary.online_balance_paise, 20000);
  assert.equal(detail.data.summary.today_balance_paise, 85800 + 20000 - 55500);
  assert.equal(detail.data.summary.today_cash_in_paise, 85800);
  assert.equal(detail.data.summary.today_cash_out_paise, 55500);
  assert.equal(detail.data.summary.today_online_in_paise, 20000);
  assert.equal(detail.data.summary.today_online_out_paise, 0);
  assert.equal(detail.data.summary.running_balance_paise, detail.data.summary.net_balance_paise);
  assert.equal(detail.data.summary.today_entry_count, 3);
  assert.equal(detail.data.entries.length, 3);
  const books = await call(`/api/cashbooks?today=${today}`, { cookie: B.cookie });
  assert.equal(books.data.cashbooks[0].cash_in_hand_paise, 130300);
  const lists = await call('/api/lists', { cookie: A.cookie });
  assert.ok(!lists.data.lists.some((l) => l.id === bookId), 'cash book split home me nahi');
  const activity = await call('/api/activity', { cookie: A.cookie });
  assert.ok(!activity.data.rows.some((r) => r.list_id === bookId), 'cash book Activity me nahi');
});

test('cashbook: member-only, search, edit, delete, split entry blocked', async () => {
  assert.equal((await call(`/api/cashbooks/${bookId}`, { cookie: C.cookie })).status, 403);
  assert.equal((await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: C.cookie,
    body: { type: 'in', amount_paise: 100, entry_date: today } })).status, 403);
  const search = await call(`/api/cashbooks/${bookId}?q=medicine`, { cookie: A.cookie });
  assert.equal(search.data.entries.length, 1);
  const entry = search.data.entries[0];
  const edited = await call(`/api/cashbooks/${bookId}/entries/${entry.id}`, { method: 'PATCH', cookie: B.cookie,
    body: { type: 'out', amount_paise: 60000, mode: 'online', note: 'Medicine bill', entry_date: today } });
  assert.equal(edited.data.entry.amount_paise, 60000);
  const splitBlocked = await call(`/api/lists/${bookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'expense', description: 'x', amount_paise: 100, payer_id: 'x', entry_date: today, split_type: 'equal', splits: [] } });
  assert.equal(splitBlocked.status, 400);
  const del = await call(`/api/cashbooks/${bookId}/entries/${entry.id}`, { method: 'DELETE', cookie: A.cookie, body: {} });
  assert.equal(del.data.deleted, true);
  const detail = await call(`/api/cashbooks/${bookId}?today=${today}`, { cookie: A.cookie });
  assert.equal(detail.data.summary.total_out_paise, 0);
});

test('cashbook: report daywise + PDF + chat blocked + export', async () => {
  const report = await call(`/api/cashbooks/${bookId}/report?from=${today}&to=${today}`, { cookie: A.cookie });
  assert.equal(report.data.report.total_in_paise, 105800);
  assert.equal(report.data.report.net_balance_paise, 105800);
  assert.equal(report.data.report.days[0].running_balance_paise, 205800);
  assert.equal(report.data.report.cash_in_paise, 85800, 'report range Cash IN breakdown');
  assert.equal(report.data.report.online_in_paise, 20000, 'report range Online IN breakdown');
  assert.equal(report.data.report.cash_out_paise, 0);
  assert.equal(report.data.report.online_out_paise, 0);
  assert.equal(report.data.report.opening_cash_paise, 100000, 'opening balance cash');
  assert.equal(report.data.report.opening_online_paise, 0);
  assert.equal(report.data.report.cash_in_hand_paise, 185800, 'closing cash in hand');
  assert.equal(report.data.report.online_balance_paise, 20000, 'closing online balance');
  assert.equal(report.data.report.running_balance_paise, 205800, 'running = closing');
  assert.equal(report.data.report.closing_balance_paise, 205800);
  assert.equal(report.data.report.entry_count, 2);
  assert.equal((await call(`/api/cashbooks/${bookId}/report?from=${today}&to=${today}`,
    { cookie: C.cookie })).status, 403, 'non-member report blocked');
  const detail = await call(`/api/cashbooks/${bookId}`, { cookie: A.cookie });
  const entry = detail.data.entries[0];
  const shared = await call(`/api/cashbooks/${bookId}/entries/${entry.id}/share-chat`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(shared.status, 403, JSON.stringify(shared.data));
  assert.match(shared.data.error, /Chat is not available/);
  const chatBlocked = await call(`/api/lists/${bookId}/messages`, { cookie: A.cookie });
  assert.equal(chatBlocked.status, 403);
  assert.equal(detail.data.chat, undefined);
  const books = await call('/api/cashbooks', { cookie: A.cookie });
  assert.equal(books.data.cashbooks[0].chat_unread_count, undefined);
  const exp = await call('/api/me/export.json', { cookie: A.cookie });
  assert.equal(exp.data.cashbooks.length, 1);
  assert.equal(exp.data.cashbooks[0].entries.length, 2);
  const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8'), ctx);
  const bytes = ctx.TKPDF.buildCashbookPdfBytes({
    book: { name: 'Hospital Counter' }, report: report.data.report, generatedAt: new Date(),
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /Cashbook Statement/);
  assert.match(text, /Rs\. 1,058\.00/);
  assert.equal(ctx.TKPDF.cashbookPdfFilename('Hospital Counter', '2026-12-01', '2026-12-29'),
    'Cashbook-Detailed-01.12.2026-29.12.2026.pdf');
});

test('cashbook day sheet: equation, Cash/Online breakdown, running as-of, empty + member-only', async () => {
  const day = await call(`/api/cashbooks/${bookId}/day?date=${today}`, { cookie: B.cookie });
  assert.equal(day.status, 200, JSON.stringify(day.data));
  assert.equal(day.data.day.total_in_paise, 105800);
  assert.equal(day.data.day.total_out_paise, 0);
  assert.equal(day.data.day.net_balance_paise, day.data.day.total_in_paise - day.data.day.total_out_paise);
  assert.equal(day.data.day.cash_in_paise, 85800);
  assert.equal(day.data.day.online_in_paise, 20000);
  assert.equal(day.data.day.cash_out_paise, 0);
  assert.equal(day.data.day.online_out_paise, 0);
  assert.equal(day.data.day.cash_in_hand_paise, 100000 + 85800, 'opening cash + cash net');
  assert.equal(day.data.day.online_balance_paise, 20000);
  assert.equal(day.data.day.running_balance_paise,
    day.data.day.cash_in_hand_paise + day.data.day.online_balance_paise);
  assert.equal(day.data.day.entry_count, 2);
  const empty = await call(`/api/cashbooks/${bookId}/day?date=2000-01-01`, { cookie: A.cookie });
  assert.equal(empty.data.day.total_in_paise, 0);
  assert.equal(empty.data.day.entry_count, 0, 'empty day sheet zeros');
  assert.equal(empty.data.day.running_balance_paise, 100000, 'running as-of empty day = opening only');
  assert.equal((await call(`/api/cashbooks/${bookId}/day?date=${today}`, { cookie: C.cookie })).status, 403,
    'non-member day detail blocked');
  assert.equal((await call(`/api/cashbooks/${bookId}/day?date=nope`, { cookie: A.cookie })).status, 400);
});

test('cashbook: owner settings/delete guard, invite join kind', async () => {
  const denied = await call(`/api/cashbooks/${bookId}`, { method: 'PATCH', cookie: B.cookie,
    body: { name: 'Hacked', opening_balance_paise: 0 } });
  assert.equal(denied.status, 403);
  const detail = await call(`/api/cashbooks/${bookId}`, { cookie: A.cookie });
  const joined = await call(`/api/join/${detail.data.cashbook.invite_token}`,
    { method: 'POST', cookie: C.cookie, body: {} });
  assert.equal(joined.data.list.kind, 'cashbook');
  const wrong = await call(`/api/cashbooks/${bookId}`, { method: 'DELETE', cookie: A.cookie,
    body: { confirm_name: 'wrong' } });
  assert.equal(wrong.status, 400);
});

test('cash amount readonly calculator-only, note normal keyboard', () => {
  const app = readAppSource();
  assert.ok(app.includes('id="cash-amount"') && app.includes('inputmode="none" readonly'));
  assert.ok(!app.includes('id="cash-note" placeholder="Item name, bill no., quantity…" maxlength="300" readonly'));
});
test('footer Splits/Safe Chat/Cashbook/Settings, Activity in Settings, default home, branding', () => {
  const app = readAppSource();
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../public/route.js', import.meta.url), 'utf8');
  assert.match(app, /navItem\('lists', 'Splits'/);
  assert.match(app, /navItem\('cashbook', 'Cashbook'/);
  assert.match(app, /navItem\('account', 'Settings'\)/);
  assert.doesNotMatch(app, /navItem\('activity', 'Activity'\)/);
  assert.match(app, /id="goto-activity"/);
  assert.match(app, /data-default-home="cashbook"/);
  assert.match(app, /tk-default-home:/);
  assert.match(app, /Plus a daily Cashbook/);
  assert.match(index, /Split Bills UPI \+ Cashbook/);
  assert.match(route, /'cashbook'/);
  assert.match(app, /Cash OUT/); assert.match(app, /Cash IN/);
  assert.match(app, /kind: 'cashbook'/, 'offline queue branch');
});

test('cashbook clean page: blue header, count search, light summary, menu + fixed OUT/IN, one Payments row', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.ok(!app.includes('class="cash-actions"'), 'top Members/Invite/Chat/Reports row gone');
  assert.match(app, /cash-blue-head/);
  assert.match(app, /Search \$\{entryCount\}/);
  assert.match(app, /cash-summary-strip/);
  assert.match(app, /id="cash-summary-toggle"/);
  assert.match(app, /Running Balance/); assert.match(app, /Online Balance/);
  assert.match(app, /IN Details/); assert.match(app, /OUT Details/);
  assert.ok(!app.includes('cash-summary-details'), 'plain expanded grid replaced by sheet');
  assert.match(app, /Hello! Let's make today's entries/);
  assert.match(css, /\.cash-summary-strip/);
  assert.match(app, /class="cash-menu-list"/);
  for (const id of ['cash-members','cash-invite','cash-refresh'])
    assert.ok(app.includes(`id="${id}"`), id + ' in menu');
  assert.match(css, /\.cash-inout-bar\{position:fixed/);
  assert.equal((app.match(/id="goto-payments"/g) || []).length, 1);
  assert.ok(!app.includes("row('payments'"), 'duplicate Payments row gone');
});

test('cashbook header dropdown: tab opens last book, switch sheet checkmark + create', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(app, /tk-last-cashbook:/, 'last book per account/device persisted');
  assert.match(app, /rememberCashbook\(detail\.cashbook\.id\)/, 'open book remembered');
  assert.match(app, /defaultCashbook\(cashbooks\)/, 'last/default book auto-open');
  assert.match(app, /id="cash-book-switch"/, 'header book name is dropdown');
  assert.match(app, /function openCashbookSwitcher/);
  assert.match(app, /data-switch-cashbook=/);
  assert.match(app, /aria-selected=/);
  assert.match(app, /cash-switch-check/);
  assert.match(app, /\+ Create New Cashbook/);
  assert.ok(!app.includes('data-open-cashbook'), 'books list page gone');
  assert.ok(!app.includes('id="cash-back"'), 'back to list gone');
  assert.match(css, /\.cash-switch-row\.on/);
  assert.match(css, /\.cash-switch-create/);
});

test('cashbook report clean reference: auto month, totals strip, day tap, download', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(app, /cashMonthStart/, 'current month default');
  assert.match(app, /ensureCashReportLoaded\(\)/, 'report auto-loads on open');
  assert.match(app, /class="cash-report-range"/, 'blue header date range bar');
  assert.match(app, /id="cash-report-filter"/, 'filter button');
  assert.match(app, /data-cash-report-preset=/, 'date presets');
  assert.match(app, /Total In/); assert.match(app, /Total Out/); assert.match(app, /Net Balance/);
  assert.match(app, /cash-report-totals/);
  assert.match(app, /cashReportDayRows/, 'every date row in range');
  assert.match(app, /data-cash-report-day=/, 'day row tap target');
  assert.doesNotMatch(app, /openCashDaySheet\(el\.dataset\.cashReportDay\)/, 'report day tap par sheet nahi');
  assert.match(app, /openCashReportDay\(el\.dataset\.cashReportDay\)/, 'report day tap alag day page kholta hai');
  assert.match(app, /openCashReportDay\(date\)/, 'sheet View entries day page kholta hai');
  assert.match(app, /id="cash-date-filter-clear"/, 'show all entries again');
  assert.match(app, /Download report/, 'download button');
  assert.match(css, /\.cash-report-download-bar\{position:fixed/);
  assert.match(app, /id="cash-open-entries"/, 'entries half of report bottom bar');
  assert.match(app, /on\('cash-open-entries'/, 'entries opens cashbook main page');
  assert.match(css, /\.cash-report-download-bar\{display:grid;grid-template-columns:1fr 1fr/, 'entries/download equal halves');
  assert.ok(!app.includes('id="cash-reports"'), 'duplicate entries menu row gone');
  assert.match(css, /\.cash-report-day\{/);
  assert.ok(!app.includes('id="cash-report-show"'), 'old Show report button gone');
  assert.ok(!app.includes('cash-report-card'), 'old report card gone');
});

test('cash entry sheet fits one viewport, beautiful Save, all controls visible', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(app, /cash-entry-sheet/);
  assert.match(app, /class="cash-save-btn \$\{isIn \? 'in' : 'out'\}" id="cash-save"/);
  assert.match(app, />Save<\/button>/);
  assert.ok(!app.includes('class="savepill" id="cash-save"'), 'unstyled Save class gone');
  assert.match(app, /class="cash-amount-row"/);
  assert.match(app, /class="cash-entry-meta"/);
  for (const id of ['cash-amount','cash-note','cash-date-btn','cash-photo-row','cash-save'])
    assert.ok(app.includes(`id="${id}"`), id + ' present');
  assert.match(css, /\.sheet \.panel:has\(> \.cash-entry-sheet\)\{height:100dvh;max-height:100dvh[^}]*border-radius:0/);
  assert.match(css, /\.cash-entry-sheet\{height:100%;min-height:0;display:flex;flex-direction:column/);
  assert.match(css, /\.cash-entry-sheet \.cash-calc\{flex:none;height:min\(38dvh,330px\);[^}]*grid-template-rows:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(css, /\.cash-entry-sheet \.cash-save-btn\.in\{background:#07883D\}/);
  assert.match(css, /@media \(max-height:700px\)/);
});

test('cash calculator only on amount: note/date focus hides it, amount tap shows it', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(app, /let calcOpen = true/, 'calculator open by default for amount entry');
  assert.match(app, /\$\{calcOpen \? '' : ' calc-hidden'\}/, 'hidden state survives redraw');
  assert.match(app, /class="cash-calc" aria-label="Calculator" \$\{calcOpen \? '' : 'hidden'\}/);
  assert.match(app, /amountEl\.addEventListener\('pointerdown', \(\) => setCalcOpen\(true\)\)/, 'amount tap shows calculator');
  assert.match(app, /amountEl\.addEventListener\('focus', \(\) => setCalcOpen\(true\)\)/);
  assert.match(app, /getElementById\('cash-note'\)\?\.addEventListener\('focus', \(\) => setCalcOpen\(false\)\)/, 'note focus hides calculator, keyboard opens');
  assert.match(app, /getElementById\('cash-date-btn'\)\?\.addEventListener\('click'/);
  assert.match(app, /classList\.toggle\('calc-hidden', !open\)/, 'toggle without redraw, keyboard stays');
  assert.match(css, /\.cash-entry-sheet\.calc-hidden \.cash-calc\{display:none\}/);
  assert.match(app, /id="cash-amount"[^>]*inputmode="none" readonly/, 'amount still calculator-only, no phone keyboard');
});

test('cashbook chat UI/share/unread removed, split chat untouched, report compact', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.ok(!app.includes('id="cash-chat"'));
  assert.ok(!app.includes('id="cash-share-chat"'));
  assert.ok(!app.includes('cashbookUnread'));
  assert.match(app, /navItem\('cashbook', 'Cashbook'\)/);
  assert.match(app, /id="chat-btn"/, 'split list chat remains');
  assert.match(app, /cashReportDayRows/, 'empty report days kept');
  assert.match(app, /is-empty/);
  assert.match(css, /\.cash-report-day\.is-empty/);
  assert.match(css, /wrap:has\(>\.stickyhead\.cash-sticky\)\{overscroll-behavior:none\}/);
  assert.match(css, /\.stickyhead\.cash-sticky\{position:sticky;top:-1px;margin-top:-1px/);
  assert.match(css, /bottom:calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
});

test('cashbook bottom Reports left third + OUT/IN, compact page', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.ok(app.indexOf('id="cash-open-reports"') < app.indexOf('id="cash-add-out"'));
  assert.ok(app.indexOf('id="cash-add-out"') < app.indexOf('id="cash-add-in"'));
  assert.match(app, /on\('cash-open-reports'/);
  assert.match(css, /\.cash-inout-bar\{grid-template-columns:1fr 1fr 1fr/);
  assert.match(css, /\.cash-summary-item b\{font-size:15\.5px;font-weight:600/);
  assert.match(css, /\.cash-entry-note\{color:#075DB8;font-size:13\.5px;font-weight:400/);
});

test('cashbook report reference neat-clean typography', () => {
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(css, /\.cash-report-total b\{font-size:16px;font-weight:500/);
  assert.match(css, /\.cash-report-total small\{color:#666;font-size:12px;font-weight:400\}/);
  assert.match(css, /\.cash-report-day\{min-height:44px;padding:7px 10px;[^}]*border-radius:7px;box-shadow:none/, 'report day rows compact, still tappable');
  assert.match(css, /\.cash-report-day b\{font-size:14px;font-weight:500/);
  assert.match(css, /\.cash-report-download\{min-height:56px;border:1\.5px solid #1B78D6;[^}]*font-weight:500;box-shadow:none\}/);
});

test('cashbook main+entry reference neat: totals, OUT pink/IN columns, full-page entry', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(app, /Today's Entries/);
  assert.match(app, /Total OUT/); assert.match(app, /Total IN/);
  assert.match(app, /cash-entry-time/);
  assert.match(app, /class="cash-entry-out"/);
  assert.match(app, /class="cash-entry-in"/);
  assert.match(css, /\.cash-entry-out\{[^}]*background:#FFF5F5/);
  assert.match(css, /\.stickyhead\.cash-sticky \.cash-title\{font-size:20px;font-weight:500/);
  assert.match(app, /entry of \$\{rs\(amountPaise\)\}/);
  assert.match(app, /Select a payment mode/);
  assert.match(app, /Attach bills/);
  assert.ok(app.indexOf('id="cash-save"') < app.indexOf('class="cash-calc"'), 'Save above calculator');
  assert.match(css, /\.cash-entry-sheet \.cash-save-btn\{flex:none;width:100%;min-height:58px/);
});

test('cashbook header/search smaller, filter inside viewport, compact footer actions', () => {
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  assert.match(css, /\.stickyhead\.cash-sticky \.cash-blue-head\{margin:0;/);
  assert.match(css, /\.stickyhead\.cash-sticky \.cash-title\{font-size:16px;font-weight:500;line-height:1\.15\}/);
  assert.match(css, /\.cash-search-main\{margin:6px 12px 0;min-height:38px/);
  assert.match(css, /\.cash-report-range\{margin:0;padding:0 12px 8px;gap:6px/);
  assert.match(css, /\.cash-report-filter\{width:38px/);
  assert.match(css, /\.cash-inout-bar button\{min-height:40px;padding:6px 4px;font-size:13\.5px;border-radius:10px\}/);
  assert.match(css, /\.cash-report-entries,\.cash-report-download\{min-height:40px;padding:6px 4px;font-size:13\.5px;border-radius:10px\}/);
});

test('cashbook lines compact: report days + main entries thin, amounts wrap not cut', () => {
  const css = readFileSync(new URL('../public/style-6.css', import.meta.url), 'utf8');
  // Report: thin day rows, small gaps, empty days still rendered (is-empty).
  assert.match(css, /\.cash-report-days\{gap:4px;padding-top:6px\}/);
  assert.match(css, /\.cash-report-day\{min-height:44px;padding:7px 10px/);
  assert.match(css, /\.cash-report-cols\{margin:0;padding:6px 12px\}/);
  assert.match(css, /\.cash-report-day\.is-empty/);
  // Main: summary/dayhead/entry rows compact; long note + amounts wrap.
  assert.match(css, /\.cash-summary-strip\{background:#EEF6FF;border-radius:10px;padding:8px 8px 8px 11px;margin:1px 0 6px/);
  assert.match(css, /\.cash-dayhead\{[^}]*margin:10px 2px 6px/);
  assert.match(css, /\.cash-entries\{display:flex;flex-direction:column;gap:5px/);
  assert.match(css, /\.cash-entry\{[^}]*min-height:54px/);
  assert.match(css, /\.cash-entry-main\{[^}]*padding:6px 10px;line-height:1\.18\}/);
  assert.match(css, /\.cash-entry-note\{[^}]*overflow-wrap:anywhere\}/);
  assert.match(css, /\.cash-entry-out\{[^}]*padding:6px 10px;[^}]*background:#FFF5F5[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.cash-entry-in\{[^}]*padding:6px 10px;[^}]*overflow-wrap:anywhere/);
  // Headers compact too: blue bar, search (16px input), date bar/filter.
  assert.match(css, /\.stickyhead\.cash-sticky\{margin-inline:-12px;padding-bottom:6px\}/);
  assert.match(css, /\.cash-blue-head\{margin:0;padding:calc\(6px \+ env\(safe-area-inset-top\)\) 12px 7px\}/);
  assert.match(css, /\.cash-book-switch\{gap:6px;padding:0;min-height:36px\}/);
  assert.match(css, /\.cash-head-ic\{width:22px;height:22px/);
  assert.match(css, /\.cash-switch-chev\{font-size:16px\}/);
  assert.match(css, /\.cash-menu-btn\{width:32px;height:32px\}/);
  assert.match(css, /\.cash-search-main input\{font-size:16px;padding:7px 0\}/, 'search input stays 16px, no iPhone zoom');
  assert.match(css, /\.cash-report-date\{padding:7px 2px;gap:3px\}/);
  assert.match(css, /\.cash-report-date b\{font-size:12\.5px\}/);
  assert.match(css, /\.cash-report-filter svg\{width:19px;height:19px\}/);
  // Bottom buttons lighter + compact: soft tints, thin borders, 40px.
  assert.match(css, /\.cash-out-btn\{background:color-mix\(in srgb,var\(--red\) 10%,var\(--card\)\);color:var\(--red\);border:1px solid/);
  assert.match(css, /\.cash-in-btn\{background:color-mix\(in srgb,var\(--green\) 10%,var\(--card\)\);color:var\(--green\);border:1px solid/);
  assert.match(css, /\.cash-reports-btn\{background:var\(--brand-soft\);color:var\(--brand-dark\);border:1px solid var\(--brand\)/);
  assert.match(css, /\.cash-report-entries\{border:1px solid var\(--brand\);background:var\(--brand-soft\);color:var\(--brand-dark\)/);
  assert.match(css, /\.cash-inout-spacer\{height:52px\}/);
  assert.match(css, /\.cash-report-download-spacer\{height:70px\}/);
  // Bottom bars unchanged in function by compaction.
  assert.match(css, /\.cash-inout-bar button\{min-height:40px;padding:6px 4px;font-size:13\.5px;border-radius:10px\}/);
  assert.match(css, /\.cash-report-entries,\.cash-report-download\{min-height:40px;padding:6px 4px;font-size:13\.5px;border-radius:10px\}/);
});

test('cashbook speed: page-wise entries, server search/date, report aggregates', async () => {
  const me = await call('/api/me', { cookie: A.cookie });
  const stmt = env.db.prepare(`INSERT INTO cash_entries
    (id,list_id,type,amount_paise,mode,note,entry_date,created_by,client_uuid,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,NULL,?,?)`);
  for (let i = 0; i < 130; i++) {
    stmt.run('bulk-' + i, bookId, i % 2 ? 'out' : 'in', 1000 + i, 'cash',
      i === 129 ? 'Needle supplier' : 'Bulk entry ' + i, today, me.data.user.id, 1000000 + i, 1000000 + i);
  }
  const page1 = await call(`/api/cashbooks/${bookId}?today=${today}&limit=60`, { cookie: A.cookie });
  assert.equal(page1.data.entries.length, 60, 'first page only, poori book nahi');
  assert.equal(page1.data.has_more, true);
  assert.ok(page1.data.next_cursor);
  assert.ok(page1.data.summary.entry_count >= 132, 'summary SQL se full count');
  assert.ok(page1.data.day_totals[today].entry_count >= 132, 'day total full day ka, page ka nahi');
  const page2 = await call(`/api/cashbooks/${bookId}?today=${today}&limit=60&cursor=${encodeURIComponent(page1.data.next_cursor)}`, { cookie: A.cookie });
  assert.equal(page2.data.entries.length, 60);
  assert.ok(!page2.data.entries.some((e) => page1.data.entries.some((x) => x.id === e.id)), 'pages overlap nahi');
  const search = await call(`/api/cashbooks/${bookId}?q=needle`, { cookie: A.cookie });
  assert.equal(search.data.entries.length, 1, 'server search');
  assert.equal(search.data.entries[0].note, 'Needle supplier');
  const byDate = await call(`/api/cashbooks/${bookId}?date=2000-01-01`, { cookie: A.cookie });
  assert.equal(byDate.data.entries.length, 0, 'server date filter');
  const report = await call(`/api/cashbooks/${bookId}/report?from=${today}&to=${today}`, { cookie: A.cookie });
  assert.equal(report.data.report.entries.length, 0, 'report UI payload me entries nahi');
  assert.ok(report.data.report.entry_count >= 132);
  const pdfReport = await call(`/api/cashbooks/${bookId}/report?from=${today}&to=${today}&entries=1`, { cookie: A.cookie });
  assert.ok(pdfReport.data.report.entries.length >= 132, 'PDF ke liye entries on demand');
  const app = readAppSource();
  assert.match(app, /cash-load-more/, 'Load more button');
  assert.match(app, /limit: '60'/, 'client page size');
  assert.match(app, /cashSearchTimer/, 'search debounce');
  assert.match(app, /api\\\/cashbooks/, 'cashbook GET cacheable');
});

test('cashbook font smaller + line height lower (ss-v1.12.78 local)', () => {
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  // Main: entry rows 54px -> 46px, tighter gaps/padding, smaller fonts.
  assert.match(css, /body \.cash-entries\{gap:3px\}/);
  assert.match(css, /body \.cash-entry\{min-height:46px\}/);
  assert.match(css, /body \.cash-entry-main\{padding:4px 8px;line-height:1\.12;gap:0\}/);
  assert.match(css, /body \.cash-entry-time\{[^}]*font-size:10\.5px;line-height:1\.12\}/);
  assert.match(css, /body \.cash-entry-note\{font-size:12\.5px;line-height:1\.15\}/);
  assert.match(css, /body \.cash-entry-meta\{[^}]*font-size:10\.5px;line-height:1\.12\}/);
  assert.match(css, /body \.cash-entry-out,body \.cash-entry-in\{padding:4px 8px;font-size:13px;line-height:1\.1\}/);
  // Summary strip + day header smaller.
  assert.match(css, /body \.cash-summary-item b\{font-size:14px;line-height:1\.12\}/);
  assert.match(css, /body \.cash-summary-item small\{font-size:11\.5px;line-height:1\.15\}/);
  assert.match(css, /body \.cash-day-label b\{font-size:13px;line-height:1\.12\}/);
  assert.match(css, /body \.cash-day-total b\{font-size:13px;line-height:1\.12\}/);
  // Report: day rows 44px -> 38px, totals/columns smaller, empty days kept.
  assert.match(css, /body \.cash-report-days\{gap:3px;padding-top:4px\}/);
  assert.match(css, /body \.cash-report-day\{min-height:38px;padding:4px 9px\}/);
  assert.match(css, /body \.cash-report-day b\{font-size:13px;line-height:1\.1\}/);
  assert.match(css, /body \.cash-report-day-date\{font-size:12\.5px;line-height:1\.1\}/);
  assert.match(css, /body \.cash-report-total b\{font-size:14\.5px;line-height:1\.1\}/);
  assert.match(css, /body \.cash-report-cols\{padding:4px 10px;font-size:11px;line-height:1\.15\}/);
  // Search placeholder smaller; input itself stays 16px in style-6.
  assert.match(css, /cash-search-main input::placeholder\{font-size:12\.5px\}/);
});

test('cashbook reference dropdown sheet: main today + report range, pending merge, compact CSS', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  assert.match(app, /on\('cash-summary-toggle', \(\) => openCashDaySheet\(cashToday\(\)\)\)/,
    'main chevron opens today sheet');
  assert.match(app, /function drawCashDaySheet/);
  assert.match(app, /cash-day-equation/);
  assert.match(app, /IN Details/); assert.match(app, /OUT Details/);
  assert.match(app, /Total Running Balance/);
  assert.match(app, /Current total/, 'main running labelled current');
  assert.match(app, /As of/, 'report running labelled as-of date');
  assert.match(app, /cashDayWithPending/, 'offline pending merged into sheet');
  assert.match(app, /e\.entry_date <= out\.date/, 'pending after selected date excluded from running');
  assert.match(app, /No entries on this date/, 'empty day state in sheet');
  assert.match(app, /id="cash-day-entries"/, 'entries access kept');
  assert.match(app, /cashDaySheetToken/, 'late fetch cannot reopen closed sheet');
  assert.match(css, /body \.cash-day-sheet\{font-size:13px;line-height:1\.15/);
  assert.match(css, /body \.cash-day-equation\{display:grid;grid-template-columns:minmax\(0,1fr\) 16px/);
  assert.match(css, /body \.cash-day-eq b\{[^}]*font-variant-numeric:tabular-nums;overflow-wrap:anywhere\}/);
  assert.match(css, /body \.cash-day-mode\{display:flex;align-items:center;gap:6px;min-height:38px/);
  assert.match(css, /html\[data-theme="dark"\] body \.cash-day-eq\.in/);
});

test('cashbook report presets: year ranges, boundaries, selected compact sheet, long PDF', async () => {
  const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/cashbook.js', import.meta.url), 'utf8')
    + '\n;globalThis.__cashReportPresets = cashReportPresets;', ctx);
  const presets = (today) => JSON.parse(JSON.stringify(ctx.__cashReportPresets(today)))
    .map(({ label, from, to }) => [label, from, to]);
  assert.deepEqual(presets('2026-12-31'), [
    ['Today', '2026-12-31', '2026-12-31'],
    ['Last 7 days', '2026-12-25', '2026-12-31'],
    ['This month', '2026-12-01', '2026-12-31'],
    ['Last month', '2026-11-01', '2026-11-30'],
    ['This year till today', '2026-01-01', '2026-12-31'],
    ['Last year', '2025-01-01', '2025-12-31'],
    ['Last 2 years', '2024-01-01', '2025-12-31'],
  ]);
  assert.deepEqual(presets('2027-01-01').slice(1), [
    ['Last 7 days', '2026-12-26', '2027-01-01'],
    ['This month', '2027-01-01', '2027-01-01'],
    ['Last month', '2026-12-01', '2026-12-31'],
    ['This year till today', '2027-01-01', '2027-01-01'],
    ['Last year', '2026-01-01', '2026-12-31'],
    ['Last 2 years', '2025-01-01', '2026-12-31'],
  ], 'Jan 1 boundary');
  assert.deepEqual(presets('2024-02-29').slice(1, 5), [
    ['Last 7 days', '2024-02-23', '2024-02-29'],
    ['This month', '2024-02-01', '2024-02-29'],
    ['Last month', '2024-01-01', '2024-01-31'],
    ['This year till today', '2024-01-01', '2024-02-29'],
  ], 'leap day boundary');
  assert.deepEqual(presets('2025-03-01').slice(1, 4), [
    ['Last 7 days', '2025-02-23', '2025-03-01'],
    ['This month', '2025-03-01', '2025-03-01'],
    ['Last month', '2025-02-01', '2025-02-28'],
  ], 'non-leap February boundary');

  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  assert.match(app, /cash-report-presets/, 'compact preset sheet');
  assert.match(app, /aria-current="true"/, 'selected preset state');
  assert.match(app, /cashReportDayLabel\(day\.date, r\)/, 'cross-year day rows show year');
  assert.match(app, /span > 366\) return report\.days/, 'long range renders entry days only');
  assert.match(css, /body \.cash-report-preset\{min-height:50px;padding:6px 4px/);
  assert.match(css, /body \.cash-report-preset\.on\{background:var\(--brand-soft\)\}/);

  const longReport = await call(`/api/cashbooks/${bookId}/report?from=2024-01-01&to=2025-12-31`,
    { cookie: A.cookie });
  assert.equal(longReport.status, 200, JSON.stringify(longReport.data));
  assert.equal(longReport.data.report.from, '2024-01-01');
  assert.equal(longReport.data.report.to, '2025-12-31');
  assert.equal(longReport.data.report.total_in_paise, 0);
  assert.equal(longReport.data.report.total_out_paise, 0);
  assert.equal(longReport.data.report.entry_count, 0);
  assert.deepEqual(longReport.data.report.days, [], 'aggregate report has no empty-day payload');

  const pdfCtx = { console }; pdfCtx.globalThis = pdfCtx; vm.createContext(pdfCtx);
  vm.runInContext(readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8'), pdfCtx);
  const bytes = pdfCtx.TKPDF.buildCashbookPdfBytes({
    book: { name: 'Hospital Counter' },
    report: {
      from: '2024-01-01', to: '2025-12-31', opening_balance_paise: 100000,
      total_in_paise: 123456789, total_out_paise: 23456789,
      net_balance_paise: 100000000, closing_balance_paise: 100100000, entry_count: 1,
      days: [{ date: '2024-01-01', total_in_paise: 123456789, total_out_paise: 23456789,
        running_balance_paise: 100100000 }],
      entries: [{ entry_date: '2024-01-01', note: 'Long range check', mode: 'cash',
        type: 'in', amount_paise: 123456789, created_at: 1 }],
    },
    generatedAt: new Date('2026-12-31T12:00:00'),
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.includes('01 Jan 2024 - 31 Dec 2025'), 'PDF shows exact two-year range');
  assert.match(text, /Rs\. 12,34,567\.89/, 'PDF long-range amount not cut');
});

test('ss-v1.12.75 report top sheet + separate day page/edit + main today-only', async () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  // Report top chevron: range sheet, purani Opening/Closing/Entries strip nahi.
  assert.match(app, /on\('cash-report-details-toggle', openCashReportSheet\)/,
    'report top chevron opens range sheet');
  assert.match(app, /function openCashReportSheet/);
  assert.match(app, /cashReportWithPending\(r, state\.cashbook\.cashbook\.id\)/,
    'range sheet offline pending ke saath');
  assert.ok(!app.includes('cashReportDetailsOpen'), 'old expanded strip state gone');
  assert.ok(!app.includes('class="cash-report-details"'), 'old Opening/Closing/Entries strip gone');
  assert.match(app, /cash-day-range-meta/, 'sheet me Opening/Closing/Entries compact');
  assert.match(app, /day\.from === day\.to/, 'sheet title exact date/range');
  // Date row alag day page, inline drop nahi; entry edit wahi.
  assert.ok(!app.includes('data-cash-report-day="${day.date}"\n          aria-expanded'), 'inline expand state gone');
  assert.ok(!app.includes('cashReportDayEntriesHtml'), 'inline day entries gone');
  assert.match(app, /function viewCashReportDay/, 'separate day page');
  assert.match(app, /Report of \$\{cashDayLabel\(date\)\}/, 'reference title');
  assert.match(app, /entries\.map\(cashEntryRow\)/, 'day page same edit rows');
  assert.match(app, /cashDayPageEntries\(state\.cashReportDay\)/, 'entry click day entry dhundhta hai');
  assert.match(app, /openCashEntrySheet\(entry\.type, entry\)/, 'entry click Edit kholta hai');
  assert.match(app, /No entries on this date/, 'empty day state');
  assert.match(css, /\.cash-daypage-head\{/);
  // Main default today-only; search all dates.
  assert.match(app, /else params\.set\('date', state\.cashDateFilter \|\| cashToday\(\)\)/,
    'main default server query date=today');
  assert.match(app, /if \(state\.cashSearch\.trim\(\)\) params\.set\('q'/,
    'search me date filter nahi, saari entries');
  assert.match(app, /No entries today/, 'empty today state');
  assert.match(app, /Older entries are in Reports and Search/);
  assert.match(app, /const visibleDate = q \? '' : \(state\.cashDateFilter \|\| cashToday\(\)\)/,
    'pending old date default main me nahi, search me hai');
  // Server: date=today sirf aaj, search purani entry bhi, summary total same.
  const old = await call(`/api/cashbooks/${bookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'out', amount_paise: 12300, mode: 'cash', note: 'Backdated rent',
      entry_date: '2020-01-02' } });
  assert.equal(old.status, 201, JSON.stringify(old.data));
  const todayOnly = await call(`/api/cashbooks/${bookId}?today=${today}&date=${today}`,
    { cookie: A.cookie });
  assert.ok(todayOnly.data.entries.every((e) => e.entry_date === today),
    'main default entries sirf aaj ki');
  assert.ok(!todayOnly.data.entries.some((e) => e.note === 'Backdated rent'));
  const searched = await call(`/api/cashbooks/${bookId}?today=${today}&q=backdated`,
    { cookie: A.cookie });
  assert.equal(searched.data.entries.length, 1, 'search purani entry bhi lata hai');
  assert.equal(searched.data.entries[0].entry_date, '2020-01-02');
  assert.equal(todayOnly.data.summary.entry_count, searched.data.summary.entry_count,
    'summary total entries unchanged');
  assert.equal(todayOnly.data.summary.cash_in_hand_paise,
    searched.data.summary.cash_in_hand_paise, 'cash in hand summary unchanged');
  const oldReport = await call(`/api/cashbooks/${bookId}/report?from=2020-01-01&to=2020-01-31`,
    { cookie: A.cookie });
  assert.equal(oldReport.data.report.total_out_paise, 12300, 'backdated entry report me hai');
  assert.equal(oldReport.data.report.cash_out_paise, 12300);
  assert.equal(oldReport.data.report.opening_balance_paise, 100000);
  assert.equal(oldReport.data.report.closing_balance_paise, 100000 - 12300);
  await call(`/api/cashbooks/${bookId}/entries/${old.data.entry.id}`,
    { method: 'DELETE', cookie: A.cookie, body: {} });
});

test('ss-v1.12.75 sheet colours light tint + dark graphite, WCAG AA', () => {
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  assert.match(css, /html\[data-theme="light"\] body \.cash-day-eq\.in\{background:#e7f4ec;color:#0f5c2e\}/,
    'forced light par pale green, phone dark media override nahi');
  assert.match(css, /html\[data-theme="light"\] body \.cash-day-eq\.out\{background:#fdecec;color:#a61c1c\}/);
  assert.match(css, /html\[data-theme="light"\] body \.cash-day-eq\.net\{background:#e5f0fc;color:#0b3d91\}/);
  assert.match(css, /html\[data-theme="dark"\] body \.cash-day-eq\.net\{background:#20242a\}/,
    'dark graphite card');
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  const pairs = [
    // Light equation/detail/running amounts.
    ['#0f5c2e', '#e7f4ec'], ['#a61c1c', '#fdecec'], ['#0b3d91', '#e5f0fc'],
    ['#137333', '#e5f0fc'], ['#b42318', '#e5f0fc'],
    ['#137333', '#ffffff'], ['#b42318', '#ffffff'],
    ['#137333', '#eef4fa'], ['#b42318', '#eef4fa'], ['#102a43', '#eef4fa'],
    // Dark graphite equation/detail/running amounts.
    ['#30d158', '#20242a'], ['#ff8a80', '#20242a'], ['#8fc2ff', '#20242a'],
    ['#30d158', '#1c1c1e'], ['#ff8a80', '#1c1c1e'], ['#ffffff', '#2c2c2e'],
  ];
  for (const [fg, bg] of pairs)
    assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)} AA`);
});

test('ss-v1.12.75 cash entry row default Cash in/out label hata, custom note rehta hai', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  const src = readFileSync(new URL('../public/cashbook.js', import.meta.url), 'utf8');
  const start = src.indexOf('const cashEntryNote');
  const end = src.indexOf('\nfunction viewCashbook()', start);
  assert.ok(start >= 0 && end > start, 'cashEntryRow extract');
  const ctx = {
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    rs: (p) => '₹' + (p / 100),
    cashModeLabel: (m) => m === 'online' ? 'Online' : 'Cash',
    cashEntryTime: () => '11:18 AM',
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(start, end), ctx);
  const base = { id: 'e1', amount_paise: 1111100, mode: 'cash', creator_name: 'Dr Ashish' };
  for (const [type, note] of [['out', 'Cash out'], ['in', 'Cash in'], ['out', ''],
      ['in', ' Online in '], ['out', 'online OUT']]) {
    const html = ctx.cashEntryRow({ ...base, type, note });
    assert.ok(!html.includes('cash-entry-note'), `default label absent: ${note || '(empty)'}`);
    assert.match(html, /cash-entry-no-note/, 'compact no-note row');
    assert.match(html, /11:18 AM/, 'time rehta hai');
    assert.match(html, /Cash · Dr Ashish/, 'mode/member rehta hai');
    assert.match(html, type === 'in' ? /cash-entry-in">₹11111/ : /cash-entry-out">₹11111/,
      'amount column unchanged');
    assert.match(html, new RegExp(`aria-label="Cash ${type.toUpperCase()}`),
      'screen reader label me type rehta hai');
  }
  const custom = ctx.cashEntryRow({ ...base, type: 'out', note: 'Medicine purchase' });
  assert.match(custom, /cash-entry-note">Medicine purchase/, 'custom note dikhta hai');
  assert.ok(!custom.includes('cash-entry-no-note'), 'custom note row normal height');
  const photoOnly = ctx.cashEntryRow({ ...base, type: 'in', note: 'Cash in', has_photo: 1 });
  assert.ok(!photoOnly.includes('cash-entry-note'), 'photo ke saath bhi default label nahi');
  assert.match(photoOnly, /Bill photo attached/, 'photo icon meta me rehta hai');
  // Same shared row: main/search (rows.map) + day page (entries.map).
  assert.match(app, /rows\.map\(cashEntryRow\)/, 'main/search same row');
  assert.match(app, /entries\.map\(cashEntryRow\)/, 'day page same row');
  assert.ok(!src.includes("e.note || (isIn ? 'Cash in' : 'Cash out')"),
    'default label fallback gone');
  assert.match(css, /body \.cash-entry\.cash-entry-no-note\{min-height:38px\}/,
    'no-note row compact, blank gap nahi');
});

test('ss-v1.12.75 day page: back/range/scroll, summary sheet, add preset, pending', () => {
  const app = readAppSource();
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  assert.match(app, /state\.cashReportScrollY = appScrollY\(\)/, 'report scroll save');
  assert.match(app, /history\.pushState\(\{ cashDay: date \}/, 'browser back entry');
  assert.match(app, /addEventListener\('popstate'/, 'browser back day page band karta hai');
  assert.match(app, /scrollAppTo\(y\); saveRoute\(y\)/, 'back par report scroll restore');
  assert.match(app, /Cash in hand\$\{date === cashToday\(\) \? '' : ' · as of '/,
    'past date cash-in-hand as-of label');
  assert.match(app, /<small>Day Balance<\/small>/, 'past date par Day Balance, Today nahi');
  assert.match(app, /on\('cash-day-summary-toggle', \(\) => openCashDaySheet\(state\.cashReportDay\)\)/,
    'day chevron reference IN-OUT sheet');
  assert.match(app, /Total OUT/); assert.match(app, /Total IN/);
  assert.match(app, /Add entry to \$\{cashDayLabel\(date\)\}/, 'reference Add entry button');
  assert.match(app, /openCashEntrySheet\('in', null, state\.cashReportDay\)/,
    'Add entry usi date preset');
  assert.match(app, /entry_date: presetDate \|\| cashToday\(\)/);
  assert.match(app, /function cashDayPageEntries/, 'pending day entries merge');
  assert.match(app, /x\.kind === 'cashbook-edit'/, 'pending edit day page me');
  assert.match(app, /x\.kind === 'cashbook-delete'/, 'pending delete day page se hata');
  assert.match(css, /\.cash-daypage-addbar\{grid-template-columns:1fr\}/);
});

test('ss-v1.12.75 day entries: 205 entries pagination, empty day, member-only', async () => {
  const created = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Many Entries Book', opening_balance_paise: 0 } });
  const manyId = created.data.cashbook.id;
  const me = await call('/api/me', { cookie: A.cookie });
  const ins = env.db.prepare(`INSERT INTO cash_entries
    (id, list_id, type, amount_paise, mode, note, entry_date, created_by, client_uuid, created_at, updated_at)
    VALUES (?, ?, 'in', 100, 'cash', ?, '2026-12-31', ?, NULL, ?, ?)`);
  for (let i = 0; i < 205; i++) ins.run('many-' + i, manyId, 'Entry ' + i, me.data.user.id, 1000 + i, 1000 + i);
  const page1 = await call(`/api/cashbooks/${manyId}?today=${today}&date=2026-12-31&limit=200`,
    { cookie: A.cookie });
  assert.equal(page1.data.entries.length, 200);
  assert.equal(page1.data.has_more, true);
  const page2 = await call(`/api/cashbooks/${manyId}?today=${today}&date=2026-12-31&limit=200&cursor=${encodeURIComponent(page1.data.next_cursor)}`,
    { cookie: A.cookie });
  assert.equal(page2.data.entries.length, 5, 'load more baaki 5');
  assert.equal(new Set([...page1.data.entries, ...page2.data.entries].map((e) => e.id)).size, 205,
    'pagination duplicate nahi');
  const day = await call(`/api/cashbooks/${manyId}/day?date=2026-12-31`, { cookie: A.cookie });
  assert.equal(day.data.day.entry_count, 205);
  assert.equal(day.data.day.cash_in_hand_paise, 20500);
  const empty = await call(`/api/cashbooks/${manyId}/day?date=2026-12-30`, { cookie: A.cookie });
  assert.equal(empty.data.day.entry_count, 0, 'empty day zeros');
  assert.equal((await call(`/api/cashbooks/${manyId}/day?date=2026-12-31`,
    { cookie: C.cookie })).status, 403, 'day summary member-only');
  assert.equal((await call(`/api/cashbooks/${manyId}?date=2026-12-31`,
    { cookie: C.cookie })).status, 403, 'day entries member-only');
});

test('ss-v1.12.75 optimistic cash save: instant local, background sync, no reload', () => {
  const app = readAppSource();
  // Save: queue + sheet band + render pehle, network baad me; double-tap guard.
  assert.match(app, /if \(saving\) return; \/\/ double tap = ek hi entry/);
  const saveAt = app.indexOf('const saved = queuePut(item);', app.indexOf('Instant save: sheet band'));
  assert.ok(saveAt > 0);
  const saveBlock = app.slice(saveAt, saveAt + 700);
  assert.match(saveBlock, /closeSheet\(\); render\(\);|invalidateCashReport\(\); closeSheet\(\); render\(\);/, 'sheet turant band, entry dikhta hai');
  assert.match(saveBlock, /saved\.then\(\(\) => syncPending\(\)\)/, 'sync background me');
  assert.ok(!saveBlock.includes('openCashbook'), 'save ke baad full reload nahi');
  assert.ok(!saveBlock.includes('loadCashbooks'), 'save ke baad books reload nahi');
  // Sync success local apply; sirf split entries par purana reload.
  assert.match(app, /applyCashSyncedEntry\(item, data\.entry \|\| null\)/);
  assert.match(app, /if \(splitSynced\) \{/, 'cash sync par lists reload nahi');
  assert.match(app, /item\.status = 'syncing'/, 'syncing state dikhta hai');
  assert.match(app, /Sync failed/, 'failed state dikhta hai');
  assert.match(app, /optimistic row rollback/, 'permanent reject rollback');
  assert.match(app, /kind: 'cashbook-edit'/, 'edit optimistic queue');
  assert.match(app, /kind: 'cashbook-delete'/, 'delete optimistic queue');
  // Totals maths: create/edit/delete/backdated summary + day delta exact.
  const src = readFileSync(new URL('../public/cashbook-2.js', import.meta.url), 'utf8');
  const ctx = { console, cashToday: () => '2026-12-31' }; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src.slice(src.indexOf('function applyCashSummaryDelta'),
    src.indexOf('// ----- Report day page')), ctx);
  const summary = { total_in_paise: 0, total_out_paise: 0, net_balance_paise: 1000,
    cash_in_hand_paise: 1000, online_balance_paise: 0, running_balance_paise: 1000,
    today_in_paise: 0, today_out_paise: 0, today_cash_in_paise: 0, today_cash_out_paise: 0,
    today_online_in_paise: 0, today_online_out_paise: 0, today_balance_paise: 0,
    today_entry_count: 0, entry_count: 0 };
  const e1 = { type: 'in', amount_paise: 50000, mode: 'cash', entry_date: '2026-12-31' };
  ctx.applyCashSummaryDelta(summary, null, e1);
  assert.equal(summary.cash_in_hand_paise, 51000);
  assert.equal(summary.today_balance_paise, 50000);
  const e2 = { type: 'out', amount_paise: 20000, mode: 'online', entry_date: '2026-12-30' };
  ctx.applyCashSummaryDelta(summary, e1, e2); // edit + backdate
  assert.equal(summary.cash_in_hand_paise, 1000, 'backdated online cash-in-hand nahi badalta');
  assert.equal(summary.online_balance_paise, -20000);
  assert.equal(summary.today_entry_count, 0);
  assert.equal(summary.entry_count, 1);
  ctx.applyCashSummaryDelta(summary, e2, null); // delete
  assert.equal(summary.net_balance_paise, 1000);
  assert.equal(summary.entry_count, 0);
  const day = { date: '2026-12-31', total_in_paise: 0, total_out_paise: 0,
    cash_in_paise: 0, cash_out_paise: 0, online_in_paise: 0, online_out_paise: 0,
    cash_in_hand_paise: 1000, online_balance_paise: 0, net_balance_paise: 0,
    running_balance_paise: 1000, entry_count: 0 };
  ctx.applyCashDayDelta(day, null, { type: 'in', amount_paise: 700, mode: 'cash', entry_date: '2026-12-30' });
  assert.equal(day.cash_in_hand_paise, 1700, 'purani entry running me, day total me nahi');
  assert.equal(day.entry_count, 0);
  ctx.applyCashDayDelta(day, null, { type: 'out', amount_paise: 300, mode: 'online', entry_date: '2027-01-02' });
  assert.equal(day.running_balance_paise, 1700, 'future entry as-of me nahi');
});

test('ss-v1.12.75 cash entry delete: day-page 789 IN, totals, repeat idempotent', async () => {
  const app = readAppSource();
  // Root cause regression: frontend me server-side uid() helper hai hi nahi;
  // delete/edit queue item banate waqt ReferenceError se chupchaap rukta tha.
  assert.ok(!/(?<![A-Za-z])uid\(\)/.test(app), 'undefined uid() frontend me nahi');
  assert.match(app, /kind: 'cashbook-delete', client_uuid: editItem\?\.client_uuid \|\| newClientUuid\(\)/);
  assert.match(app, /kind: 'cashbook-edit',\s+client_uuid: editItem\?\.client_uuid \|\| newClientUuid\(\)/);
  assert.match(app, /if \(deleting\) return; \/\/ double tap = ek hi delete/);
  assert.match(app, /Entry could not delete:/, 'delete fail par visible error');
  const delAt = app.indexOf("const del = document.getElementById('cash-delete-entry')");
  const delBlock = app.slice(delAt, delAt + 2600);
  assert.ok(delBlock.indexOf('const item = { kind: \'cashbook-delete\'')
    < delBlock.lastIndexOf("toast('Entry deleted')"), 'queue item toast se pehle banta hai');
  assert.match(delBlock, /confirmDialog\(\{ title: 'Delete this entry\?'/, 'confirm dialog');
  assert.match(delBlock, /saved\.then\(\(\) => syncPending\(\)\)/, 'background sync');

  const created = await call('/api/cashbooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'Delete Regression Book', opening_balance_paise: 0 } });
  const delBookId = created.data.cashbook.id;
  const out = await call(`/api/cashbooks/${delBookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'out', amount_paise: 1111100, mode: 'cash', note: '', entry_date: '2026-12-30' } });
  const inn = await call(`/api/cashbooks/${delBookId}/entries`, { method: 'POST', cookie: A.cookie,
    body: { type: 'in', amount_paise: 78900, mode: 'cash', note: '', entry_date: '2026-12-30' } });
  assert.equal(out.status, 201); assert.equal(inn.status, 201);
  let day = await call(`/api/cashbooks/${delBookId}/day?date=2026-12-30`, { cookie: A.cookie });
  assert.equal(day.data.day.entry_count, 2);
  assert.equal(day.data.day.cash_in_hand_paise, -1032200);
  assert.equal((await call(`/api/cashbooks/${delBookId}/entries/${inn.data.entry.id}`,
    { method: 'DELETE', cookie: C.cookie, body: {} })).status, 403, 'non-member delete blocked');
  const del = await call(`/api/cashbooks/${delBookId}/entries/${inn.data.entry.id}`,
    { method: 'DELETE', cookie: A.cookie, body: {} });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.deleted, true);
  const again = await call(`/api/cashbooks/${delBookId}/entries/${inn.data.entry.id}`,
    { method: 'DELETE', cookie: A.cookie, body: {} });
  assert.equal(again.status, 200, 'repeat delete idempotent, rollback nahi');
  assert.equal(again.data.deduped, true);
  day = await call(`/api/cashbooks/${delBookId}/day?date=2026-12-30`, { cookie: A.cookie });
  assert.equal(day.data.day.entry_count, 1, 'refresh par deleted entry wapas nahi');
  assert.equal(day.data.day.total_in_paise, 0);
  assert.equal(day.data.day.total_out_paise, 1111100);
  assert.equal(day.data.day.cash_in_hand_paise, -1111100);
  const detail = await call(`/api/cashbooks/${delBookId}?today=${today}&date=2026-12-30`,
    { cookie: A.cookie });
  assert.deepEqual(detail.data.entries.map((e) => e.id), [out.data.entry.id]);
  // Imported + photo entry bhi same route se delete hoti hai, photo saaf.
  const me = await call('/api/me', { cookie: A.cookie });
  env.db.prepare(`INSERT INTO cash_entries
    (id, list_id, type, amount_paise, mode, note, entry_date, created_by, client_uuid,
     created_at, updated_at, import_batch_id, import_row_hash)
    VALUES ('imported-del-1', ?, 'in', 50000, 'online', 'Imported', '2026-12-30', ?, NULL, 1, 1, NULL, 'hash-x')`)
    .run(delBookId, me.data.user.id);
  env.db.prepare(`INSERT INTO cash_entry_photos
    (entry_id, list_id, mime, byte_size, data, created_by, created_at)
    VALUES ('imported-del-1', ?, 'image/jpeg', 3, ?, ?, 1)`)
    .run(delBookId, new Uint8Array([1, 2, 3]), me.data.user.id);
  assert.equal((await call(`/api/cashbooks/${delBookId}/entries/imported-del-1`,
    { method: 'DELETE', cookie: B.cookie, body: {} })).status, 403,
    'dusre book ka member is book me delete nahi kar sakta');
  assert.equal((await call(`/api/cashbooks/${delBookId}/entries/imported-del-1`,
    { method: 'DELETE', cookie: A.cookie, body: {} })).status, 200);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM cash_entry_photos WHERE entry_id=?')
    .get('imported-del-1').n, 0, 'photo bhi delete');
});
