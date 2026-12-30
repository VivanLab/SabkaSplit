import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app = readAppSource();
const css = readStyleSource();
const slice = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));

test('p1 friends: Safe Chat header, no username/Payments, round search, compact cards, menu Remove, invite', () => {
  const v = slice('function viewFriends()', 'function openAddFriendToListSheet');
  for (const x of ['friends-topline', 'Safe Chat', 'friend-search-box', 'id="friend-q"',
    'id="friend-search-btn"', 'friend-card', 'friend-balance',
    'friend-settled', 'Settled ✓', 'data-friend-menu=', 'data-friend-menu-panel=',
    'data-friend-addlist=', 'data-friend-remove=', 'Remove friend', 'invite-card', 'id="invite-friends-btn"',
    'data-friend-req=', 'data-friend-accept=', 'data-friend-reject=']) assert.ok(v.includes(x), x);
  // Remove sirf menu ke andar, card par seedha nahi
  assert.ok(v.indexOf('friend-menu') < v.indexOf('data-friend-remove='));
  assert.ok(!v.includes('friendactions'));
  assert.ok(!v.includes('username-card') && !v.includes('Your username') && !v.includes('goto-payments'));
  const account = slice('function viewAccount()', 'async function loadActivity');
  assert.ok(account.includes('id="goto-payments"') && account.includes('<b>Payments</b>'));
  assert.equal((app.match(/upi-safety-note/g) || []).length, 2);
  assert.ok(app.includes('This amount goes directly from one UPI account to the other. SabkaSplit is not involved in the payment, which is why it is 100% safe.'));
  // username ke neeche extra note card nahi; search result card sirf result par
  assert.ok(!v.includes('Ask your friend for their SabkaSplit username'));
  assert.ok(v.includes("${r ? `<div class=\"card friend-search-note\">"));
  // outside-tap close existing global handler se
  assert.ok(app.includes("'#menu-btn, #detail-menu-btn, .friend-menu, [data-friend-menu], .admin-menu, [data-admin-menu]'"));
  assert.ok(app.includes("querySelectorAll('.friend-menu:not([hidden])')"));
  for (const x of ['.friend-search-box{', '.friend-card{', '.friend-menu{', '.invite-card{'])
    assert.ok(css.includes(x), x);
});

test('p1 payments: blue summary, full inline payment info, sticky+refresh', () => {
  const v = slice('function viewPayments()', 'async function loadActivity');
  for (const x of ['payments-sticky', 'refreshButtonHtml()', 'payments-summary', 'Total to pay',
    'to confirm', 'To confirm', 'To pay', 'To receive', 'Pending confirmation',
    'settlementPaymentCard(r.d, r.p, r.pendingPaise, { showList: true })',
    'pendingSettlementCard(r.d, r.s, { showList: true })', 'Full payment options are shown here']) assert.ok(v.includes(x), x);
  assert.ok(app.includes("openList(id, { listTab: 'balance' })"));
  assert.ok(app.includes("state.listTab = 'balance'"));
  for (const x of ['.payments-summary{', '.confirm-card{', '.payment-full-card{', '.pay-meta{'])
    assert.ok(css.includes(x), x);
  assert.ok(css.includes('border-left:5px solid var(--accent)'));
});

test('p1 search: one-line header, round box+clear X, chips same filter state, count/total', () => {
  const list = slice('function viewList()', 'function dateGroupLabel');
  for (const x of ['search-topline', 'search-title', 'search-list-name', 'id="back-entries"'])
    assert.ok(list.includes(x), x);
  const v = slice('function viewEntries(d, showSearch)', '// ---------- Balances');
  for (const x of ['search-box', 'id="search"', 'id="search-clear"', 'search-chips',
    'data-search-cat=', 'search-result-line', 'results', 'Total']) assert.ok(v.includes(x), x);
  assert.ok(!v.includes('<select id="search-cat">'));
  // chips wahi state likhte hain jo category filter use karta hai
  assert.ok(app.includes('state.searchCat = b.dataset.searchCat'));
  assert.ok(app.includes('state.categoryFilter = state.searchCat'));
  for (const x of ['.search-box{', '.search-clear{', '.search-chips{', '.search-chip.on{', '.search-result-line{'])
    assert.ok(css.includes(x), x);
});

test('p1 empty states unified: icon circle + line + orange CTA where action exists', () => {
  assert.ok(app.includes('function emptyState('));
  assert.ok((app.match(/emptyState\(/g) || []).length >= 6);
  for (const x of ['empty-state-ic', 'empty-state-cta', 'id="empty-add-expense"',
    'id="empty-friend-search"', 'id="empty-goto-lists"', 'data-clear-search-filter'])
    assert.ok(app.includes(x), x);
  for (const x of ['.empty-state{', '.empty-state-ic{', 'border-radius:50%'])
    assert.ok(css.includes(x), x);
});

test('p1 version ss-v1.12.58, entry sheet markers untouched', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.58'"));
  assert.ok(css.includes('ss-v1.12.26 P1 design batch'));
  assert.ok(app.includes('openEntrySheet'));
});
