// SabkaSplit update helpers. Browser (window.SSUpdate) + Node tests.
// TKUpdate alias purane shell ke liye rakha hai; version prefix ab ss- hai.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) { root.SSUpdate = api; root.TKUpdate = api; }
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  function parseVersion(value) {
    const m = String(value || '').trim().match(/(?:^|[^0-9])(\d+)\.(\d+)\.(\d+)(?:$|[^0-9])/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }

  function compareVersions(a, b) {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (!left || !right) return 0;
    for (let i = 0; i < 3; i += 1) {
      if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
    }
    return 0;
  }

  function isNewerVersion(candidate, current) {
    return compareVersions(candidate, current) > 0;
  }

  // Auto-refresh sirf safe moment par: offline queue khali ho aur koi
  // sheet/entry form khula na ho. Warna banner dikhega, user khud tap karega.
  function canAutoRefresh({ pendingCount = 0, sheetOpen = false, online = true } = {}) {
    return online === true && Number(pendingCount || 0) === 0 && !sheetOpen;
  }

  return { parseVersion, compareVersions, isNewerVersion, canAutoRefresh };
});
