import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const load = (file) => {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'), ctx);
  return ctx;
};
const fontBytes = readFileSync(new URL('../public/fonts/noto-pdf.ttf', import.meta.url));

const cashReport = {
  from: '2026-12-30', to: '2027-01-01',
  opening_cash_paise: 100000, closing_cash_paise: -50000,
  total_in_paise: 1250000, total_out_paise: 450000,
  cash_in_paise: 1000000, cash_out_paise: 1150000,
  online_in_paise: 250000, online_out_paise: 150000,
  days: [
    { date: '2026-12-30', total_in_paise: 1000000, total_out_paise: 1150000 },
    { date: '2026-12-31', total_in_paise: 0, total_out_paise: 0 },
    { date: '2027-01-01', total_in_paise: 250000, total_out_paise: 150000 },
  ],
  entries: [
    { entry_date: '2026-12-30', created_at: Date.parse('2026-12-30T10:15:00'),
      type: 'in', mode: 'cash', note: 'Counter collection', amount_paise: 1000000 },
    { entry_date: '2026-12-30', created_at: Date.parse('2026-12-30T16:40:00'),
      type: 'out', mode: 'cash', note: 'दवाई बिल', amount_paise: 1150000 },
    { entry_date: '2027-01-01', created_at: Date.parse('2027-01-01T09:05:00'),
      type: 'in', mode: 'online', note: 'UPI collection', amount_paise: 250000 },
    { entry_date: '2027-01-01', created_at: Date.parse('2027-01-01T11:20:00'),
      type: 'out', mode: 'online', note: 'बिजली बिल', amount_paise: 150000 },
  ],
};

