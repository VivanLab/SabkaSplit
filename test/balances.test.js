import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../public/balances.js'); // globalThis.TKBalances
const B = globalThis.TKBalances;

test('balances hero: owe laal, owed hara, settled grey', () => {
  assert.deepEqual(B.heroState(-399066),
    { kind: 'owe', tone: 'neg', label: 'You owe', amountPaise: 399066 });
  assert.deepEqual(B.heroState(641034),
    { kind: 'owed', tone: 'pos', label: 'You are owed', amountPaise: 641034 });
  assert.deepEqual(B.heroState(0),
    { kind: 'settled', tone: 'zero', label: 'All settled ✓', amountPaise: 0 });
});

test('balances amount size: ₹1 lakh+ par font tier, amount kabhi tutta nahi', () => {
  assert.equal(B.amountSizeClass(399066), ''); // ₹3,990.66 screenshot wala
  assert.equal(B.amountSizeClass(9_999_999), ''); // ₹99,999.99
  assert.equal(B.amountSizeClass(10_000_000), 'amt-lg'); // ₹1,00,000
  assert.equal(B.amountSizeClass(-100_000_000), 'amt-xl'); // ₹10,00,000
  assert.equal(B.amountSizeClass(100_000_000_0), 'amt-xxl'); // ₹1 crore
});

