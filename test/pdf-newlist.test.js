import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

// Load public/pdf.js the way the browser does (plain script, window.TKPDF).
function loadPdf() {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8'), ctx);
  return ctx.TKPDF;
}
const pdfText = (bytes) => Buffer.from(bytes).toString('latin1');

test('pdf: header, list name, totals, balances, entries reconcile', () => {
  const TKPDF = loadPdf();
  const entries = [
    { entry_date: '2026-12-24', description: 'Hotel', category: 'stay', type: 'expense', payer_id: 'a', amount_paise: 336000, splits: [{ member_id: 'a', amount_paise: 168000 }, { member_id: 'b', amount_paise: 168000 }] },
    { entry_date: '2026-12-24', description: 'Juice', category: 'khana', type: 'expense', payer_id: 'b', amount_paise: 12000, splits: [{ member_id: 'a', amount_paise: 6000 }, { member_id: 'b', amount_paise: 6000 }] },
  ];
  const bytes = TKPDF.buildListPdfBytes({
    list: { name: 'Jibhi Trip' }, me: { id: 'a', name: 'Ashish' },
    members: [{ id: 'a', name: 'Ashish' }, { id: 'b', name: 'Manoj' }],
    balances: [{ member_id: 'a', net_paise: 162000 }, { member_id: 'b', net_paise: -162000 }],
    payments: [{ from_id: 'b', to_id: 'a', amount_paise: 162000 }],
    entries,
    categoryLabels: { stay: 'Stay', khana: 'Food & Drink' },
    generatedAt: new Date('2026-12-24T17:15:00'),
  });
  const text = pdfText(bytes);
  assert.ok(text.startsWith('%PDF-1.4'), 'PDF header');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'PDF EOF');
  assert.match(text, /SabkaSplit Split/);
  assert.match(text, /Split Statement/);
  assert.match(text, /Jibhi Trip/);
  assert.match(text, /Rs\. 3,480\.00/, 'total expense 3360+120');
  assert.ok(text.includes('Ashish') && text.includes('Rs. 1,620.00'));
  assert.match(text, /Manoj: -Rs\. 1,620\.00/);
  assert.match(text, /\(Hotel\)/);
  assert.match(text, /\(Juice\)/);
  assert.match(text, /Split among/);
  assert.ok(text.includes('Ashish Rs. 1,680.00;') && text.includes('Manoj Rs. 1,680.00'));
  assert.equal(TKPDF.pdfFilename('Jibhi Trip', '2026-12-24', '2026-12-24'),
    'Split-Detailed-24.12.2026-24.12.2026.pdf');
});

test('pdf: many entries paginate, empty list still valid', () => {
  const TKPDF = loadPdf();
  const entries = Array.from({ length: 80 }, (_, i) => ({
    entry_date: '2026-12-01', description: 'Entry ' + i, category: 'other', type: 'expense',
    payer_id: 'a', amount_paise: 10000,
    splits: [{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 5000 }],
  }));
  const bytes = TKPDF.buildListPdfBytes({
    list: { name: 'Big' }, me: { id: 'a', name: 'A' },
    members: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    balances: [{ member_id: 'a', net_paise: 400000 }, { member_id: 'b', net_paise: -400000 }],
    payments: [{ from_id: 'b', to_id: 'a', amount_paise: 400000 }],
    entries, categoryLabels: {}, generatedAt: new Date(),
  });
  const text = pdfText(bytes);
  assert.match(text, /Page 1 of [2-9]/, 'multi-page');
  assert.match(text, /Rs\. 8,000\.00/, '80 x Rs.100 total');
  const empty = TKPDF.buildListPdfBytes({
    list: { name: 'Empty' }, me: { id: 'a', name: 'A' }, members: [{ id: 'a', name: 'A' }],
    balances: [{ member_id: 'a', net_paise: 0 }], payments: [], entries: [],
    categoryLabels: {}, generatedAt: new Date(),
  });
  assert.match(pdfText(empty), /Outstanding/);
  assert.match(pdfText(empty), /No entries yet/);
});

// ---- New list with icon/colour/friends (worker API) ----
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
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.1.' + (call.n = (call.n || 0) + 1), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: setCookie.split(';')[0] || cookie };
}
const signup = (name, email) =>
  call('/api/signup', { method: 'POST', body: { name, email, password: 'password123' } });