test('ss-v1.12.78 cashbook statement: exact reference columns/rows/info', () => {
  const { TKPDF } = load('pdf.js');
  const bytes = TKPDF.buildCashbookPdfBytes({
    book: { name: 'Sample Cashbook' }, report: cashReport,
    generatedAt: new Date('2027-01-01T13:28:00'), fontBytes,
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/MediaBox [0 0 595.92 841.92]'), 'A4 portrait');
  assert.ok(text.includes('/ToUnicode'), 'embedded font text extraction');
  assert.equal(TKPDF.cashbookPdfFilename('Sample', '2026-12-30', '2027-01-01'),
    'Cashbook-Detailed-30.12.2026-01.01.2027.pdf');
  // Helvetica fallback keeps readable text for structure assertions.
  const plain = Buffer.from(TKPDF.buildCashbookPdfBytes({
    book: { name: 'Sample Cashbook' }, report: cashReport,
    generatedAt: new Date('2027-01-01T13:28:00'),
  })).toString('latin1');
  for (const x of ['Cashbook Statement', '30 Dec 2026 - 01 Jan 2027',
    'Total IN', 'Total OUT', 'Net Balance', 'Cash :', 'Online :',
    'Total balance on 29 Dec', 'Total balance on 01 Jan',
    '(Date)', '(Total IN)', '(Total OUT)', '(Daily Balance)', '(Total Balance)',
    '2 Entries', '0 Entries', 'ONLINE', 'Grand Total', 'Report Generated',
    'Page 1 of 1', 'SabkaSplit Cashbook']) {
    assert.ok(plain.includes(x), x);
  }
  assert.ok(plain.includes('-Rs. 500.00'), 'negative running cash signed, not absolute');
});

test('ss-v1.12.78 split statement: same pattern, split fields, settlements', () => {
  const { TKPDF } = load('pdf.js');
  const bytes = TKPDF.buildListPdfBytes({
    list: { name: 'Sample Trip' }, me: { id: 'a', name: 'Ashish' },
    members: [{ id: 'a', name: 'Ashish' }, { id: 'b', name: 'Manoj' }],
    balances: [{ member_id: 'a', net_paise: 62000 }, { member_id: 'b', net_paise: -62000 }],
    payments: [{ from_id: 'b', to_id: 'a', amount_paise: 62000 }],
    settlements: [{ from_id: 'b', to_id: 'a', amount_paise: 50000,
      status: 'confirmed', created_at: '2027-01-01T12:00:00' }],
    entries: [
      { entry_date: '2026-12-30', created_at: '2026-12-30T20:00:00',
        description: 'Hotel', category: 'stay', type: 'expense', payer_id: 'a',
        amount_paise: 300000,
        splits: [{ member_id: 'a', amount_paise: 150000 },
          { member_id: 'b', amount_paise: 150000 }] },
      { entry_date: '2026-12-31', created_at: '2026-12-31T21:00:00',
        description: 'खाना', category: 'khana', type: 'expense', payer_id: 'b',
        amount_paise: 76000,
        splits: [{ member_id: 'a', amount_paise: 38000 },
          { member_id: 'b', amount_paise: 38000 }] },
    ],
    categoryLabels: { stay: 'Stay', khana: 'Food & Drink' },
    generatedAt: new Date('2027-01-01T13:28:00'),
  });
  const text = Buffer.from(bytes).toString('latin1');
  for (const x of ['Split Statement', '30 Dec 2026 - 01 Jan 2027',
    'Total Expense', 'Settled', 'Outstanding', '(Date)', '(Description)',
    '(Paid by)', '(Split among)', '(Amount)', 'Day total', 'Grand Total',
    'Settlements', 'Status: confirmed', 'Category: Stay',
    'Ashish Rs. 1,500.00;', 'Report Generated', 'Page 1 of 1']) {
    assert.ok(text.includes(x), x);
  }
  assert.equal(TKPDF.pdfFilename('Sample Trip', '2026-12-30', '2027-01-01'),
    'Split-Detailed-30.12.2026-01.01.2027.pdf');
});

// Positioned text items jaisi PDF.js deta hai — apne export ka round-trip.
const item = (x, str) => ({ str, x, y: 0, width: str.length * 5 });
const page = (rows) => [{ width: 595.92, height: 841.92,
  items: rows.flatMap((row, i) => row.map(([x, str]) =>
    ({ ...item(x, str), y: 40 + i * 16 }))) }];

test('ss-v1.12.78 round-trip: cashbook + split statement parsers, zero warnings', () => {
  const ctx = load('pdf-import.js');
  const cash = ctx.__sabkaPdfImport.parseKhatabookStatement(page([
    [[66, 'Sample Cashbook'], [430, 'SabkaSplit Cashbook']],
    [[230, 'Cashbook Statement']],
    [[200, '30 Dec 2026 - 01 Jan 2027 (Date Range)']],
    [[54, 'Total IN (+)'], [196, 'Total OUT (-)'], [340, 'Net Balance']],
    [[54, '₹12,500.00'], [196, '₹4,500.00'], [340, '₹8,000.00 Cr']],
    [[54, 'Cash : ₹10,000.00'], [196, 'Cash : ₹3,000.00'],
      [340, "Total balance on 29 Dec '26: ₹1,000.00"]],
    [[54, 'Online : ₹2,500.00'], [196, 'Online : ₹1,500.00'],
      [340, "Total balance on 01 Jan '27: ₹8,000.00"]],
    [[34, 'Date'], [150, 'Total IN'], [260, 'Total OUT'],
      [370, 'Daily Balance'], [480, 'Total Balance']],
    [[34, '30 Dec'], [150, '₹10,000.00'], [260, '₹3,000.00'],
      [370, '₹7,000.00'], [480, '₹8,000.00']],
    [[34, '2 Entries']],
    [[34, '04:40PM'], [260, '₹3,000.00']],
    [[34, 'दवाई बिल']],
    [[34, '10:15AM'], [150, '₹10,000.00']],
    [[34, 'Counter collection']],
    [[34, '31 Dec'], [150, '₹0.00'], [260, '₹0.00'], [370, '₹0.00'], [480, '₹8,000.00']],
    [[34, '0 Entries']],
    [[34, '01 Jan'], [150, '₹2,500.00'], [260, '₹1,500.00'],
      [370, '₹1,000.00'], [480, '₹8,000.00']],
    [[34, '2 Entries']],
    [[34, '11:20AM'], [260, '₹1,500.00']],
    [[34, 'बिजली बिल']],
    [[34, 'ONLINE']],
    [[34, '09:05AM'], [150, '₹2,500.00']],
    [[34, 'UPI collection']],
    [[34, 'ONLINE']],
    [[34, 'Grand Total'], [150, '₹12,500.00'], [260, '₹4,500.00'], [480, '8,000.00']],
    [[26, "Report Generated : 01:28PM | 01 Jan '27"]],
    [[520, 'Page 1 of 1']],
  ]));
  assert.equal(cash.warnings.length, 0, cash.warnings.join('; '));
  assert.equal(cash.entries.length, 4);
  assert.equal(cash.summary.total_in_paise, 1250000);
  assert.equal(cash.summary.opening_balance_paise, 100000);
  assert.equal(cash.summary.balance_formula, 'cash');

  const split = ctx.__sabkaPdfImport.parseSabkaSplitStatement(page([
    [[66, 'Sample Trip'], [450, 'SabkaSplit Split']],
    [[240, 'Split Statement']],
    [[200, '30 Dec 2026 - 01 Jan 2027 (Date Range)']],
    [[34, 'Date'], [116, 'Description'], [266, 'Paid by'],
      [358, 'Split among'], [510, 'Amount']],
    [[34, '30 Dec'], [116, 'Day total'], [500, '₹3,000.00']],
    [[34, '1 Entry']],
    [[34, '08:00PM'], [116, 'Hotel'], [266, 'Ashish'],
      [358, 'Ashish ₹1,500.00;'], [500, '₹3,000.00']],
    [[116, 'Category: Stay · Type: expense'], [358, 'Manoj ₹1,500.00']],
    [[34, '31 Dec'], [116, 'Day total'], [500, '₹760.00']],
    [[34, '1 Entry']],
    [[34, '09:00PM'], [116, 'खाना'], [266, 'Manoj'],
      [358, 'Ashish ₹380.00;'], [500, '₹760.00']],
    [[116, 'Category: Food & Drink · Type: expense'], [358, 'Manoj ₹380.00']],
    [[34, 'Grand Total'], [116, 'Total Expense'], [500, '₹3,760.00']],
    [[26, 'Settlements']],
    [[34, 'Date'], [116, 'Description'], [266, 'Paid by'],
      [358, 'Split among'], [510, 'Amount']],
    [[34, '01 Jan'], [116, 'Manoj -> Ashish'], [266, 'Manoj'],
      [358, 'Ashish'], [500, '₹500.00']],
    [[116, 'Status: confirmed']],
    [[26, "Report Generated : 01:28PM | 01 Jan '27"]],
    [[520, 'Page 1 of 1']],
  ]));
  assert.equal(split.warnings.length, 0, split.warnings.join('; '));
  assert.equal(split.entry_count, 2);
  assert.equal(split.grand_total_paise, 376000);
  assert.equal(split.rows.length, 3, '2 entries + 1 confirmed settlement');
  assert.equal(split.rows[0][7], 'Ashish; Manoj');
  assert.equal(split.rows[2][1], 'Settlement');
});

test('ss-v1.12.78 typography: thin/small, summary amount one line auto-fit', () => {
  const css = readFileSync(new URL('../public/style-5.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('ss-v1.12.79 local: reference typography'), css.indexOf('ss-v1.12.81 local: competitor date wheel'));
  assert.ok(block.length > 500);
  for (const x of [
    'body .cash-report-total b{font-size:min(13px,3.45vw);font-weight:500',
    'white-space:nowrap;overflow-wrap:normal',
    'body .cash-report-day b{font-size:min(12.5px,3.3vw);font-weight:500',
    'body .stickyhead.cash-sticky .cash-title{font-size:16.5px;font-weight:500',
    'body .cash-report-date b{font-size:12.5px;font-weight:500',
    'body .cash-inout-bar button{min-height:44px',
    'font-size:13.5px;font-weight:500',
    'body .home-summary strong{font-size:clamp(17px,5.6vw,20px);font-weight:500',
  ]) assert.ok(block.includes(x), x);
  assert.ok(!/font-weight:(600|700)/.test(block), 'no heavy weights in new block');
  assert.ok(!/input[^{]*\{[^}]*font-size:(1[0-5]|[0-9])px/.test(block),
    'inputs stay 16px');
});
