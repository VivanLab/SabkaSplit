import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync('public/app.js','utf8');
const css=fs.readFileSync('public/style.css','utf8');
test('settle redesign: one-line header, gradient summary, compact cards/legend',()=>{
  for(const x of ['settle-topline','settle-title','settle-list-name','settle-summary','settle-summary-meta','bal-flow-compact','pay-cta']) assert.ok(app.includes(x),x);
  const list=app.slice(app.indexOf('function viewList()'),app.indexOf('function dateGroupLabel'));
  assert.ok(list.includes("state.listTab === 'balance'"));
  assert.ok(list.includes('id="back-entries" aria-label="Back to expenses"'));
  assert.ok(!list.slice(0,list.indexOf('  return `\n    <div class="stickyhead list-sticky"><div class="topline listtop">')).includes('← Expenses'));
  const bal=app.slice(app.indexOf('function paymentUpiStatus(d, p)'),app.indexOf('function viewInsights(d)'));
  for(const x of ['Total spent','Spent by you','Entries','People','data-pay=','data-remind-upi=','data-copy-amount=','data-show-qr=','data-add-upi=','data-confirm=','data-reject=','Mark paid another way','Member balances','Category balance']) assert.ok(bal.includes(x),x);
  assert.ok(!bal.includes('bal-stats') && !bal.includes('bal-stat-label'));
  assert.ok(app.includes("VERSION = 'ss-v1.12.29'"));
  for(const x of ['.settle-summary{','.settle-summary-meta{','.bal-flow-compact{','.donut-legend-main{flex-direction:row','.donut-legend-amt{flex-direction:row']) assert.ok(css.includes(x),x);
});
