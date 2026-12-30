import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app=readAppSource(),css=readStyleSource();
test('lists home redesign markers',()=>{
 for(const x of ['home-summary','Overall balance','home-avatar','refresh-icon','home-list-card','settled-badge','home-new-list','Total spent']) assert.ok(app.includes(x),x);
 assert.ok(!app.slice(app.indexOf('function viewLists'),app.indexOf('function memberName')).includes('home-balance'));
 for(const x of ['.home-summary{','.home-list-stats{','.settled-badge{','overflow-wrap:anywhere']) assert.ok(css.includes(x),x);
 assert.ok(app.includes("VERSION = 'ss-v1.12.58'"));
});
test('list inside day total and camera kept',()=>{
 assert.ok(app.includes('day-total')); assert.ok(app.includes('scanbtn')||app.includes('camera'));
});
