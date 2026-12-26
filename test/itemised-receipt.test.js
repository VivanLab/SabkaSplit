// Itemised receipt scan (v1.10): items parser, tax-by-items maths, UI markers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
require('../public/receipt.js');
const { parseReceiptText, combineReceiptParses, computeItemSplit } = globalThis.TKReceipt;

const MANNAT = `
MANNAT HAVELI - Punjab
RETAIL INVOICE
MANNAT HAVELI
DIST. RUPNAGAR PUNJAB 140114
GSTIN :03AALCM6965E2ZA
RESTAURANT
Bill : RB050278 Time : 17:54
24/12/26 05 3 jaspreet
Item Name Qty. Rate Amount
Aloo Pyaz Paratha 1 150.00 150.00
Mixed Paratha 1 155.00 155.00
Paneer Paratha 1 160.00 160.00
Tea 3 50.00 150.00
Mannat Mineral Water 1 47.60 47.60
Sub Total 7 662.60
SGST2.5% 16.57
CGST2.5% 16.57
Gross Amount 696.00
`;

const MANNAT_OCR_ORIGINAL = `
MANNAT HAVELT - Punjab
RETAIL INVOICE
MANNAT HAVELI
DIST. RUPNAGAR PUNJAB 140114
24/12/26 05 3 jaspreet
Item Name =~ (ty. Rate Amount
Aloo Pyaz Paratha 1 150.00 150.00
W Mixed Paratha 1155.00 155.00
S—— Paneer Paratha 1160.00 160.00 /
Pp Tea SE 3 50,00 150.00 [)
Wannat Mineral Water 1 47.60 47.60
fswrol SER TC ew Ne
~ SG512.5% Ss 16.57 SET
 CGST2.5% 6.57 PE oye
shim Zossr - jor -<noaihs gi oi
`;

test('Mannat bill: 5 items, subtotal, SGST/CGST, total 696 with 26p rounding mismatch', () => {
  const r = parseReceiptText(MANNAT);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.items.length, 5);
  assert.deepEqual(r.items.map((i) => [i.name, i.qty, i.amount_paise]), [
    ['Aloo Pyaz Paratha', 1, 15000],
    ['Mixed Paratha', 1, 15500],
    ['Paneer Paratha', 1, 16000],
    ['Tea', 3, 15000],
    ['Mannat Mineral Water', 1, 4760],
  ]);
  assert.equal(r.items[3].rate_paise, 5000);
  assert.equal(r.subtotal_paise, 66260);
  assert.deepEqual(r.charges.map((c) => [c.label, c.amount_paise]), [
    ['SGST 2.5%', 1657],
    ['CGST 2.5%', 1657],
  ]);
  assert.equal(r.computed_total_paise, 69574);
  assert.equal(r.mismatch_paise, 26);
});

test('real OCR joined qty: 1160.00 becomes Paneer qty 1 rate 160', () => {
  const r = parseReceiptText(MANNAT_OCR_ORIGINAL);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.items.length, 5);
  const paneer = r.items.find((i) => /Paneer/.test(i.name));
  assert.equal(paneer.qty, 1);
  assert.equal(paneer.rate_paise, 16000);
  assert.equal(paneer.amount_paise, 16000);
  assert.equal(r.items.reduce((s, i) => s + i.amount_paise, 0), 66260);
  // CGST digit-dropped 6.57 corrected to equal SGST half.
  assert.deepEqual(r.charges.map((c) => c.amount_paise), [1657, 1657]);
});

test('voting keeps best item parse', () => {
  const good = parseReceiptText(MANNAT_OCR_ORIGINAL);
  const weak = parseReceiptText('Dhaba\nTea 50.00\nTotal 50.00');
  const combined = combineReceiptParses([weak, good]);
  assert.equal(combined.amount_paise, 69600);
  assert.equal(combined.items.length, 5);
  assert.equal(combined.computed_total_paise, 69574);
  assert.equal(combined.mismatch_paise, 26);
});

test('all items shared by 3: exact splits sum to receipt total 696', () => {
  const r = parseReceiptText(MANNAT);
  const split = computeItemSplit({
    items: r.items, charges: r.charges, total_paise: r.amount_paise,
    member_ids: ['a', 'b', 'c'], payer_id: 'a',
  });
  assert.equal(split.member_totals.reduce((s, m) => s + m.total_paise, 0), 69600);
  assert.deepEqual(split.member_totals.map((m) => m.total_paise), [23200, 23200, 23200]);
  assert.equal(split.mismatch_paise, 26);
});

test('selective assignment: only A eats Aloo, tax follows item subtotals', () => {
  const r = parseReceiptText(MANNAT);
  const items = r.items.map((i, idx) => ({
    ...i,
    assigned_member_ids: idx === 0 ? ['a'] : ['a', 'b', 'c'],
  }));
  const split = computeItemSplit({
    items, charges: r.charges, total_paise: 69600,
    member_ids: ['a', 'b', 'c'], payer_id: 'a',
  });
  const byId = Object.fromEntries(split.member_totals.map((m) => [m.member_id, m]));
  assert.equal(split.member_totals.reduce((s, m) => s + m.total_paise, 0), 69600);
  assert.ok(byId.a.total_paise > byId.b.total_paise);
  assert.ok(Math.abs(byId.b.total_paise - byId.c.total_paise) <= 3); // paise remainders
  assert.ok(byId.a.charge_paise > byId.b.charge_paise);
});

