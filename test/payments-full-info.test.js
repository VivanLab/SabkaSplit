import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync('public/app.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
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
