// SabkaSplit route persistence. Browser (window.TKRoute) + Node tests.
// Refresh/reload par user jahan tha wahin rahe — snapshot me padi purani
// list apne aap nahi khulni chahiye. Route alag se save hota hai:
// tab + list id + list ke andar ka subview + scroll position.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKRoute = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const TABS = ['lists', 'list', 'friends', 'payments', 'activity', 'admin', 'account'];
  const LIST_TABS = ['entries', 'balance', 'insights', 'history', 'search', 'chat'];
  const DEFAULT_ROUTE = { tab: 'lists', listId: null, listTab: 'entries', scrollY: 0 };

  function normalizeRoute(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_ROUTE };
    const tab = TABS.includes(raw.tab) ? raw.tab : 'lists';
    const listId = (typeof raw.listId === 'string' && raw.listId) ? raw.listId
      : (typeof raw.listId === 'number' && Number.isFinite(raw.listId)) ? String(raw.listId)
      : null;
    // List tab bina list id ke matlab nahi rakhta — home par bhejo.
    if (tab === 'list' && !listId) return { ...DEFAULT_ROUTE };
    return {
      tab,
      listId: tab === 'list' ? listId : null,
      listTab: LIST_TABS.includes(raw.listTab) ? raw.listTab : 'entries',
      scrollY: Number.isFinite(raw.scrollY) && raw.scrollY > 0 ? Math.round(raw.scrollY) : 0,
    };
  }

  function routeFromState(state, scrollY) {
    if (!state) return { ...DEFAULT_ROUTE };
    return normalizeRoute({
      tab: state.tab,
      listId: state.tab === 'list' ? state.list?.list?.id : null,
      listTab: state.listTab,
      scrollY,
    });
  }

  function routeKey(route) {
    const r = normalizeRoute(route);
    return [r.tab, r.listId || '', r.tab === 'list' ? r.listTab : ''].join('|');
  }

  // Saved list ab user ki lists me hai ya nahi. Nahi hai (delete ho gayi /
  // access gaya) to home fallback — purani list zabardasti nahi khulegi.
  function resolveRoute(route, lists) {
    const r = normalizeRoute(route);
    if (r.tab !== 'list') return { route: r, staleList: false };
    const exists = Array.isArray(lists) && lists.some((l) => String(l.id) === String(r.listId));
    if (exists) return { route: r, staleList: false };
    return { route: { ...DEFAULT_ROUTE }, staleList: true };
  }

  return { TABS, LIST_TABS, DEFAULT_ROUTE, normalizeRoute, routeFromState, routeKey, resolveRoute };
});