test('new list: icon/colour saved, chosen friends are members and see the list', async () => {
  const a = await signup('Owner A', 'owner-a@test.in');
  const b = await signup('Friend B', 'friend-b@test.in');
  const c = await signup('Outsider C', 'outsider-c@test.in');
  assert.equal(a.status, 201);

  const created = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: {
    name: 'Manali Trip', icon: '🏔️', color: '#2563eb',
    friend_ids: [b.data.user.id, b.data.user.id, a.data.user.id, 'no-such-user'],
  } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.list.icon, '🏔️');
  assert.equal(created.data.list.color, '#2563eb');
  assert.equal(created.data.list.member_count, 2, 'dupe/self/unknown filtered');

  // Friend sees it in their Lists, with icon/colour.
  const bLists = await call('/api/lists', { cookie: b.cookie });
  const seen = bLists.data.lists.find((l) => l.id === created.data.list.id);
  assert.ok(seen, 'friend sees the list');
  assert.equal(seen.icon, '🏔️');
  assert.equal(seen.color, '#2563eb');
  assert.equal(seen.member_count, 2);

  // Detail carries icon/colour; outsider cannot see it.
  const detail = await call('/api/lists/' + created.data.list.id, { cookie: b.cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.list.icon, '🏔️');
  assert.equal(detail.data.members.length, 2);
  const denied = await call('/api/lists/' + created.data.list.id, { cookie: c.cookie });
  assert.equal(denied.status, 403);

  // Bad icon/colour fall back to defaults, plain create still works.
  const plain = await call('/api/lists', { method: 'POST', cookie: a.cookie,
    body: { name: 'Home expenses', icon: '<script>', color: 'red;evil' } });
  assert.equal(plain.status, 201);
  assert.equal(plain.data.list.icon, '🧾');
  assert.equal(plain.data.list.color, '#2563eb');
  assert.equal(plain.data.list.member_count, 1);
});

test('pdf: large amounts and long names wrap/shrink, never ellipsis-cut', () => {
  const TKPDF = loadPdf();
  const longName = 'Rajat Chaudhary With A Very Long Family Name';
  const entries = [
    { entry_date: '2026-12-28', description: 'A very long hotel and dinner description that must wrap fully', category: 'bills', type: 'expense', payer_id: 'b', amount_paise: 966100, splits: [{ member_id: 'a', amount_paise: 322033 }, { member_id: 'b', amount_paise: 644067 }] },
    { entry_date: '2026-12-28', description: 'Large booking', category: 'stay', type: 'expense', payer_id: 'a', amount_paise: 10000000000, splits: [{ member_id: 'a', amount_paise: 3333333333 }, { member_id: 'b', amount_paise: 6666666667 }] },
  ];
  const bytes = TKPDF.buildListPdfBytes({
    list: { name: 'A Very Long List Name For PDF Wrapping Verification' },
    me: { id: 'a', name: 'Dr Ashish Chaudhary' },
    members: [{ id: 'a', name: 'Dr Ashish Chaudhary' }, { id: 'b', name: longName }],
    balances: [{ member_id: 'a', net_paise: 6663446334 }, { member_id: 'b', net_paise: -6663446334 }],
    payments: [{ from_id: 'b', to_id: 'a', amount_paise: 6663446334 }],
    entries,
    categoryLabels: { bills: 'Bills & Utilities', stay: 'Stay' },
    generatedAt: new Date('2026-12-29T02:09:00'),
  });
  const text = pdfText(bytes);
  for (const amount of ['Rs. 9,661.00', 'Rs. 3,220.33',
    'Rs. 10,00,00,000.00', 'Rs. 3,33,33,333.33', 'Rs. 6,66,66,666.67']) {
    assert.ok(text.includes(amount), `full amount visible: ${amount}`);
  }
  assert.doesNotMatch(text, /Rs\. [0-9,]+\.\.\./, 'no amount ellipsis');
  assert.match(text, /\(Split among\)/, 'full header');
  assert.match(text, /\(Paid by\)/, 'full payer header');
  for (const part of ['Rajat', 'Chaudhary', 'Family', 'Name']) {
    assert.ok(text.includes(part), `long payer name wrapped, not cut: ${part}`);
  }
});
