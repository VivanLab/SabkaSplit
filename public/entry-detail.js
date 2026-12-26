// SabkaSplit entry detail helpers (v1.10.10): purani entry par click
// karne se saved sab kuch read-only dikhta hai — participants, unke
// shares/percent/exact ₹, viewer ka lent/borrowed, created/edited.
// Browser (window.TKEntryDetail) aur Node tests dono me chalta hai.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKEntryDetail = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const SPLIT_LABELS = {
    shares: 'Split by shares',
    equal: 'Split equally',
    exact: 'Exact amounts',
    percent: 'Split by percent',
  };
  const splitTypeLabel = (t) => SPLIT_LABELS[t] || 'Split by shares';
  const typeLabel = (t) => ({ expense: 'Expense', income: 'Income', transfer: 'Transfer' }[t] || 'Expense');

  const trimNum = (n) => {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  };

  // Ek participant ke hisse ka label: shares me "1x share", percent me
  // "40%", exact me "Exact", equal me "Equal share".
  function shareLabel(split, splitType) {
    if (!split) return '';
    if (splitType === 'percent') return `${trimNum(split.shares)}%`;
    if (splitType === 'exact') return 'Exact';
    if (splitType === 'equal') return 'Equal share';
    const shares = Number(split.shares);
    if (!isFinite(shares) || shares <= 0) return '1x share';
    return `${trimNum(shares)}x share${shares === 1 ? '' : 's'}`;
  }

  // Viewer par is entry ka asar (balances wala hi hisaab): positive =
  // lena hai, negative = dena hai.
  function viewerEffect(entry, meId) {
    const share = (entry.splits || []).find((s) => s.member_id === meId)?.amount_paise || 0;
    if (entry.type === 'income') return (entry.payer_id === meId ? -entry.amount_paise : 0) + share;
    return (entry.payer_id === meId ? entry.amount_paise : 0) - share;
  }
  function viewerLabel(entry, meId) {
    const effect = viewerEffect(entry, meId);
    if (!effect) return { label: 'Settled for you', amount_paise: 0, tone: 'zero' };
    if (entry.type === 'income') {
      return effect > 0
        ? { label: 'You are owed', amount_paise: effect, tone: 'pos' }
        : { label: 'You owe', amount_paise: -effect, tone: 'neg' };
    }
    return effect > 0
      ? { label: 'You lent', amount_paise: effect, tone: 'pos' }
      : { label: 'You borrowed', amount_paise: -effect, tone: 'neg' };
  }

  // Participants: payer pehle, baaki members ke order me. Har row me
  // naam, YOU/payer pehchan, share label aur exact ₹ hissa.
  function participants(entry, members, meId) {
    const byId = new Map((members || []).map((m) => [m.id, m]));
    const order = new Map((members || []).map((m, i) => [m.id, i]));
    return [...(entry.splits || [])]
      .sort((a, b) => (b.member_id === entry.payer_id) - (a.member_id === entry.payer_id)
        || (order.get(a.member_id) ?? 99) - (order.get(b.member_id) ?? 99))
      .map((s) => ({
        member_id: s.member_id,
        name: byId.get(s.member_id)?.name || '?',
        is_you: s.member_id === meId,
        is_payer: s.member_id === entry.payer_id,
        amount_paise: s.amount_paise,
        share_label: shareLabel(s, entry.split_type),
      }));
  }

  // Created/edited audit lines — jo data hai wahi, guess kuch nahi.
  // Pending offline entry me created_by/at nahi hota, line khali rehti hai.
  function auditLines(entry) {
    const lines = [];
    if (entry.created_at) {
      lines.push({ kind: 'created', actor_id: entry.created_by || null, at: entry.created_at });
    }
    if (entry.updated_at && entry.created_at && entry.updated_at > entry.created_at + 1000) {
      lines.push({ kind: 'edited', actor_id: null, at: entry.updated_at });
    }
    return lines;
  }

  return { splitTypeLabel, typeLabel, shareLabel, viewerEffect, viewerLabel, participants, auditLines };
});
