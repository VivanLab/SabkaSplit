import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app=readAppSource();
const css=readStyleSource();
test('search first in compact sticky header, removed from menu',()=>{
 const row=app.slice(app.indexOf('mainbtns mainbtns-4'),app.indexOf('filter-chip-row'));
 assert.ok(row.indexOf('id="search-btn"')<row.indexOf('id="settle-btn"'));
 assert.ok(row.indexOf('id="settle-btn"')<row.indexOf('id="category-filter-btn"'));
 assert.ok(!app.includes('data-menu="search"'));
 assert.ok(app.includes("on('search-btn'"));
 assert.ok(app.indexOf('list-sticky')<app.indexOf('id="search-btn"'));
 assert.ok(css.includes('.mainbtns.mainbtns-4{grid-template-columns:.82fr 1fr .82fr 1.12fr'));
 assert.ok(css.includes('.mainbtns.mainbtns-4 .btn{white-space:normal;overflow:visible;text-overflow:clip'));
 assert.ok(app.includes("VERSION = 'ss-v1.12.67'"));
});
