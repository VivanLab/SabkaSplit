import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readAppSource, readWorkerSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/route.js'); // globalThis.TKRoute
const TKRoute = globalThis.TKRoute;
const app = readAppSource();
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = readWorkerSource();

test('route: har tab save/restore hota hai', () => {
  for (const tab of ['lists', 'friends', 'payments', 'activity', 'account']) {
    const saved = TKRoute.routeFromState({ tab, list: { list: { id: 'old-list' } }, listTab: 'balance' }, 120);
    assert.equal(saved.tab, tab);
    assert.equal(saved.listId, null, 'tab par purani list chipki nahi rehni chahiye');
    assert.deepEqual(TKRoute.normalizeRoute(JSON.parse(JSON.stringify(saved))), saved);
  }
});

test('route: list + subview (balances/insights/history/search) restore', () => {
  for (const listTab of ['entries', 'balance', 'insights', 'history', 'search']) {
    const saved = TKRoute.routeFromState(
      { tab: 'list', list: { list: { id: 'jibhi' } }, listTab }, 340);
    assert.deepEqual(saved, { tab: 'list', listId: 'jibhi', cashbookId: null, cashbookView: 'home', cashDay: null, cashFrom: null, cashTo: null, listTab, scrollY: 340 });
    const { route, staleList } = TKRoute.resolveRoute(saved, [{ id: 'jibhi' }]);
    assert.equal(staleList, false);
    assert.deepEqual(route, saved);
  }
});

test('route: deleted/no-access list par home fallback', () => {
  const saved = { tab: 'list', listId: 'gayab', listTab: 'balance', scrollY: 200 };
  const { route, staleList } = TKRoute.resolveRoute(saved, [{ id: 'jibhi' }]);
  assert.equal(staleList, true);
  assert.deepEqual(route, TKRoute.DEFAULT_ROUTE);
});

test('route: kharab saved data home par jata hai, list bina id nahi khulti', () => {
  assert.deepEqual(TKRoute.normalizeRoute(null), TKRoute.DEFAULT_ROUTE);
  assert.deepEqual(TKRoute.normalizeRoute('junk'), TKRoute.DEFAULT_ROUTE);
  assert.deepEqual(TKRoute.normalizeRoute({ tab: 'list', listId: null }), TKRoute.DEFAULT_ROUTE);
  assert.deepEqual(TKRoute.normalizeRoute({ tab: 'hacker', scrollY: -5 }), TKRoute.DEFAULT_ROUTE);
  assert.equal(TKRoute.normalizeRoute({ tab: 'list', listId: 'x', listTab: 'junk' }).listTab, 'entries');
});

test('route: refresh wahi screen rakhta hai — snapshot list screen nahi banati', () => {
  // Purana bug: boot me `if (state.list) state.tab = 'list'` tha.
  assert.ok(!app.includes("if (state.list) state.tab = 'list'"));
  assert.ok(app.includes('applyRoute(savedRoute, { fromSnapshot: true })'));
  assert.ok(app.includes('persistRouteOnRender();'));
  // Refresh button reload se pehle current route save karta hai.
  const refreshBody = app.slice(app.indexOf('async function fullAppRefresh'));
  assert.ok(refreshBody.indexOf('saveRoute();') < refreshBody.indexOf('location.reload();'));
  // Stale list par toast ke saath home.
  assert.ok(app.includes("toast('That list is no longer available')"));
  // Logout par route saaf.
  assert.ok(app.includes('clearSnapshot(); clearRoute();'));
});

test('route: version markers ss-v1.12.78', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.79'"));
  assert.ok(worker.includes("APP_VERSION = 'ss-v1.12.79'"));
  assert.ok(index.includes('/route.js?v=ss-v1.12.79'));
  assert.ok(index.includes('/app.js?v=ss-v1.12.79'));
  assert.ok(sw.includes("CACHE_VERSION = 'ss-v1.12.79'"));
  assert.ok(sw.includes("'/route.js?v=ss-v1.12.79'"));
});

test('route: cashbook day page + report range refresh par restore', () => {
  const saved = TKRoute.routeFromState({ tab: 'cashbook', openCashbookId: 'book1',
    cashbookView: 'day', cashReportDay: '2026-12-31',
    cashFrom: '2026-12-01', cashTo: '2026-12-31' }, 0);
  assert.equal(saved.cashbookView, 'day');
  assert.equal(saved.cashDay, '2026-12-31');
  assert.deepEqual(TKRoute.normalizeRoute(JSON.parse(JSON.stringify(saved))), saved);
  assert.equal(TKRoute.normalizeRoute({ tab: 'cashbook', cashbookView: 'day',
    cashDay: 'junk' }).cashbookView, 'home', 'kharab date day page nahi kholta');
  assert.match(app, /state\.cashReportDay = r\.cashDay/, 'boot day restore');
});
