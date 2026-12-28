import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../public/update.js'); // globalThis.TKUpdate
const TKUpdate = globalThis.TKUpdate;
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');

test('update: version compare tk-v format me sahi hai', () => {
  assert.deepEqual(TKUpdate.parseVersion('tk-v1.10.10'), [1, 10, 10]);
  assert.equal(TKUpdate.compareVersions('tk-v1.10.10', 'tk-v1.10.6'), 1);
  assert.equal(TKUpdate.compareVersions('tk-v1.10.6', 'tk-v1.10.10'), -1);
  assert.equal(TKUpdate.compareVersions('tk-v2.0.0', 'tk-v1.99.99'), 1);
  assert.equal(TKUpdate.compareVersions('tk-v1.12.16', 'tk-v1.12.16'), 0);
  assert.equal(TKUpdate.compareVersions('tk-v1.12.16', 'tk-v1.10.10'), 1);
  assert.equal(TKUpdate.isNewerVersion('garbage', 'tk-v1.10.10'), false);
});

test('update: auto-refresh sirf safe moment par', () => {
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: false, online: true }), true);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 1, sheetOpen: false, online: true }), false);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: true, online: true }), false);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: false, online: false }), false);
});

test('refresh: home amount ke neeche labelled button, account version par bhi', () => {
  assert.ok(app.includes('class="home-balance"'));
  assert.ok(app.includes('class="refresh-app-btn${extraClass')); // shared helper
  assert.ok(app.includes('aria-label="Refresh app"'));
  assert.ok(app.includes("'⟳ Refresh'"));
  assert.ok(app.includes("'⟳ Refreshing…'"));
  assert.ok(app.includes('class="version-refresh"'));
  assert.match(css, /\.home-balance\{[^}]*flex-direction:column;align-items:flex-end/);
  assert.match(css, /\.refresh-app-btn\{[^}]*border-radius:999px/);
  assert.match(css, /\.refresh-app-btn:disabled/);
});

test('refresh: offline guard, SW update, sirf shell cache clear, queue safe', () => {
  assert.ok(app.includes("toast('No internet — refresh needs connection')"));
  assert.ok(app.includes('swRegistration.update()'));
  assert.ok(app.includes("postMessage({ type: 'SKIP_WAITING' })"));
  assert.ok(app.includes("keys.filter((k) => k.startsWith('tk-'))"));
  assert.ok(app.includes('location.reload()'));
  assert.ok(!app.includes('indexedDB.deleteDatabase'), 'offline queue delete nahi hoga');
  assert.ok(!app.includes('localStorage.clear()'), 'snapshot/login state clear nahi hoga');
  assert.ok(app.includes('if (state.refreshing) return;'), 'double-tap guard');
});

