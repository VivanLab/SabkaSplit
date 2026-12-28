import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../public/category-filter.js');
const F = globalThis.TKCategoryFilter;
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const entries = [
  { category: 'khana', amount_paise: 14000 },
  { category: 'travel', amount_paise: 16500 },
  { category: 'khana', amount_paise: 54000 },
  { category: '', amount_paise: 1000 },
];
test('category filter: present categories counts/totals sorted', () => {
  assert.deepEqual(F.categoryStats(entries), [
    { category: 'khana', count: 2, total_paise: 68000 },
    { category: 'travel', count: 1, total_paise: 16500 },
    { category: 'other', count: 1, total_paise: 1000 },
  ]);
});
test('category filter: select filters, all restores', () => {
  assert.equal(F.filterByCategory(entries, 'khana').length, 2);
  assert.equal(F.filterByCategory(entries, '').length, 4);
  assert.equal(F.filterByCategory(entries, 'other').length, 1);
});
test('category filter: compact third header tab, picker, clear chip, sticky', () => {
  for (const marker of ['mainbtns mainbtns-3', 'id="settle-btn"', 'id="balances-btn"',
    'id="category-filter-btn"', 'openCategoryFilterPicker', 'All categories',
    'data-filter-category', 'id="clear-category-filter"', '✕ Clear',
    "state.categoryFilter = ''", 'categoryStats(d.entries)'])
    assert.ok(app.includes(marker), marker);
  assert.ok(app.indexOf('list-sticky') < app.indexOf('id="category-filter-btn"'));
  assert.ok(app.indexOf('id="category-filter-btn"') < app.indexOf('${inner}`;'));
  assert.ok(css.includes('.mainbtns-3{grid-template-columns:'));
  assert.ok(css.includes('.filter-chip{'));
  assert.ok(index.includes('/category-filter.js?v=tk-v1.12.13'));
  assert.ok(sw.includes("'/category-filter.js?v=tk-v1.12.13'"));
  assert.ok(app.includes("VERSION = 'tk-v1.12.13'"));
});
