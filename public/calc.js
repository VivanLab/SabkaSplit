// SabkaSplit amount calculator: safe expression parser for the entry
// sheet amount field (150+155+160, 696÷3, 100+50×2 …). eval kabhi nahi —
// a tiny recursive-descent parser with proper ×/÷ precedence.
// Works in the browser (window.TKCalc) and in Node tests (module.exports).
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKCalc = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const MAX_PAISE = 100_000_000_00; // ₹10 crore cap — server wala hi niyam
  const ERRORS = {
    empty: 'Enter an amount',
    invalid: 'That calculation does not look right — check it and try again',
    incomplete: 'Finish the calculation first',
    'div-zero': 'Cannot divide by zero',
    negative: 'Amount cannot be negative',
    'too-large': 'Amount is too large',
  };

  // "₹1,000 + 50×2" / "696÷3" / "100-20" -> tokens. x/X bhi × mana jata hai
  // (keyboard par × nahi hota), par sirf do numbers ke beech.
  function tokenize(raw) {
    // "100 200" do alag number hain — space hatakar 100200 nahi banana.
    if (/\d[ \t]+\d/.test(String(raw ?? ''))) return { error: 'invalid' };
    let s = String(raw ?? '')
      .replace(/[₹\s]/g, '')
      .replace(/,/g, '') // Indian grouping: 1,00,000
      .replace(/[−–—]/g, '-')
      .replace(/÷/g, '/')
      .replace(/[×✕✖]/g, '*')
      .replace(/(\d)[xX](?=[\d.])/g, '$1*');
    if (!s) return { error: 'empty' };
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/[0-9.]/.test(c)) {
        let j = i;
        let dots = 0;
        while (j < s.length && /[0-9.]/.test(s[j])) {
          if (s[j] === '.') dots++;
          j++;
        }
        const text = s.slice(i, j);
        if (dots > 1 || text === '.') return { error: 'invalid' };
        tokens.push({ type: 'num', value: parseFloat(text) });
        i = j;
      } else if ('+-*/()'.includes(c)) {
        tokens.push({ type: c });
        i++;
      } else {
        return { error: 'invalid' };
      }
    }
    return { tokens };
  }

  // Expression hai ya seedha amount? Koi operator/bracket ho to hisaab hai —
  // "150+", "100+abc", "-50" bhi, taaki save par saaf error mile.
  function isExpression(raw) {
    const s = String(raw ?? '').replace(/[₹,\s]/g, '');
    return /[+\-*/×÷()]/.test(s) || /\d[xX][\d.(]/.test(s);
  }

  // { ok:true, paise, value } | { ok:false, error:'div-zero'|…, message }
  function evaluateExpression(raw) {
    const fail = (error) => ({ ok: false, error, message: ERRORS[error] || ERRORS.invalid });
    const { tokens, error } = tokenize(raw);
    if (error) return fail(error);
    if (!tokens.length) return fail('empty');
    // Aakhiri token operator/'(' hai = hisaab adhoora hai (150+).
    const last = tokens[tokens.length - 1];
    if ('+-*/('.includes(last.type)) return fail('incomplete');

    let pos = 0;
    const peek = () => tokens[pos];
    class CalcError extends Error {
      constructor(code) { super(code); this.code = code; }
    }
    function parseExpr() {
      let value = parseTerm();
      while (peek() && (peek().type === '+' || peek().type === '-')) {
        const op = tokens[pos++].type;
        const rhs = parseTerm();
        value = op === '+' ? value + rhs : value - rhs;
      }
      return value;
    }
    function parseTerm() {
      let value = parseFactor();
      while (peek() && (peek().type === '*' || peek().type === '/')) {
        const op = tokens[pos++].type;
        const rhs = parseFactor();
        if (op === '/') {
          if (rhs === 0) throw new CalcError('div-zero');
          value /= rhs;
        } else value *= rhs;
      }
      return value;
    }
    function parseFactor() {
      const t = peek();
      if (!t) throw new CalcError('incomplete');
      if (t.type === '-') { pos++; return -parseFactor(); }
      if (t.type === '+') { pos++; return parseFactor(); }
      if (t.type === '(') {
        pos++;
        const value = parseExpr();
        if (!peek() || peek().type !== ')') throw new CalcError('invalid');
        pos++;
        return value;
      }
      if (t.type === 'num') { pos++; return t.value; }
      throw new CalcError('invalid');
    }

    let value;
    try {
      value = parseExpr();
      if (pos !== tokens.length) return fail('invalid'); // bacha hua junk, jaise 100 200
    } catch (e) {
      return fail(e instanceof CalcError ? e.code : 'invalid');
    }
    if (!Number.isFinite(value)) return fail('invalid');
    if (value < 0) return fail('negative');
    const paise = Math.round(value * 100);
    if (paise > MAX_PAISE) return fail('too-large');
    return { ok: true, paise, value: paise / 100 };
  }

  // Amount field ka current text -> paise (expression ho to hisaab karke).
  // Khali/galat par 0 — preview ke liye; save par evaluateExpression se
  // pakka error message milta hai.
  function amountToPaise(raw) {
    const r = evaluateExpression(raw);
    return r.ok ? r.paise : 0;
  }

  return { evaluateExpression, isExpression, amountToPaise, MAX_PAISE };
});