test('tax proportional maths: 300/100 items + 40 tax = 330/110', () => {
  const split = computeItemSplit({
    items: [
      { name: 'A item', qty: 1, amount_paise: 30000, selected: true, assigned_member_ids: ['a'] },
      { name: 'B item', qty: 1, amount_paise: 10000, selected: true, assigned_member_ids: ['b'] },
    ],
    charges: [{ kind: 'tip', label: 'Tip', amount_paise: 4000 }],
    total_paise: 44000, member_ids: ['a', 'b'], payer_id: 'a',
  });
  assert.deepEqual(split.member_totals.map((m) => [m.item_paise, m.charge_paise, m.total_paise]), [
    [30000, 3000, 33000],
    [10000, 1000, 11000],
  ]);
});

test('edit/add/delete item + unselected borne by payer, sum stays exact', () => {
  const items = [
    { name: 'Edited', qty: 2, amount_paise: 20000, selected: true, assigned_member_ids: ['a', 'b'] },
    { name: 'Added', qty: 1, amount_paise: 5000, selected: true, assigned_member_ids: ['b'] },
    { name: 'Unselected', qty: 1, amount_paise: 7000, selected: false, assigned_member_ids: ['a', 'b'] },
    // deleted item simply absent
  ];
  const split = computeItemSplit({
    items, charges: [{ kind: 'discount', label: 'Discount', amount_paise: -2000 }],
    total_paise: 30000, member_ids: ['a', 'b'], payer_id: 'a',
  });
  assert.equal(split.computed_total_paise, 30000);
  assert.equal(split.member_totals.reduce((s, m) => s + m.total_paise, 0), 30000);
  const a = split.member_totals.find((m) => m.member_id === 'a');
  assert.equal(a.item_paise, 17000); // half of Edited + unselected borne by payer
});

test('charges: service, tip, discount, VAT parsed with signs', () => {
  const r = parseReceiptText(`
    Cafe Test
    Sandwich 1 200.00 200.00
    Coffee 1 100.00 100.00
    Sub Total 300.00
    Service Charge 5% 15.00
    VAT 12.00
    Tip 20.00
    Discount 10.00
    Grand Total 337.00
  `);
  assert.deepEqual(r.charges.map((c) => [c.kind, c.amount_paise]), [
    ['vat', 1200], ['service', 1500], ['tip', 2000], ['discount', -1000],
  ]);
  assert.equal(r.computed_total_paise, 33700);
});

test('fallback: fewer than 2 items keeps total-only flow', async () => {
  const r = parseReceiptText('Petrol Pump\nPetrol 1 1000.00 1000.00\nTotal 1000.00');
  assert.ok(r.items.length < 2);
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /parsed\.items && parsed\.items\.length >= 2/);
  assert.match(app, /Fallback: total-only scan flow/);
});

test('crop + split receipt UI markers', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const marker of [
    'Drag the corners to fit the receipt', 'Crop receipt', 'Full photo',
    'warpQuadPixels', 'warpReceiptCrop', 'openReceiptCrop(file',
    'Split receipt', 'Select items to split', 'Select all (',
    "Check the items.</b>", "They don't add up to the total on the receipt.",
    'Split by items', '+ Tip, VAT …', 'receipt-continue',
    'data-receipt-assign', 'data-receipt-delete', 'receipt-add-item',
    "draft.split_type = 'exact'",
  ]) assert.ok(app.includes(marker), marker);
  for (const marker of ['.crop-handle', '.receipt-item', '.receipt-warn', '.crop-toggle']) {
    assert.ok(css.includes(marker), marker);
  }
});

test('v1.10.8 screenshot OCR: 1160 item + 15.57 tax + 694 gross corrected to 160/16.57/696, merchant not Bill/Time', () => {
  const r = parseReceiptText(`
MANNAT HAVELI - Punjab
Bll Rbolol 8 Time 17-54
Aloo Pyaz Paratha 1 150.00
Mived Paratha 1 155.00
Paneer Paratha 1160.00
Tea 3 50.00 150.00
Manna. Mineral Water 1 47.60
Sub Total 662.60
SGST5% 15.57
CGST5% 15.57
Gross Amount 694.00
`);
  assert.equal(r.description, 'Mannat Haveli');
  assert.equal(r.items.find((i) => /Paneer/.test(i.name)).amount_paise, 16000);
  assert.equal(r.items_total_paise, 66260);
  assert.deepEqual(r.charges.map((c) => [c.label, c.amount_paise]), [['SGST 2.5%', 1657], ['CGST 2.5%', 1657]]);
  assert.equal(r.computed_total_paise, 69574);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.mismatch_paise, 26);
  const combined = combineReceiptParses([r]);
  assert.equal(combined.amount_paise, 69600);
  assert.equal(combined.mismatch_paise, 26);
});

