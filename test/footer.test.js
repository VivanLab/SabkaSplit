import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');

test('footer: floating pill nav, SVG icons, active pill, badge, aria', () => {
  for (const marker of [
    'bottombar floating-nav', 'aria-label="Primary"', 'navItem(\'lists\', \'Lists\', chatUnreadTotal()',
    'navItem(\'friends\', \'Safe Chat\'', 'navItem(\'activity\', \'Activity\')',
    'navItem(\'account\', \'Account\')', 'class="navicon"', 'class="navlabel"',
    'class="navbadge"', 'aria-current="page"', 'stroke="currentColor"',
    'NAV_ICONS = {', 'lists: navIcon', 'friends: navIcon',
    'activity: navIcon', 'account: navIcon', 'camera: navIcon',
  ]) assert.ok(app.includes(marker), `app.js me ${marker}`);
  assert.ok(!app.includes('📋<br>Lists'), 'purana emoji footer gaya');
  assert.ok(!app.includes('👥<br>Friends'), 'purana emoji footer gaya');
  assert.ok(!app.includes('🕘<br>Activity'), 'purana emoji footer gaya');
  assert.ok(!app.includes('👤<br>Account'), 'purana emoji footer gaya');
  assert.match(css, /\.bottombar\.floating-nav\{[^}]*border-radius:26px/);
  assert.match(css, /\.bottombar\.floating-nav\{[^}]*backdrop-filter:blur\(18px\)/);
  assert.match(css, /\.bottombar\.floating-nav\{[^}]*bottom:calc\(10px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.bottombar \.navitem\.on\{[^}]*background:var\(--brand-soft\)/);
  assert.match(css, /\.bottombar \.navitem\{[^}]*min-height:52px/);
  assert.match(css, /\.bottombar \.navitem:active\{[^}]*transform:scale\(\.96\)/);
});

test('footer: centre + raised gradient circle, label kata nahi, context waisa hi', () => {
  for (const marker of [
    'id="nav-plus"', 'class="pluscircle"', 'class="pluslabel"',
    "label: 'Expense', title: 'Add expense to this list'",
    "label: 'Friend', title: 'Add a friend by username'",
    "label: 'List', title: 'Create a new list'",
    "if (state.tab === 'list' && state.list) openEntrySheet();",
    "else if (state.tab === 'friends')",
    'else createList();',
  ]) assert.ok(app.includes(marker), `app.js me ${marker}`);
  assert.match(css, /\.bottombar \.plus\{[^}]*min-height:58px/);
  assert.match(css, /\.bottombar \.plus\{[^}]*overflow:visible/);
  assert.match(css, /\.bottombar \.pluscircle\{[^}]*background:var\(--cta-grad-bright\)/);
  assert.match(css, /\.bottombar \.pluscircle\{[^}]*color:#fff/);
  assert.match(css, /\.bottombar \.pluscircle\{[^}]*transform:translateY\(-15px\)/);
  assert.match(css, /\.bottombar \.pluslabel\{[^}]*white-space:nowrap/);
  assert.match(css, /\.bottombar\.floating-nav\{[^}]*overflow:visible/);
});

test('footer: content/scan/toast footer ke peeche nahi chhupte, version markers', () => {
  assert.match(css, /body\{padding-bottom:calc\(112px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(css, /\.addbar\{bottom:calc\(98px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.addbar \.scanbtn\{[^}]*width:52px;height:52px;min-height:52px/);
  assert.match(css, /#toast\{bottom:calc\(112px \+ env\(safe-area-inset-bottom\)\)\}/);
  assert.match(css, /html\[data-theme="dark"\] \.bottombar\.floating-nav/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)/);
  assert.ok(app.includes("VERSION = 'ss-v1.12.42'"));
  assert.ok(worker.includes("APP_VERSION = 'ss-v1.12.42'"));
  assert.ok(index.includes('/app.js?v=ss-v1.12.42'));
  assert.ok(index.includes('/style.css?v=ss-v1.12.42'));
  assert.ok(sw.includes("CACHE_VERSION = 'ss-v1.12.42'"));
});
