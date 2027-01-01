import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app=readAppSource();
const css=readStyleSource();
test('settle redesign: one-line header, gradient summary, compact cards/legend',()=>{
  for(const x of ['settle-topline','settle-title','settle-list-name','settle-summary','settle-summary-meta','bal-flow-compact','pay-cta']) assert.ok(app.includes(x),x);
  const list=app.slice(app.indexOf('function viewList()'),app.indexOf('function dateGroupLabel'));
  assert.ok(list.includes("state.listTab === 'balance'"));
  assert.ok(list.includes('id="back-entries" aria-label="Back to expenses"'));
  assert.ok(!list.slice(0,list.indexOf('  return `\n    <div class="stickyhead list-sticky"><div class="topline listtop">')).includes('← Expenses'));
  const bal=app.slice(app.indexOf('function paymentUpiStatus(d, p)'),app.indexOf('function viewInsights(d)'));
  for(const x of ['Total spent','Spent by you','Entries','People','data-pay=','data-remind-upi=','data-copy-amount=','data-show-qr=','data-add-upi=','data-mark-settled=','data-settlement-detail=','Mark paid another way','Settled payments','Member balances','Category balance']) assert.ok(bal.includes(x),x);
  assert.ok(!bal.includes('bal-stats') && !bal.includes('bal-stat-label'));
  assert.ok(app.includes('Raise objection') && app.includes('objection-banner'));
  assert.ok(app.includes("VERSION = 'ss-v1.12.74'"));
  for(const x of ['.settle-summary{','.settle-summary-meta{','.bal-flow-compact{','.donut-legend-main{flex-direction:row','.donut-legend-amt{flex-direction:row']) assert.ok(css.includes(x),x);
});

test('settle sheet: professional English, QR only when UPI exists, WhatsApp ask only when missing',()=>{
  const pay=app.slice(app.indexOf('function openPaySheet'),app.indexOf('function openReceiveQrSheet'));
  for(const x of ['Change amount for part payment','Scan with any UPI app','Exact amount prefilled','Please verify','Already paid?','mark settled','Ask on WhatsApp','Copy reminder']) assert.ok(pay.includes(x),x);
  for(const x of ['Amount badlo','part payment ke liye','hisaab yahin','Group kharcha','bilkul free']) assert.ok(!app.includes(x),x);
  const card=app.slice(app.indexOf('function settlementPaymentCard'),app.indexOf('function viewBalance(d)'));
  const payUpi=card.slice(card.indexOf("action.kind === 'pay-upi'"),card.indexOf("action.kind === 'ask-upi'"));
  assert.ok(payUpi.includes('Pay by UPI') && payUpi.includes('Copy amount') && payUpi.includes('Mark paid another way'));
  assert.ok(!payUpi.includes('Ask on WhatsApp') && !payUpi.includes('Remind / Ask UPI'));
  const askUpi=card.slice(card.indexOf("action.kind === 'ask-upi'"),card.indexOf("action.kind === 'show-qr'"));
  assert.ok(askUpi.includes('Ask on WhatsApp'));
  for(const x of ['.settle-sheet .upi-hero{','.upi-qr-section','.upi-id-row{','.upi-missing-card{','.upi-part-main{']) assert.ok(css.includes(x),x);
});
