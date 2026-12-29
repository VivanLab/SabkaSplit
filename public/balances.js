// SabkaSplit Balances helpers: hero state, settlement button ka sahi
// context (UPI hai ya nahi), member sorting + balance bar, aur amount ka
// size tier — taaki bada amount chhota font le, kabhi beech se tute nahi.
// Browser (window.TKBalances) aur Node tests dono me chalta hai.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKBalances = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  // Wahi UPI format jo server/QR flow manata hai — galat ID par QR/button
  // kabhi nahi banna chahiye.
  const validUpiId = (upiId) =>
    /^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/.test(String(upiId || '').trim());

  // Hero card: viewer ki position ek nazar me.
  function heroState(myNetPaise) {
    const net = Number(myNetPaise) || 0;
    if (net > 0) return { kind: 'owed', tone: 'pos', label: 'You are owed', amountPaise: net };
    if (net < 0) return { kind: 'owe', tone: 'neg', label: 'You owe', amountPaise: -net };
    return { kind: 'settled', tone: 'zero', label: 'All settled ✓', amountPaise: 0 };
  }

  // Bada amount = chhota font. ₹1,00,000+ par tier badhta hai; nowrap CSS
  // ke saath amount hamesha ek line me rehta hai.
  function amountSizeClass(paise) {
    const abs = Math.abs(Number(paise) || 0);
    if (abs >= 100_000_000_0) return 'amt-xxl'; // ₹1 crore+
    if (abs >= 100_000_000) return 'amt-xl'; // ₹10 lakh+
    if (abs >= 10_000_000) return 'amt-lg'; // ₹1 lakh+
    return '';
  }

  // Settlement card par kaunsa button? Galat vaada kabhi nahi:
  // - viewer pays + receiver UPI hai  -> Pay by UPI (QR/deep-link sheet)
  // - viewer pays + UPI nahi hai      -> Remind / Ask UPI + copy amount
  //   (Pay by UPI button bilkul nahi dikhega)
  // - viewer receives + apna UPI hai  -> Show QR
  // - viewer receives + UPI nahi hai  -> Add your UPI ID (Account edit)
  // - teesra banda                    -> koi button nahi, muted row
  // Pending confirmation ho to dobara pay wala button band — pehle
  // confirmation ka intezaar, duplicate payment ka risk nahi.
  function settlementAction({ payment, meId, receiverUpiId, viewerUpiId, pendingPaise = 0 } = {}) {
    const p = payment || {};
    const viewerPays = p.from_id === meId;
    const viewerReceives = p.to_id === meId;
    if (!viewerPays && !viewerReceives) {
      return { kind: 'none', label: '', message: '', thirdParty: true };
    }
    if (pendingPaise > 0) {
      return {
        kind: 'waiting', label: 'Waiting for confirmation', disabled: true,
        message: viewerReceives
          ? 'They marked it paid — confirm below when it reaches you.'
          : 'You marked it paid — waiting for them to confirm.',
      };
    }
    if (viewerPays) {
      return validUpiId(receiverUpiId)
        ? { kind: 'pay-upi', label: 'Pay by UPI', message: 'You pay' }
        : {
            kind: 'ask-upi', label: 'Remind / Ask UPI',
            message: "hasn't added a UPI ID yet", copyAmount: true,
          };
    }
    return validUpiId(viewerUpiId)
      ? { kind: 'show-qr', label: 'Show QR', message: 'You receive' }
      : {
          kind: 'add-upi', label: 'Add your UPI ID',
          message: 'Add your UPI ID so they can pay you by QR.',
        };
  }

  // Who pays whom ka order: pehle viewer ke payments (dena, phir lena),
  // phir baaki; har group me bada amount pehle.
  function sortPayments(payments, meId) {
    const rank = (p) => (p.from_id === meId ? 0 : p.to_id === meId ? 1 : 2);
    return [...(payments || [])].sort((a, b) =>
      rank(a) - rank(b) || b.amount_paise - a.amount_paise ||
      String(a.from_id).localeCompare(String(b.from_id)) ||
      String(a.to_id).localeCompare(String(b.to_id)));
  }

  // Member balances: pehle lene wale (gets, bada pehle), phir dene wale
  // (owes, bada pehle), settled sabse neeche.
  function sortMemberBalances(balances) {
    const rank = (net) => (net > 0 ? 0 : net < 0 ? 1 : 2);
    return [...(balances || [])].sort((a, b) =>
      rank(a.net_paise) - rank(b.net_paise) ||
      Math.abs(b.net_paise) - Math.abs(a.net_paise) ||
      String(a.member_id).localeCompare(String(b.member_id)));
  }

  // Balance bar ki chaudi: sabse bade balance ke hisaab se %. Chhota
  // balance bhi dikhe isliye nonzero par kam se kam 5%.
  function balanceBarPercent(netPaise, maxAbsPaise) {
    const net = Math.abs(Number(netPaise) || 0);
    const max = Math.abs(Number(maxAbsPaise) || 0);
    if (!net || !max) return 0;
    return Math.max(5, Math.min(100, Math.round(net / max * 100)));
  }

  // Donut chart shares: one-decimal percentages, largest-remainder so
  // displayed % always sum to exactly 100.0. Zero-value rows stay 0.
  function donutSegments(values) {
    const vals = (values || []).map((v) => Math.max(0, Number(v) || 0));
    const total = vals.reduce((a, b) => a + b, 0);
    if (!total) return vals.map(() => ({ percent: 0, start: 0 }));
    const raw = vals.map((v) => v / total * 1000);
    const tenths = raw.map(Math.floor);
    let left = 1000 - tenths.reduce((a, b) => a + b, 0);
    const order = raw.map((v, i) => [v - Math.floor(v), vals[i], i])
      .sort((a, b) => b[0] - a[0] || b[1] - a[1] || a[2] - b[2]);
    for (const [, , i] of order) { if (!left) break; if (vals[i] > 0) { tenths[i] += 1; left -= 1; } }
    let start = 0;
    return tenths.map((t) => {
      const seg = { percent: t / 10, start: start / 10 };
      start += t;
      return seg;
    });
  }

  // WhatsApp number normalize: India 10-digit (optional 0/91) ya
  // international +countrycode. Galat par null (button nahi banega).
  function normalizeMobileNumber(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    let v = raw.replace(/[\s().-]/g, '');
    if (v.startsWith('00')) v = '+' + v.slice(2);
    if (/^[6-9]\d{9}$/.test(v)) v = '+91' + v;
    else if (/^0[6-9]\d{9}$/.test(v)) v = '+91' + v.slice(1);
    else if (/^91[6-9]\d{9}$/.test(v)) v = '+' + v;
    return /^\+[1-9]\d{7,14}$/.test(v) ? v : null;
  }
  function whatsappLink(mobileNumber, message) {
    const normalized = normalizeMobileNumber(mobileNumber);
    if (!normalized) return null;
    return `https://wa.me/${normalized.slice(1)}?text=${encodeURIComponent(String(message || ''))}`;
  }

  return {
    validUpiId, normalizeMobileNumber, whatsappLink, heroState, amountSizeClass, settlementAction,
    sortPayments, sortMemberBalances, balanceBarPercent, donutSegments,
  };
});