test('settlement button: UPI na ho to Pay by UPI kabhi nahi (screenshot bug)', () => {
  const pay = { from_id: 'me', to_id: 'rajat', amount_paise: 399066 };
  // Rajat ka UPI nahi hai — purana bug yahi tha: "UPI ID not added yet"
  // ke saath Pay by UPI button bhi dikh raha tha.
  const ask = B.settlementAction({ payment: pay, meId: 'me', receiverUpiId: '', viewerUpiId: 'me@okaxis' });
  assert.equal(ask.kind, 'ask-upi');
  assert.equal(ask.label, 'Remind / Ask UPI');
  assert.equal(ask.copyAmount, true);
  assert.match(ask.message, /hasn't added a UPI ID/);
  // Galat-format UPI bhi QR ke layak nahi.
  assert.equal(B.settlementAction({ payment: pay, meId: 'me', receiverUpiId: 'not-an-upi' }).kind, 'ask-upi');
  // UPI hai to hi Pay by UPI.
  const ok = B.settlementAction({ payment: pay, meId: 'me', receiverUpiId: 'rajat@okhdfc' });
  assert.equal(ok.kind, 'pay-upi'); assert.equal(ok.label, 'Pay by UPI');
});

test('settlement button: receiver side Show QR / Add UPI, teesra banda muted', () => {
  const recv = { from_id: 'rajat', to_id: 'me', amount_paise: 50000 };
  assert.equal(B.settlementAction({ payment: recv, meId: 'me', viewerUpiId: 'me@okaxis' }).kind, 'show-qr');
  const add = B.settlementAction({ payment: recv, meId: 'me', viewerUpiId: '' });
  assert.equal(add.kind, 'add-upi'); assert.equal(add.label, 'Add your UPI ID');
  const third = B.settlementAction({ payment: { from_id: 'a', to_id: 'b', amount_paise: 100 }, meId: 'me' });
  assert.equal(third.kind, 'none'); assert.equal(third.thirdParty, true);
  // Pending confirmation par dobara pay band.
  const wait = B.settlementAction({ payment: { from_id: 'me', to_id: 'rajat', amount_paise: 100 },
    meId: 'me', receiverUpiId: 'rajat@okhdfc', pendingPaise: 100 });
  assert.equal(wait.kind, 'waiting'); assert.equal(wait.disabled, true);
});

test('balances sorting: payments viewer pehle, members gets -> owes -> settled', () => {
  const payments = B.sortPayments([
    { from_id: 'aj', to_id: 'rajat', amount_paise: 241968 },
    { from_id: 'rajat', to_id: 'me', amount_paise: 10000 },
    { from_id: 'me', to_id: 'rajat', amount_paise: 399066 },
  ], 'me');
  assert.deepEqual(payments.map((p) => p.from_id), ['me', 'rajat', 'aj']);

  // Screenshot wale hi number: Rajat gets, phir owes bada pehle.
  const rows = B.sortMemberBalances([
    { member_id: 'aj', net_paise: -241968 },
    { member_id: 'settled', net_paise: 0 },
    { member_id: 'rajat', net_paise: 641034 },
    { member_id: 'me', net_paise: -399066 },
    { member_id: 'small-get', net_paise: 5000 },
  ]);
  assert.deepEqual(rows.map((r) => r.member_id),
    ['rajat', 'small-get', 'me', 'aj', 'settled']);
});

test('balance bar: sabse bade ke hisaab se %, chhota bhi dikhe', () => {
  assert.equal(B.balanceBarPercent(641034, 641034), 100);
  assert.equal(B.balanceBarPercent(-399066, 641034), 62);
  assert.equal(B.balanceBarPercent(100, 641034), 5); // minimum dikhai
  assert.equal(B.balanceBarPercent(0, 641034), 0);
  assert.equal(B.balanceBarPercent(100, 0), 0);
});

test('balances UI markers: hero, cards, bars, nowrap amount, sahi buttons', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const marker of ['settle-summary', 'bal-card', 'bal-flow', 'bal-person', 'bal-arrow',
    'donutChart', 'donutSegments', 'Category balance', 'data-category-donut', 'bal-pill wait', 'Waiting for confirmation', 'data-remind-upi',
    'data-copy-amount', 'data-show-qr', 'data-add-upi', 'openReceiveQrSheet',
    'TKBalances', 'All settled ✓', 'Mark paid another way', 'settle-summary-meta',
    'Spent by you', 'Total spent']) {
    assert.ok(app.includes(marker), `app.js me ${marker}`);
  }
  // Purani plain rows aur inline QR gayi; settle logic wahi purani hai.
  assert.ok(!app.includes('UPI ID not added yet</div>'), 'purana UPI note gaya');
  // Summary card list page se Balances hero me shift — duplicate kahin nahi.
  assert.ok(!app.includes('detailcard'), 'list page summary card gaya');
  assert.ok(!app.includes('memberbalances'), 'member chips duplicate gaye');
  const listPage = app.slice(app.indexOf('function viewList()'), app.indexOf('function dateGroupLabel'));
  assert.ok(!listPage.includes('Spent by you'), 'list page par summary nahi');
  assert.ok(listPage.includes('id="settle-btn"') && listPage.includes('id="category-filter-btn"'));
  assert.ok(!listPage.includes('id="balances-btn"'), 'separate Balances button gaya');
  const balancePage = app.slice(app.indexOf('function viewBalance(d)'), app.indexOf('function viewInsights(d)'));
  for (const info of ['Total spent', 'Spent by you', 'Entries', 'People', 'Member balances', 'Category balance']) {
    assert.ok(balancePage.includes(info), `Balances page par ${info}`);
  }
  assert.ok(app.includes('data-pay='), 'Pay by UPI sheet flow waisa hi');
  assert.ok(app.includes('data-confirm=') && app.includes('data-reject='),
    'confirm/reject waisa hi');
  assert.match(css, /\.bal-amt\{[^}]*white-space:nowrap/);
  assert.match(css, /\.bal-amt\{[^}]*font-variant-numeric:tabular-nums/);
  assert.match(css, /\.bal-amt\.amt-lg\{/);
  assert.match(css, /\.settle-summary-amt\{[^}]*white-space:nowrap/);
  assert.match(css, /\.donut-wrap\{[^}]*grid-template-columns:150px/);
  assert.match(css, /\.mainbtns-2\{[^}]*grid-template-columns/);
  // v1.10.6 screenshot fixes: names wrap (Rajat.../Ashi... nahi), amount
  // apni line par, hero stats neutral, camera FAB Balances par nahi.
  for (const marker of ['bal-people', 'bal-flow-compact', 'bal-amt-wrap']) {
    assert.ok(app.includes(marker), `app.js me ${marker}`);
    assert.ok(css.includes('.' + marker), `style.css me .${marker}`);
  }
  const balPerson = app.slice(app.indexOf('function balPerson'), app.indexOf('function balAmount'));
  assert.ok(!balPerson.includes('truncate'), 'balance naam truncate nahi');
  assert.match(css, /\.bal-flow-compact \.bal-person-text b\{[^}]*white-space:nowrap/);
  assert.match(css, /\.settle-summary-meta\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.settle-summary\{[^}]*linear-gradient/);
  assert.ok(app.includes("state.listTab === 'entries'"), 'scan FAB sirf entries par');
  assert.match(css, /\.bal-btns\{[^}]*grid-template-columns:repeat\(2/);
  assert.ok(index.includes('/balances.js?v=ss-v1.12.36'));
  assert.ok(sw.includes("'/balances.js?v=ss-v1.12.36'"));
  assert.ok(app.includes("VERSION = 'ss-v1.12.36'"));
});


test('donut segments: percentages exact 100.0, zero safe', () => {
  const screenshot = B.donutSegments([216706, 137900, 78806]);
  assert.equal(Math.round(screenshot.reduce((a, x) => a + x.percent, 0) * 10), 1000);
  assert.deepEqual(screenshot.map((x) => x.percent), [50.0, 31.8, 18.2]);
  assert.deepEqual(B.donutSegments([1, 1, 1]).map((x) => x.percent), [33.4, 33.3, 33.3]);
  assert.deepEqual(B.donutSegments([0, 0]), [{ percent: 0, start: 0 }, { percent: 0, start: 0 }]);
  assert.deepEqual(B.donutSegments([500, 0]).map((x) => x.percent), [100, 0]);
});
