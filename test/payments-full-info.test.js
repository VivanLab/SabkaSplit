import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app = readAppSource();
const css = readStyleSource();
const slice = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));

test('payments full info: inline who/list/UPI/actions, no list tap needed', () => {
  const card = slice('function paymentUpiStatus(d, p)', 'function viewBalance(d)');
  for (const x of ['List: <b>', 'UPI ID added', 'UPI ID not added yet', 'Pay by UPI',
    'Remind / Ask UPI', 'Copy amount', 'Mark paid another way', 'Show QR',
    'Add your UPI ID', 'Mark settled', 'data-mark-settled="${key}"',
    'data-pay="${key}"', 'data-remind-upi="${key}"', 'data-show-qr="${key}"'])
    assert.ok(card.includes(x), x);
  const v = slice('function viewPayments()', 'async function loadActivity');
  for (const x of ['Objection raised', 'To pay', 'To receive', 'Settled payments',
    'showList: true', 'no need to open the list']) assert.ok(v.includes(x), x);
  assert.ok(!v.includes('Pending confirmation') && !v.includes('To confirm'));
  assert.ok(!v.includes('data-open-list-settle='), 'payments rows are not tap-into-list buttons');
  assert.ok(!app.includes('Tap to pay') && !app.includes('View payment options'));
  for (const x of ['parsePaymentKey', 'activateListContext(listId)',
    "returnTab: state.tab === 'payments' ? 'payments' : null",
    'bindSettlementActions($app)', 'openSettlementDetail'])
    assert.ok(app.includes(x), x);
  assert.ok(css.includes('.payment-full-card .bal-person-text b{white-space:normal'));
  assert.ok(css.includes('.pay-meta{'));
});

test('payments other members: info block with only View/Raise objection for settled rows', () => {
  const v = slice('function otherSettlementInfoHtml', 'async function loadActivity');
  for (const x of ["Other members' settlements", 'raise an objection if one is wrong',
    'otherRows.push(row)', 'otherSettlementInfoHtml(r.d, r.p, r.settled || null)'])
    assert.ok(v.includes(x), x);
  const info = slice('function otherSettlementInfoHtml', 'function viewPayments()');
  assert.ok(info.includes('data-settlement-detail'));
  assert.ok(info.includes('Raise objection') && info.includes('View objection'));
  assert.ok(!info.includes('data-pay') && !info.includes('data-mark-settled')
    && !info.includes('Pay by UPI') && !info.includes('Mark settled'));
  assert.ok(v.includes('else otherRows.push(row)'));
  assert.ok(css.includes('.other-settlement-row{'));
});

test('mark settled: two warnings with amount/person/list, cancel before API', () => {
  const v = slice('async function markSettlementWithWarnings', 'function openMarkSettledSheet');
  for (const x of ['Mark this payment as settled?', 'Final confirmation',
    'from ${fromName} to ${toName} in ${d.list.name}',
    'Balances will update immediately', 'raise an objection',
    'if (!warning1) return false;', 'if (!warning2) return false;'])
    assert.ok(v.includes(x), x);
  assert.ok(v.indexOf('warning1') < v.indexOf('/settlements'));
  assert.ok(v.indexOf('warning2') < v.indexOf('/settlements'));
  const paySheet = slice("document.getElementById('mark-paid').onclick", '// Receiver side:');
  assert.ok(paySheet.includes('markSettlementWithWarnings'));
});
