import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readAppSource, readStyleSource, readWorkerSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/update.js'); // globalThis.SSUpdate (+ TKUpdate alias)
const TKUpdate = globalThis.SSUpdate;
const app = readAppSource() + readFileSync(new URL('../public/cashbook.js', import.meta.url), 'utf8');
const css = readStyleSource();
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = readWorkerSource();

test('update: version compare ss-v format me sahi hai', () => {
  assert.deepEqual(TKUpdate.parseVersion('ss-v1.10.10'), [1, 10, 10]);
  assert.equal(TKUpdate.compareVersions('ss-v1.10.10', 'ss-v1.10.6'), 1);
  assert.equal(TKUpdate.compareVersions('ss-v1.10.6', 'ss-v1.10.10'), -1);
  assert.equal(TKUpdate.compareVersions('ss-v2.0.0', 'ss-v1.99.99'), 1);
  assert.equal(TKUpdate.compareVersions('ss-v1.12.44', 'ss-v1.12.44'), 0);
  assert.equal(TKUpdate.compareVersions('ss-v1.12.44', 'ss-v1.10.10'), 1);
  assert.equal(TKUpdate.isNewerVersion('garbage', 'ss-v1.10.10'), false);
  assert.equal(TKUpdate.compareVersions('ss-v1.12.44', 'tk-v1.12.28'), 1);
  assert.equal(TKUpdate.isNewerVersion('ss-v1.12.44', 'tk-v1.12.28'), true);
  assert.equal(globalThis.TKUpdate, TKUpdate);
});

test('update: auto-refresh sirf safe moment par', () => {
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: false, online: true }), true);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 1, sheetOpen: false, online: true }), false);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: true, online: true }), false);
  assert.equal(TKUpdate.canAutoRefresh({ pendingCount: 0, sheetOpen: false, online: false }), false);
});

test('refresh: har jagah ek jaisa circular SVG button, account version par bhi', () => {
  assert.ok(app.includes('refresh-icon'));
  assert.ok(app.includes('class="refresh-app-btn refresh-icon${extraClass')); // shared helper
  assert.ok(app.includes("'Refresh app'"));
  assert.ok(app.includes('refresh-icon-svg'));
  assert.ok(app.includes('aria-hidden="true"'));
  assert.ok(app.includes("'Refreshing app'"));
  assert.ok(!app.includes('⟳'), 'font glyph refresh icon nahi rahega');
  assert.ok(app.includes('class="version-refresh"'));
  assert.match(css, /\.refresh-app-btn\{[^}]*width:40px;height:40px[^}]*border-radius:50%/);
  assert.match(css, /\.refresh-app-btn\.is-refreshing \.refresh-icon-svg\{animation:refresh-spin/);
  assert.match(css, /@keyframes refresh-spin/);
  assert.match(css, /\.refresh-app-btn:disabled/);
});

test('refresh: offline guard, SW update, sirf shell cache clear, queue safe', () => {
  assert.ok(app.includes("toast('No internet — refresh needs connection')"));
  assert.ok(app.includes('swRegistration.update()'));
  assert.ok(app.includes("postMessage({ type: 'SKIP_WAITING' })"));
  assert.ok(app.includes("keys.filter((k) => /^(?:ss|tk)-v\\d/.test(k))"));
  assert.ok(app.includes('location.reload()'));
  assert.ok(!app.includes('indexedDB.deleteDatabase'), 'offline queue delete nahi hoga');
  assert.ok(!app.includes('localStorage.clear()'), 'snapshot/login state clear nahi hoga');
  assert.ok(app.includes('if (state.refreshing) return;'), 'double-tap guard');
});

test('update: banner, config check load/visibility par, auto safe moment', () => {
  assert.ok(app.includes('New version available'));
  assert.ok(app.includes("refreshButtonHtml('', 'update-refresh-btn')"));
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
  assert.ok(sw.includes("'/update.js?v=ss-v1.12.44'"));
});

test('headers/version: sw/html no-cache, versioned assets immutable, v1.10.8', () => {
  assert.ok(worker.includes("url.pathname === '/sw.js'"));
  assert.ok(worker.includes("'no-cache, no-store, must-revalidate'"));
  assert.ok(worker.includes("'service-worker-allowed', '/'"));
  assert.ok(worker.includes("'no-cache, must-revalidate'"));
  assert.ok(worker.includes("'public, max-age=31536000, immutable'"));
  assert.ok(app.includes("VERSION = 'ss-v1.12.44'"));
  assert.ok(worker.includes("APP_VERSION = 'ss-v1.12.44'"));
  assert.ok(index.includes('/update.js?v=ss-v1.12.44'));
  assert.ok(index.includes('/app.js?v=ss-v1.12.44'));
  assert.ok(sw.includes("CACHE_VERSION = 'ss-v1.12.44'"));
});

test('refresh: list ke andar + Activity header par bhi pill, shared helper', () => {
  // Ek hi helper, home/account/list/activity sab wahi use karte hain.
  assert.ok(app.includes('function refreshButtonHtml(extraClass'));
  assert.equal((app.match(/refreshButtonHtml\(/g) || []).length, 13); // def + update banner + headers incl. cashbook list/book + list subview + account info + admin
  // List entries view: balance line ke right.
  assert.ok(app.includes('class="balanceline-text"'));
  const bal = app.slice(app.indexOf('class="balanceline"'), app.indexOf('pendingMine.length'));
  assert.ok(bal.includes('refreshButtonHtml()'));
  // List subviews (Balances/Insights/History/Search): subhead ke right.
  const sub = app.slice(app.indexOf('class="subhead"'), app.indexOf('class="balanceline"'));
  assert.ok(sub.includes("refreshButtonHtml('refresh-right')"));
  // Activity header right.
  const act = app.slice(app.indexOf('function viewActivity'), app.indexOf('function viewAccount'));
  assert.ok(act.includes('activity-topline'));
  assert.ok(act.includes('refreshButtonHtml()')); // shared circular button, wahi refresh handler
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

test('pull-to-refresh hata diya: scroll normal, Refresh button rehta hai', () => {
  assert.ok(!app.includes('bindPullToRefresh'));
  assert.ok(!app.includes('pullRefreshData'));
  assert.ok(!app.includes('ptr-indicator'));
  assert.ok(!css.includes('#ptr-indicator'));
  assert.ok(app.includes('function refreshButtonHtml(extraClass'));
  assert.ok(app.includes('refreshButtonHtml()'));
  assert.ok(!app.includes('⟳'));
});
