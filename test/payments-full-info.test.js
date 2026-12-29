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
    'Add your UPI ID', 'Pending confirmation', 'Received ✓', 'Not received',
    'data-pay="${key}"', 'data-remind-upi="${key}"', 'data-show-qr="${key}"',
    'data-confirm="${d.list.id}|${s.id}"', 'data-reject="${d.list.id}|${s.id}"'])
    assert.ok(card.includes(x), x);
  const v = slice('function viewPayments()', 'async function loadActivity');
  for (const x of ['To confirm', 'To pay', 'To receive', 'Pending confirmation',
    'showList: true', 'no need to open the list']) assert.ok(v.includes(x), x);
  assert.ok(!v.includes('data-open-list-settle='), 'payments rows are not tap-into-list buttons');
  assert.ok(!app.includes('Tap to pay') && !app.includes('View payment options'));
  for (const x of ['parsePaymentKey', 'activateListContext(listId)',
    "returnTab: state.tab === 'payments' ? 'payments' : null",
    "settleAction(id, 'confirm', listId)", "settleAction(id, 'reject', listId)"])
    assert.ok(app.includes(x), x);
  assert.ok(css.includes('.payment-full-card .bal-person-text b{white-space:normal'));
  assert.ok(css.includes('.pay-meta{'));
});

test('payments other members: read-only info block, no duplicate user rows', () => {
  const v = slice('function otherSettlementInfoHtml', 'async function loadActivity');
  for (const x of ["Other members' settlements", 'Information only',
    'otherRows.push(row)', 'pendingOnly: true', 'otherSettlementInfoHtml(r.d, r.p'])
    assert.ok(v.includes(x), x);
  const info = slice('function otherSettlementInfoHtml', 'function viewPayments()');
  assert.ok(!info.includes('<button') && !info.includes('data-') && !info.includes('onclick'));
  assert.ok(v.includes('else otherRows.push(row)'));
  assert.ok(css.includes('.other-settlement-row{'));
});

test('mark paid: two warnings with amount/person/list, cancel before API', () => {
  const v = slice("document.getElementById('mark-paid').onclick", '// Receiver side:');
  for (const x of ['Mark this payment as paid?', 'Final confirmation',
    '${rs(payPaise)} paid to ${receiverName} in ${d.list.name}',
    'if (!warning1) return;', 'if (!warning2) return;'])
    assert.ok(v.includes(x), x);
  assert.ok(v.indexOf('warning1') < v.indexOf('/settlements'));
  assert.ok(v.indexOf('warning2') < v.indexOf('/settlements'));
});
