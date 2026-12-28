// SabkaSplit category filter helpers (browser + Node tests).
(function (root) {
  function categoryStats(entries) {
    const by = new Map();
    for (const e of entries || []) {
      const key = e.category || 'other';
      const row = by.get(key) || { category: key, count: 0, total_paise: 0 };
      row.count += 1;
      row.total_paise += Math.abs(Number(e.amount_paise) || 0);
      by.set(key, row);
    }
    return [...by.values()].sort((a, b) => b.total_paise - a.total_paise || b.count - a.count || a.category.localeCompare(b.category));
  }
  function filterByCategory(entries, category) {
    return category ? (entries || []).filter((e) => (e.category || 'other') === category) : [...(entries || [])];
  }
  const api = { categoryStats, filterByCategory };
  if (root) root.TKCategoryFilter = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