test('v1.10.8 inline editable amounts + labelled Edit items + total sync markers', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const marker of [
    '✎ Edit items', 'Tap any name, qty or ₹ amount to edit it.',
    'data-receipt-field="amount" data-receipt-item="${i}" data-calc',
    'receipt-warn-bottom', 'rounding difference',
    "bottom.value = (receiptSplit.total_paise / 100).toFixed(2)",
  ]) assert.ok(app.includes(marker), marker);
});

const MANNAT_TAX_TRUNCATED = `
MANNAT HAVELI
Aloo Pyaz Paratha 1 150.00
Mixed Paratha 1 155.00
Paneer Paratha 1 160.00
Tea 3 50.00 150.00
Mannat Mineral Water 1 47.60
Sub Total 662.60
SGST 6.00
CGST 6.00
Gross Amount 662.60
`;

test('v1.10.9 screenshot: SGST/CGST 6.00 + total=subtotal corrected to 16.57x2 / 696', () => {
  const r = parseReceiptText(MANNAT_TAX_TRUNCATED);
  assert.equal(r.description, 'Mannat Haveli');
  assert.equal(r.items_total_paise, 66260);
  assert.deepEqual(r.charges.map((c) => [c.label, c.amount_paise]), [['SGST 2.5%', 1657], ['CGST 2.5%', 1657]]);
  assert.equal(r.computed_total_paise, 69574);
  assert.equal(r.amount_paise, 69600);
  assert.equal(r.mismatch_paise, 26); // rounding only
  const combined = combineReceiptParses([r]);
  assert.equal(combined.amount_paise, 69600);
  assert.deepEqual(combined.charges.map((c) => c.amount_paise), [1657, 1657]);
  assert.equal(combined.mismatch_paise, 26);
  // Gross line lost entirely: same correction.
  const noGross = parseReceiptText(MANNAT_TAX_TRUNCATED.replace('Gross Amount 662.60', ''));
  assert.equal(noGross.amount_paise, 69600);
  assert.deepEqual(noGross.charges.map((c) => c.amount_paise), [1657, 1657]);
  // Suffix truncation 6.57 and printed-rate truncation 2.5% 6.00 too.
  for (const taxLines of ['SGST 6.57\nCGST 6.57', 'SGST2.5% 6.00\nCGST2.5% 6.00']) {
    const v = parseReceiptText(MANNAT_TAX_TRUNCATED.replace('SGST 6.00\nCGST 6.00', taxLines));
    assert.deepEqual(v.charges.map((c) => c.amount_paise), [1657, 1657], taxLines);
    assert.equal(v.amount_paise, 69600, taxLines);
  }
});

test('v1.10.9 guards: genuine no-tax, small-slab tax and partial tax stay untouched', () => {
  const noTax = parseReceiptText('Dhaba\nDal 1 100.00\nRoti 1 50.00\nSub Total 150.00\nGross Amount 150.00');
  assert.equal(noTax.amount_paise, 15000); // total == subtotal is right with no tax
  assert.equal(noTax.charges.length, 0);
  assert.equal(noTax.mismatch_paise, 0);
  const small = parseReceiptText('Cafe\nSandwich 1 140.00\nCoffee 1 100.00\nSub Total 240.00\nSGST 6.00\nCGST 6.00\nGross Amount 252.00');
  assert.deepEqual(small.charges.map((c) => [c.label, c.amount_paise]), [['SGST 2.5%', 600], ['CGST 2.5%', 600]]);
  assert.equal(small.amount_paise, 25200);
  // Partial-tax bill: gross reconciles with the small OCR tax, never snap.
  const partial = parseReceiptText(MANNAT_TAX_TRUNCATED.replace('Gross Amount 662.60', 'Gross Amount 674.60'));
  assert.deepEqual(partial.charges.map((c) => c.amount_paise), [600, 600]);
  assert.equal(partial.amount_paise, 67460);
  assert.equal(partial.mismatch_paise, 0);
  assert.equal(combineReceiptParses([partial]).amount_paise, 67460);
});

test('v1.10.9 voting: impossible total=subtotal variant loses to reconciled variant', () => {
  const good = parseReceiptText(MANNAT);
  const bad = {
    ok: true, amount_paise: 66260, description: 'Mannat Haveli', date: null,
    category: 'khana', confidence: 'high', reconciled: true,
    candidates: [{ amount_paise: 66260, kind: 'reconciled', score: 100 }],
    subtotal_paise: 66260, items: good.items,
    charges: [
      { kind: 'sgst', label: 'SGST', amount_paise: 600 },
      { kind: 'cgst', label: 'CGST', amount_paise: 600 },
    ],
    items_total_paise: 66260, charges_total_paise: 1200,
    computed_total_paise: 67460, mismatch_paise: -1200,
  };
  const combined = combineReceiptParses([bad, good]);
  assert.equal(combined.amount_paise, 69600);
  assert.deepEqual(combined.charges.map((c) => c.amount_paise), [1657, 1657]);
  assert.equal(combined.mismatch_paise, 26);
});