test('update: banner, config check load/visibility par, auto safe moment', () => {
  assert.ok(app.includes('New version available'));
  assert.ok(app.includes('id="update-refresh-btn"'));
  assert.ok(app.includes("fetch('/api/config?check=' + nowMs, { cache: 'no-store' })"));
  assert.ok(app.includes('noteServerVersion(data.version)'));
  assert.ok(app.includes('checkForAppUpdate();'));
  assert.ok(app.includes('canAutoRefreshNow()'));
  assert.ok(app.includes("document.querySelector('#sheet, #confirmwrap, #scan-source')"));
  assert.match(css, /\.updatebar\{/);
});

test('sw: skipWaiting, claim, old cache cleanup, HTML network-first, assets SWR', () => {
  assert.ok(sw.includes('self.skipWaiting()'));
  assert.ok(sw.includes('self.clients.claim()'));
  assert.ok(sw.includes("keys.filter((k) => k !== CACHE_VERSION)"));
  assert.ok(sw.includes("e.data?.type === 'SKIP_WAITING'"));
  assert.ok(sw.includes('async function networkFirst(request)'));
  assert.ok(sw.includes('async function staleWhileRevalidate(event)'));
  assert.ok(sw.includes("e.request.mode === 'navigate'"));
  assert.ok(sw.includes("url.pathname.startsWith('/api/')"));
  assert.ok(sw.includes("'/update.js?v=tk-v1.12.16'"));
});

test('headers/version: sw/html no-cache, versioned assets immutable, v1.10.8', () => {
  assert.ok(worker.includes("url.pathname === '/sw.js'"));
  assert.ok(worker.includes("'no-cache, no-store, must-revalidate'"));
  assert.ok(worker.includes("'service-worker-allowed', '/'"));
  assert.ok(worker.includes("'no-cache, must-revalidate'"));
  assert.ok(worker.includes("'public, max-age=31536000, immutable'"));
  assert.ok(app.includes("VERSION = 'tk-v1.12.16'"));
  assert.ok(worker.includes("APP_VERSION = 'tk-v1.12.16'"));
  assert.ok(index.includes('/update.js?v=tk-v1.12.16'));
  assert.ok(index.includes('/app.js?v=tk-v1.12.16'));
  assert.ok(sw.includes("CACHE_VERSION = 'tk-v1.12.16'"));
});

test('refresh: list ke andar + Activity header par bhi pill, shared helper', () => {
  // Ek hi helper, home/account/list/activity sab wahi use karte hain.
  assert.ok(app.includes('function refreshButtonHtml(extraClass'));
  assert.equal((app.match(/refreshButtonHtml\(/g) || []).length, 7); // def + home + list x2 + activity + account + admin
  // List entries view: balance line ke right.
  assert.ok(app.includes('class="balanceline-text"'));
  const bal = app.slice(app.indexOf('class="balanceline"'), app.indexOf('pendingMine.length'));
  assert.ok(bal.includes("refreshButtonHtml('refresh-right')"));
  // List subviews (Balances/Insights/History/Search): subhead ke right.
  const sub = app.slice(app.indexOf('class="subhead"'), app.indexOf('class="balanceline"'));
  assert.ok(sub.includes("refreshButtonHtml('refresh-right')"));
  // Activity header right.
  const act = app.slice(app.indexOf('function viewActivity'), app.indexOf('function viewAccount'));
  assert.ok(act.includes('activity-topline'));
  assert.ok(act.includes("refreshButtonHtml('refresh-right')"));
  // CSS: right-aligned, flex none, balance text shrink hota hai button nahi.
  assert.match(css, /\.refresh-app-btn\.refresh-right\{flex:none;margin-left:auto\}/);
  assert.match(css, /\.balanceline\{display:flex;align-items:center;gap:8px/);
  assert.match(css, /\.balanceline-text\{flex:1;min-width:0\}/);
  // Binding generic hai — naye button bhi fullAppRefresh se judte hain,
  // jo reload se pehle route save karta hai (wahi screen wapas).
  assert.ok(app.includes("querySelectorAll('.refresh-app-btn, #update-refresh-btn')"));
  const refreshBody = app.slice(app.indexOf('async function fullAppRefresh'));
  assert.ok(refreshBody.indexOf('saveRoute();') < refreshBody.indexOf('location.reload();'));
  assert.ok(app.includes("toast('No internet — refresh needs connection')"));
});

test('pull-to-refresh: lists + list andar, top par hi, data refresh bina reload', () => {
  assert.ok(app.includes('const PTR_THRESHOLD = 72'));
  assert.ok(app.includes('bindPullToRefresh();'));
  // Sirf Lists home aur list ke andar, scroll bilkul upar, sheet band.
  assert.ok(app.includes("state.tab === 'lists' || (state.tab === 'list' && !!state.list)"));
  assert.ok(app.includes('window.scrollY <= 0'));
  assert.ok(app.includes('!sheetIsOpen()'));
  // Indicator + teen haalat.
  assert.ok(app.includes("el.id = 'ptr-indicator'"));
  assert.ok(app.includes("'Release to refresh'"));
  assert.ok(app.includes("'Refreshing…'"));
  assert.match(css, /#ptr-indicator\{position:fixed/);
  // Data fresh (GET cache bypass), wahi screen/subview, full reload nahi.
  assert.ok(app.includes('await loadLists(true)'));
  assert.ok(app.includes('await openList(listId, { listTab, fresh: true })'));
  const ptr = app.slice(app.indexOf('async function pullRefreshData'), app.indexOf('function bindPullToRefresh'));
  assert.ok(!ptr.includes('location.reload'));
  assert.ok(ptr.includes('render();'));
  // Offline toast, tap-suppress taaki kheenchna entry tap na ban jaye.
  assert.ok(app.includes("toast('No internet — pull refresh needs connection')"));
  assert.ok(app.includes('ptrSuppressClickUntil'));
  // Horizontal/ulta scroll pull nahi banta.
  assert.ok(app.includes('Math.abs(dx) > dy'));
});
