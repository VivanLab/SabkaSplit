// SabkaSplit receipt parser: turns OCR text from a bill photo into entry
// fields (amount, description, date, category). Pure text logic, no network —
// the photo is OCR'd on the phone and never uploaded. Works in the browser
// (window.TKReceipt) and in Node tests (module.exports).
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKReceipt = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const CATEGORY_WORDS = [
    ['fuel', ['petrol','diesel','fuel','cng','pump','filling station']],
    ['groceries', ['kirana','grocery','groceries','provision','vegetables','sabzi','milk','dairy','supermarket','bigbasket','blinkit','zepto']],
    ['bills', ['electricity','electric bill','water bill','gas bill','lpg','broadband','wifi','internet','recharge','utility']],
    ['education', ['school','college','tuition','coaching','stationery','books','admission']],
    ['gifts', ['gift','gifts','tohfa','shagun']],
    ['health', ['pharmacy','medical','chemist','hospital','clinic','diagnostic','lab']],
    ['khana', ['restaurant','dhaba','haveli','cafe','coffee','pizza','burger','food','kitchen','bakery','sweets','mithai','chai','tea','paratha','diner','eatery','biryani','thali']],
    ['stay', ['hotel','resort','homestay','lodge','inn','rooms','stay','airbnb','oyo','guest house']],
    ['travel', ['cab','taxi','toll','parking','airlines','railway','irctc','uber','ola','rapido','metro']],
    ['shopping', ['mart','store','shop','bazaar','market','mall','garments','textiles','electronics']],
    ['work', ['office','printing','xerox','courier','business']],
    ['fees', ['fees','fee','penalty','challan','service charge']],
    ['fun', ['cinema','movie','theatre','theater','pvr','inox','game','park']],
  ];

  function suggestCategory(text) {
    const t = String(text || '').toLowerCase();
    for (const [key, words] of CATEGORY_WORDS) {
      if (words.some((w) => new RegExp(`\\b${w}\\b`).test(t))) return key;
    }
    return 'other';
  }

  // Amounts in a line: 1,234.50 / 1234 / ₹500 / Rs. 500.00 — as paise.
  // Detailed form keeps the raw shape: money on Indian bills is almost
  // always decimal (696.00) or comma-grouped, while PIN codes, HSN codes,
  // bill numbers etc. are bare integers — that distinction is what stops
  // a PIN code (140114) being read as the bill total.
  function amountsDetailed(line) {
    const out = [];
    const re = /(₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\s*\.\s*\d{2}|\d+,\d{2}\b|\d+)/gi;
    let m;
    while ((m = re.exec(line)) !== null) {
      const raw = m[2];
      const moneyShaped = raw.includes('.') || raw.includes(',') || Boolean(m[1]);
      // Skip long digit runs (phone numbers, GSTIN fragments, invoice ids)
      // and bare years.
      if (!moneyShaped && raw.length > 7) continue;
      // "50,00" is a decimal comma; "1,160" is thousands grouping.
      const norm = /^\d+,\d{2}$/.test(raw) ? raw.replace(',', '.') : raw.replace(/[,\s]/g, '');
      const value = parseFloat(norm);
      if (!isFinite(value) || value <= 0) continue;
      if (Number.isInteger(value) && value >= 2015 && value <= 2035 && !m[1]) continue;
      out.push({ paise: Math.round(value * 100), raw, moneyShaped, index: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  function amountsInLine(line) {
    return amountsDetailed(line).map((a) => a.paise);
  }
  // Plausible as an unlabelled amount: money-shaped, or a modest bare
  // integer. A bare integer above 9999 (PIN code, HSN, bill/KOT number)
  // is never trusted without a total label next to it.
  function plausibleUnlabelled(a) {
    return a.moneyShaped || a.paise <= 999900;
  }

  const SKIP_LINE = /(gstin|gst\s*no|phone|mobile|\bmob\b|\btel\b|invoice\s*(no|#)|bill\s*(no|#|:)|order\s*(no|#)|\bkot\b|\buid\b|table|qty|quantity|hsn|sac|cgst|sgst|igst|vat|tax\s*invoice|original|duplicate|customer|address|\bdist\.?\b|\bpin\s*(code)?\b|khasra|www\.|@|fssai|cin\b)/i;
  // The amount we want is the bill TOTAL (final payable, GST/taxes included),
  // never the subtotal or an item price. Label priority, best first:
  // OCR-tolerant: Gross/Gr0ss/Gro55, Amount/Am0unt, Total/Tota1, Payable/Payab1e.
  const TOTAL_RANKS = [
    /gr[a@]nd\s*tota[l1]|gr[0o][s5]{2}\s*tota[l1]/i,
    /gr[0o][s5]{2}\s*am[0o]unt|final\s*am[0o]unt|net\s*payab[l1]e/i,
    /tota[l1]\s*payab[l1]e|am[0o]unt\s*payab[l1]e|payab[l1]e\s*am[0o]unt/i,
    /am[0o]unt\s*due|balance\s*due|tota[l1]\s*due/i,
    /net\s*(am[0o]unt|tota[l1])/i,
    /tota[l1]\s*am[0o]unt|bill\s*am[0o]unt/i,
    /\btota[l1]\b/i,
  ];
  const SUBTOTAL_RE = /(?:sub|sb|fsb|fib|suh|5ub|oub|gob|pom)\s*-?\s*(?:tota[l1\]]|tall|tot\b)/i;
  // Lines that must never be taken as the total, even if they say "total".
  const NOT_TOTAL = /(sub\s*-?\s*total|cgst|sgst|igst|\bgst\b|vat|\btax\b|discount|round\s*off|\bchange\b|tendered|cash|paid|qty|items?|savings?|mrp)/i;

  function totalRank(line) {
    if (SUBTOTAL_RE.test(line)) return -1;
    // "Amount Payable" etc. stay valid even though NOT_TOTAL blocks "paid";
    // cash/change/tax lines never count.
    const payable = /payable/i.test(line);
    if (!payable && NOT_TOTAL.test(line)) return -1;
    if (payable && /(cash|change|tendered)/i.test(line)) return -1;
    for (let r = 0; r < TOTAL_RANKS.length; r++) if (TOTAL_RANKS[r].test(line)) return r;
    return -1;
  }

  const inRange = (a) => a.paise >= 100 && a.paise <= 1000000000; // ₹1 .. ₹1 crore
  // On a labelled line prefer the money-shaped figure (696.00); a bare
  // integer there is usually a qty/count printed before the amount.
  function pickLabelledAmount(detailed) {
    const ok = detailed.filter(inRange);
    if (!ok.length) return null;
    const money = ok.filter((a) => a.moneyShaped);
    const pool = money.length ? money : ok;
    return pool[pool.length - 1].paise;
  }

  // Tax line classification, OCR-tolerant: SGST may read S65T/SG51/565T,
  // CGST may read [6ST/C65T. Returns 'sgst' | 'cgst' | 'igst' | 'tax' | null.
  function taxKind(line) {
    if (/gstin/i.test(line)) return null;
    const t = line.toLowerCase().replace(/[\[\]]/g, 'c');
    if (/igst|i65t/.test(t)) return 'igst';
    if (/sgst|s65t|sg51|565t|s6st|5gst/.test(t)) return 'sgst';
    if (/cgst|c65t|c6st|lgst/.test(t)) return 'cgst';
    if (/[sc]g[s5]t/.test(t)) return 'sgst';
    if (/\bgst\b|\bvat\b|service\s*tax/.test(t)) return 'tax';
    return null;
  }
  // Last money figure on a tax line ("SGST2.5% 16.57" -> 16.57, not 2.5).
  function taxAmount(line) {
    const money = amountsDetailed(line).filter((a) => a.moneyShaped && inRange(a));
    if (!money.length) return null;
    const amt = money[money.length - 1].paise;
    return amt < 10000000 ? amt : null;
  }
  // GST arithmetic referee (v1.10.9). SGST/CGST are equal halves of a
  // standard slab (total 5/12/18/28% -> halves 2.5/6/9/14%). OCR can
  // truncate a half ("16.57" -> "6.00" / "6.57") in BOTH lines, so the
  // equal-halves check alone cannot catch it. Snap to a slab only with
  // evidence: implied rate near a slab, a printed rate on the label, a
  // gross total that implies a slab, digit-truncation shape, or an
  // impossible bill (tax > 0 but total == subtotal) with the OCR half
  // far below the smallest slab. A genuine partial-tax bill whose gross
  // reconciles with the small OCR tax is never snapped.
  const GST_HALF_SLABS = [2.5, 6, 9, 14];
  function slabExpected(subtotal, rate) { return Math.round(subtotal * rate / 100); }
  function digitsOf(paise) {
    return String(Math.floor(paise / 100)) + String(Math.abs(paise) % 100).padStart(2, '0');
  }
  function isSuffixTruncation(ocr, expected) {
    const o = digitsOf(ocr); const e = digitsOf(expected);
    return o !== e && o.length >= 3 && e.endsWith(o); // 6.57 -> 16.57
  }
  function refereeTaxHalf({ half, subtotal, gross = null, otherCharges = 0, labelRate = null }) {
    if (!half || half <= 0 || !subtotal || subtotal <= 0) return null;
    const implied = half / subtotal * 100;
    const nearest = GST_HALF_SLABS.reduce((best, r) =>
      Math.abs(r - implied) < Math.abs(best - implied) ? r : best, GST_HALF_SLABS[0]);
    const snap = (rate) => ({ amount_paise: slabExpected(subtotal, rate), rate });
    // Printed rate on the label ("SGST 2.5% 6.00"): the rate is the truth,
    // the amount was truncated. A total-slab label ("SGST5% 15.57") means
    // half of it, unless the amount itself matches the full rate.
    if (labelRate) {
      let rate = null;
      if (GST_HALF_SLABS.includes(labelRate)) rate = labelRate;
      else if (GST_HALF_SLABS.includes(labelRate / 2)
        && Math.abs(half - slabExpected(subtotal, labelRate / 2)) < Math.abs(half - slabExpected(subtotal, labelRate))) {
        rate = labelRate / 2;
      }
      if (rate) {
        const expected = slabExpected(subtotal, rate);
        if (Math.abs(expected - half) <= Math.max(200, expected * 0.1)) return snap(rate);
        if (half < expected && (isSuffixTruncation(half, expected) || half <= expected * 0.65)) return snap(rate);
      }
    }
    // Implied rate near a standard slab (15.57 on 662.60 = 2.35% -> 2.5%).
    const nearestExpected = slabExpected(subtotal, nearest);
    if (Math.abs(nearest - implied) <= 0.4
      && Math.abs(nearestExpected - half) <= Math.max(200, nearestExpected * 0.1)) return snap(nearest);
    // Gross total implies the tax: (gross - subtotal - other charges) / 2.
    if (gross && gross > subtotal) {
      const impliedHalf = (gross - subtotal - otherCharges) / 2;
      for (const rate of GST_HALF_SLABS) {
        const expected = slabExpected(subtotal, rate);
        if (Math.abs(impliedHalf - expected) <= Math.max(100, expected * 0.03)) return snap(rate);
      }
      return null; // gross reconciles with a non-slab tax: genuine, keep OCR
    }
    // Digit-truncation shape against some slab (6.57 is 16.57 minus "1").
    for (const rate of GST_HALF_SLABS) {
      const expected = slabExpected(subtotal, rate);
      if (half < expected && isSuffixTruncation(half, expected)) return snap(rate);
    }
    // Impossible bill: tax lines exist but total == subtotal (or gross
    // missing) and the OCR half is far below the smallest slab, round-
    // rupee shaped like a truncation ("6.00" on 662.60 = 0.9%). The
    // smallest slab is the only sane reading: 16.57, total 696.
    if ((!gross || gross <= subtotal) && implied < 1.6) {
      const expected = slabExpected(subtotal, GST_HALF_SLABS[0]);
      if (half <= expected * 0.65 && (half % 100 === 0 || isSuffixTruncation(half, expected))) {
        return snap(GST_HALF_SLABS[0]);
      }
    }
    return null;
  }
  // SGST and CGST are always equal halves in India: if OCR drops a digit
  // from one ("CGST 6.57" for 16.57) or loses a line entirely, trust the
  // larger/seen half and double it — after the slab referee above.
  function totalTax(lines, subtotal = null, gross = null) {
    const seen = {};
    const labelRates = {};
    let generic = 0;
    for (const line of lines) {
      const kind = taxKind(line);
      if (!kind) continue;
      const amt = taxAmount(line);
      if (amt === null) continue;
      if (kind === 'tax') generic += amt;
      else {
        seen[kind] = Math.max(seen[kind] || 0, amt);
        const pct = line.match(/(\d+(?:\.\d+)?)\s*%/);
        if (pct && (kind === 'sgst' || kind === 'cgst')) labelRates[kind] = Number(pct[1]);
      }
    }
    let tax = generic + (seen.igst || 0);
    const half = Math.max(seen.sgst || 0, seen.cgst || 0);
    if (half) {
      const referee = refereeTaxHalf({
        half, subtotal: subtotal ?? findSubtotal(lines), gross,
        otherCharges: generic + (seen.igst || 0),
        labelRate: labelRates.sgst ?? labelRates.cgst ?? null,
      });
      tax += (referee ? referee.amount_paise : half) * 2;
    }
    return tax > 0 ? tax : null;
  }
  function findSubtotal(lines) {
    let subtotal = null;
    for (const line of lines) {
      if (SUBTOTAL_RE.test(line)) {
        const amt = pickLabelledAmount(amountsDetailed(line));
        if (amt !== null) subtotal = amt;
      }
    }
    return subtotal;
  }
  // Joined qty+rate: "Paneer Paratha 1160.00 160.00" — OCR glued the qty
  // "1" onto the rate "160.00". A figure that is a single digit prefixed
  // to another figure on the same line is never a real amount.
  function joinedQtySuspects(detailed) {
    const raws = detailed.map((a) => a.raw.replace(/[,\s]/g, ''));
    const bad = new Set();
    detailed.forEach((a, i) => {
      const raw = raws[i];
      // Only before the last figure: joined qty sits in the Rate column,
      // the real Amount is last ("Tea 3 50.00 150.00" is legit, 150 is last).
      if (i < detailed.length - 1 && /^[1-9]\d+\.\d{2}$/.test(raw) &&
          raws.some((r, j) => j !== i && raw.slice(1) === r)) bad.add(i);
    });
    return bad;
  }
  // Sum of the item Amount column (last money figure per item row, before
  // the subtotal/tax/total block). Mannat: 150+155+160+150+47.60 = 662.60,
  // which reconstructs the subtotal even when that line is shadow-garbled.
  function itemSum(lines) {
    let sum = 0;
    let rows = 0;
    for (const line of lines) {
      if (SUBTOTAL_RE.test(line) || taxKind(line) || totalRank(line) >= 0) break;
      if (SKIP_LINE.test(line) || /qty|rate|amount/i.test(line) && /item/i.test(line)) continue;
      if (!/[A-Za-z]{3}/.test(line)) continue;
      if (/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(line)) continue; // date line
      const detailed = amountsDetailed(line);
      const bad = joinedQtySuspects(detailed);
      const money = detailed.filter((a, i) => !bad.has(i) && inRange(a) && plausibleUnlabelled(a));
      if (!money.length) continue;
      // Item row: a money-shaped amount, or (dhaba-style) a bare amount
      // after item words. Header/address numbers are not money-shaped.
      const last = money[money.length - 1];
      if (!last.moneyShaped && (money.length > 1 || last.paise < 1000)) continue;
      sum += last.paise;
      rows++;
    }
    return rows >= 2 ? sum : null;
  }
  // Expected final total from arithmetic on the bill itself:
  // subtotal + taxes, or item-column sum + taxes when subtotal is garbled.
  function expectedTotal(lines, gross = null) {
    const subtotal = findSubtotal(lines);
    const tax = totalTax(lines, subtotal, gross);
    const items = itemSum(lines);
    if (subtotal !== null && tax !== null) return subtotal + tax;
    if (items !== null && tax !== null) {
      // Only trust the item sum if it roughly matches a seen subtotal
      // (or none was seen) — a partial item read must not shrink the total.
      if (subtotal === null || Math.abs(items - subtotal) <= Math.max(200, subtotal * 0.02)) return items + tax;
      return subtotal + tax;
    }
    return null;
  }

  function buildCandidates({ labelled, expected, items, subtotal, tax, largest }) {
    const pool = [];
    const add = (amount, kind, score) => {
      if (!amount || amount < 500) return;
      const near = pool.find((c) => Math.abs(c.amount_paise - amount) <= 100);
      if (near) { if (score > near.score) { near.score = score; near.kind = kind; near.amount_paise = amount; } return; }
      pool.push({ amount_paise: amount, kind, score });
    };
    if (expected !== null) add(Math.round(expected / 100) * 100, 'reconciled', 100);
    for (const c of labelled) {
      // With tax on the bill, a "total" at/below the subtotal is a misread
      // (gross line lost, subtotal picked up) — heavily penalise it.
      const impossible = tax && subtotal !== null && c.amount <= subtotal;
      add(c.amount, 'labelled', 82 - c.rank * 5 - (impossible ? 55 : 0));
    }
    if (items !== null && tax !== null) add(Math.round((items + tax) / 100) * 100, 'items+tax', 88);
    if (items !== null) add(items, 'items', tax ? 20 : 55);
    if (subtotal !== null) add(subtotal, 'subtotal', tax ? 8 : 42);
    if (largest) add(largest, 'largest', 25);
    return pool.sort((a, b) => b.score - a.score).slice(0, 5);
  }

  function findAmount(lines) {
    const labelled = []; // {rank, amount, index}
    let largest = null;  // fallback: biggest plausible amount
    lines.forEach((line, i) => {
      const detailed = amountsDetailed(line);
      const rank = totalRank(line);
      if (rank >= 0) {
        let amount = pickLabelledAmount(detailed);
        if (amount === null && i + 1 < lines.length && totalRank(lines[i + 1]) < 0 && !SKIP_LINE.test(lines[i + 1])) {
          amount = pickLabelledAmount(amountsDetailed(lines[i + 1]).filter(plausibleUnlabelled));
        }
        if (amount !== null) labelled.push({ rank, amount, index: i });
      }
      if (SKIP_LINE.test(line) || NOT_TOTAL.test(line) || taxKind(line) || /%/.test(line)) return;
      const bad = joinedQtySuspects(detailed);
      detailed.forEach((a, j) => {
        if (bad.has(j) || !inRange(a) || !plausibleUnlabelled(a)) return;
        if (largest === null || a.paise > largest) largest = a.paise;
      });
    });
    const subtotal = findSubtotal(lines);
    const bestLabelled = labelled.length
      ? [...labelled].sort((a, b) => a.rank - b.rank || b.amount - a.amount)[0].amount : null;
    const expected = expectedTotal(lines, bestLabelled);
    const items = itemSum(lines);
    const tax = totalTax(lines, subtotal, bestLabelled);
    const candidates = buildCandidates({ labelled, expected, items, subtotal, tax, largest });
    const extra = { candidates, subtotal_paise: subtotal, tax_paise: tax, item_sum_paise: items,
      labelled_paise: labelled.length ? [...labelled].sort((a, b) => a.rank - b.rank)[0].amount : null };
    if (expected !== null) {
      // Strong reconciliation: bill arithmetic beats any single OCR figure.
      // A labelled candidate within tolerance (rounding/discount) is kept;
      // anything further out is an OCR misread — use the reconciled total.
      const tolerance = Math.max(1000, expected * 0.05);
      // A labelled figure at/below the subtotal can never be the total
      // when tax is charged — that was the 662.60-as-total bug: within
      // tolerance of subtotal+tax, so it used to win.
      const matching = labelled.filter((c) => Math.abs(c.amount - expected) <= tolerance
        && !(tax && subtotal !== null && c.amount <= subtotal && expected > subtotal))
        .sort((a, b) => a.rank - b.rank || b.index - a.index);
      if (matching.length) return { amount_paise: matching[0].amount, confidence: 'high', reconciled: true, ...extra };
      return { amount_paise: Math.round(expected / 100) * 100, confidence: 'medium', reconciled: true, ...extra };
    }
    if (labelled.length) {
      labelled.sort((a, b) => a.rank - b.rank || b.amount - a.amount || b.index - a.index);
      const best = labelled[0];
      // A "total" far above the item column with no tax to explain it is
      // likely a joined qty/rate misread; the item sum is closer to truth.
      if (items !== null && best.amount > items * 1.4) {
        return { amount_paise: items, confidence: 'medium', reconciled: false, ...extra };
      }
      return { amount_paise: best.amount, confidence: 'high', reconciled: false, ...extra };
    }
    if (items !== null) {
      // No total/tax read at all: item-column sum is the best estimate
      // (may miss GST — hence medium confidence, user checks).
      if (largest === null || largest <= items * 1.35) {
        return { amount_paise: Math.max(items, largest || 0) === items ? items : largest, confidence: 'medium', reconciled: false, ...extra };
      }
      return { amount_paise: items, confidence: 'medium', reconciled: false, ...extra };
    }
    if (largest) return { amount_paise: largest, confidence: 'medium', reconciled: false, ...extra };
    return { amount_paise: null, confidence: 'low', reconciled: false, ...extra };
  }

  const GENERIC_LINE = /^(retail\s+invoice|tax\s+invoice|invoice|bill|receipt|cash\s+memo|welcome|thank|restaurant|hotel)$/i;
  // OCR gibberish merchant ("7 Rae Vt Fia Joc"): digit-led, many tiny
  // fragments, or almost no vowels. Better blank than gibberish filled.
  function isGibberishMerchant(name) {
    const clean = String(name || '').trim();
    if (!clean) return true;
    if (/^\d/.test(clean)) return true;
    const words = clean.split(/\s+/);
    const short = words.filter((w) => w.replace(/[^A-Za-z]/g, '').length <= 2).length;
    if (words.length >= 3 && short >= Math.ceil(words.length / 2)) return true;
    const letters = clean.replace(/[^A-Za-z]/g, '');
    if (letters.length < 3) return true;
    const vowels = (letters.match(/[aeiou]/gi) || []).length;
    if (vowels / letters.length < 0.18) return true;
    if (/\b(retail|tax)\s+invoice\b/i.test(clean)) return true;
    if (/\b(item|qty|rate|amount|invoice)\b/i.test(clean)) return true;
    if (words.length === 1 && letters.length < 5) return true;
    if (words.length >= 2 && words.every((w) => w.replace(/[^A-Za-z]/g, '').length <= 3)) return true;
    return false;
  }
  function findMerchant(lines) {
    const candidates = [];
    for (const line of lines.slice(0, 8)) {
      let clean = line.replace(/[^A-Za-z0-9&'.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean.length < 3 || clean.length > 48) continue;
      if (SKIP_LINE.test(line)) continue;
      // Bill/Time/Date/Table/UID metadata is never the merchant, even when
      // OCR garbles it ("Bll Rbolol 8 Time 17-54" for Bill RB050278).
      if (/\b(bill|bll|time|date|table|uid|kot|invoice|cashier|steward)\b/i.test(line)) continue;
      if (/\b\d{1,2}[-:]\d{2}\b/.test(line)) continue;
      if (/\b[A-Za-z]{1,3}\d{4,}\b/.test(line)) continue;
      if (GENERIC_LINE.test(clean)) continue;
      clean = clean.replace(/\b(retail|tax)\s+invoice\b/gi, ' ').replace(/\s+/g, ' ').trim();
      if (clean.length < 3) continue;
      if (/\b(pvt|ltd|group of|khasra|road|nagar|dist)\b/i.test(clean)) continue;
      if (!/[A-Za-z]{3}/.test(clean)) continue;
      if (/\d{5,}/.test(clean)) continue;
      if (amountsDetailed(line).some((a) => a.moneyShaped)) continue; // item/price line, not a name
      const dashParts = clean.split(/\s+-\s+/);
      const hadDash = dashParts.length > 1 && dashParts[0].split(' ').length >= 2;
      if (hadDash) clean = dashParts[0];
      const titled = clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
      if (isGibberishMerchant(titled)) continue;
      const score = (/\b(haveli|restaurant|hotel|dhaba|cafe|kitchen|resort|bakery|sweets)\b/i.test(clean) ? 40 : 0)
        + (line === line.toUpperCase() ? 8 : 0) + Math.min(clean.length, 24);
      candidates.push({ name: titled, hadDash, score });
    }
    if (!candidates.length) return '';
    candidates.sort((a, b) => b.score - a.score);
    const first = candidates[0];
    if (first.hadDash) {
      const words = new Set(first.name.toLowerCase().split(' '));
      const plainer = candidates.slice(1).find((c) => !c.hadDash &&
        c.name.toLowerCase().split(' ').some((w) => words.has(w)));
      if (plainer) return plainer.name;
    }
    return first.name;
  }

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function validDate(y, mo, d) {
    if (y < 100) y += 2000;
    if (y < 2015 || y > 2035 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function findDate(text) {
    let m = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    if (m) { const d = validDate(+m[1], +m[2], +m[3]); if (d) return d; }
    m = text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
    if (m) { const d = validDate(+m[3], +m[2], +m[1]); if (d) return d; } // Indian bills: DD/MM/YYYY
    m = text.match(/\b(\d{1,2})[\s\-](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s\-,]+(\d{2,4})\b/i);
    if (m) { const d = validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]); if (d) return d; }
    m = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
    if (m) { const d = validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]); if (d) return d; }
    return null;
  }


  // ---------- Itemised receipt parsing (v1.10) ----------
  function cleanItemName(raw) {
    let name = String(raw || '')
      .replace(/[₹|\\/_~^=+<>[\]{}()]/g, ' ')
      .replace(/\b(qty|quantity|rate|amount|item name)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    // OCR debris before the real name: "W Mixed", "S Paneer", "Pp Tea".
    name = name.replace(/^(?:[A-Za-z]{1,2}\s+)(?=[A-Z][a-z]{2,})/, '');
    name = name.replace(/\s+(?:SE|5E|Rs|INR)$/i, '').trim();
    name = name.replace(/\s+[xX]\s*\d+$/, '').replace(/\s+\d+\s*[xX]$/, '').trim();
    return name.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  function chargeKind(line) {
    if (/\bvat\b/i.test(line) && !/gstin/i.test(line)) return 'vat';
    const tax = taxKind(line);
    if (tax) return tax;
    if (/service\s*charge|serv\.?\s*chg/i.test(line)) return 'service';
    if (/\btip\b|gratuity/i.test(line)) return 'tip';
    if (/discount|less\s*:/i.test(line)) return 'discount';
    if (/round\s*off|rounding/i.test(line)) return 'roundoff';
    if (/\bvat\b/i.test(line)) return 'vat';
    return null;
  }
  function chargeLabel(kind, line) {
    const pct = String(line).match(/(\d+(?:\.\d+)?)\s*%/);
    const base = { sgst:'SGST', cgst:'CGST', igst:'IGST', tax:'Tax', vat:'VAT', service:'Service charge', tip:'Tip', discount:'Discount', roundoff:'Round off' }[kind] || 'Charge';
    return pct && ['sgst','cgst','igst','vat','tax','service'].includes(kind) ? `${base} ${pct[1]}%` : base;
  }
  function parseCharges(lines) {
    const charges = [];
    for (const line of lines) {
      const kind = chargeKind(line);
      if (!kind || /gstin/i.test(line)) continue;
      const money = amountsDetailed(line).filter((a) => a.moneyShaped && inRange(a));
      if (!money.length) continue;
      let amount = money[money.length - 1].paise;
      if (kind === 'discount') amount = -Math.abs(amount);
      if (kind === 'roundoff' && /-\s*\d/.test(line)) amount = -Math.abs(amount);
      const existing = charges.find((c) => c.kind === kind);
      if (existing) existing.amount_paise = Math.max(existing.amount_paise, amount);
      else charges.push({ kind, label: chargeLabel(kind, line), amount_paise: amount });
    }
    // SGST/CGST equal halves: fix digit-dropped half, infer missing half.
    const sg = charges.find((c) => c.kind === 'sgst');
    const cg = charges.find((c) => c.kind === 'cgst');
    if (sg && cg) { const half = Math.max(sg.amount_paise, cg.amount_paise); sg.amount_paise = half; cg.amount_paise = half; }
    else if (sg || cg) {
      const seen = sg || cg;
      const pct = seen.label.match(/(\d+(?:\.\d+)?)%/);
      charges.push({ kind: sg ? 'cgst' : 'sgst', label: `${sg ? 'CGST' : 'SGST'}${pct ? ' ' + pct[1] + '%' : ''}`,
        amount_paise: seen.amount_paise, inferred: true });
    }
    const order = ['sgst','cgst','igst','vat','tax','service','tip','discount','roundoff'];
    return charges.sort((a,b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  }
  function parseItems(lines) {
    const items = [];
    for (const line of lines) {
      if (SUBTOTAL_RE.test(line) || chargeKind(line) || totalRank(line) >= 0) break;
      if (/item\s*name|qty\.?\s*rate/i.test(line)) continue;
      if (SKIP_LINE.test(line) && !/\b(paratha|tea|coffee|chicken|paneer|dal|roti|naan|rice|water|pizza|burger)\b/i.test(line)) continue;
      if (/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(line)) continue;
      if (!/[A-Za-z]{3}/.test(line)) continue;
      const detailed = amountsDetailed(line);
      const bad = joinedQtySuspects(detailed);
      const usable = detailed.filter((a, i) => !bad.has(i) && inRange(a));
      const money = usable.filter((a) => a.moneyShaped);
      if (!money.length) continue;
      const amount = money[money.length - 1].paise;
      if (amount < 100 || amount > 10000000) continue;
      let qty = 1;
      let rate = amount;
      const firstAmountIndex = Math.min(...detailed.map((a) => a.index ?? line.length));
      let namePart = line.slice(0, firstAmountIndex);
      const qtyInName = namePart.match(/\b(\d{1,2})\s*[xX]\b|\b[xX]\s*(\d{1,2})\b/);
      if (bad.size) {
        // Joined qty+rate, e.g. 1160.00 before 160.00 -> qty 1, rate 160.
        const joined = detailed[[...bad][0]];
        qty = Number(joined.raw.replace(/[,\\s]/g, '')[0]) || 1;
        rate = amount;
      } else if (usable.length >= 3 && !usable[0].moneyShaped && usable[0].paise <= 9900 && money.length >= 2) {
        qty = Math.max(1, Math.round(usable[0].paise / 100));
        rate = money[money.length - 2].paise;
      } else if (money.length >= 2) {
        rate = money[money.length - 2].paise;
        qty = rate > 0 ? Math.max(1, Math.round(amount / rate)) : 1;
        if (Math.abs(qty * rate - amount) > Math.max(200, amount * 0.05)) { qty = 1; rate = amount; }
      } else if (qtyInName) {
        qty = Number(qtyInName[1] || qtyInName[2]) || 1;
        rate = Math.round(amount / qty);
      }
      if (qty > 99) { qty = 1; rate = amount; }
      if (Math.abs(qty * rate - amount) > Math.max(200, amount * 0.08)) rate = Math.round(amount / qty);
      const name = cleanItemName(namePart);
      if (!name || name.length < 3 || /^\d/.test(name)) continue;
      const nameLetters = name.replace(/[^A-Za-z]/g, '');
      if (nameLetters.length < 3 || ((nameLetters.match(/[aeiou]/gi) || []).length / nameLetters.length) < 0.15) continue;
      if (/^(item|description|particulars|total|subtotal|amount|rate|qty)$/i.test(name)) continue;
      if (/^(mannat haveli|retail invoice|restaurant|hotel|mannat group)/i.test(name) && items.length === 0 && amount > 50000) continue;
      items.push({ name, qty, rate_paise: rate, amount_paise: amount, selected: true });
    }
    return items;
  }
  function allocatePaise(amount, weights, offset = 0) {
    const totalWeight = weights.reduce((s, w) => s + Math.max(0, w.weight), 0);
    if (!weights.length) return [];
    if (!totalWeight) return allocatePaise(amount, weights.map((w) => ({ ...w, weight: 1 })), offset);
    const sign = amount < 0 ? -1 : 1;
    const abs = Math.abs(amount);
    const rows = weights.map((w, i) => {
      const raw = abs * Math.max(0, w.weight) / totalWeight;
      return { member_id: w.member_id, amount_paise: Math.floor(raw), frac: raw - Math.floor(raw), i };
    });
    let leftover = abs - rows.reduce((s, r) => s + r.amount_paise, 0);
    [...rows].sort((a,b) => b.frac - a.frac || ((a.i - offset + rows.length) % rows.length) - ((b.i - offset + rows.length) % rows.length)).forEach((r) => { if (leftover > 0) { r.amount_paise++; leftover--; } });
    return rows.map((r) => ({ member_id: r.member_id, amount_paise: sign * r.amount_paise }));
  }
  // Exact member totals for itemised split. Selected items are shared by
  // their assigned members; unselected items are borne by the payer so the
  // entry still equals the receipt total. Charges/tip/discount are split
  // proportional to selected item subtotals ("Split by items").
  function computeItemSplit({ items = [], charges = [], total_paise = null, member_ids = [], payer_id = null } = {}) {
    const members = [...member_ids];
    if (!members.length) return { member_totals: [], computed_total_paise: 0, total_paise: total_paise || 0, mismatch_paise: 0 };
    const payer = members.includes(payer_id) ? payer_id : members[0];
    const itemTotals = new Map(members.map((id) => [id, 0])); // rounded, for display
    const selectedExact = new Map(members.map((id) => [id, 0])); // fractional paise, for fair final rounding
    const unselectedExact = new Map(members.map((id) => [id, 0]));
    let selectedSubtotal = 0;
    let allItemsTotal = 0;
    items.forEach((item) => {
      const amt = Math.round(Number(item.amount_paise) || 0);
      allItemsTotal += amt;
      if (item.selected === false) {
        itemTotals.set(payer, itemTotals.get(payer) + amt);
        unselectedExact.set(payer, unselectedExact.get(payer) + amt);
        return;
      }
      selectedSubtotal += amt;
      const assigned = (item.assigned_member_ids || item.member_ids || members).filter((id) => members.includes(id));
      const shareWith = assigned.length ? assigned : members;
      for (const id of shareWith) selectedExact.set(id, selectedExact.get(id) + amt / shareWith.length);
      for (const part of allocatePaise(amt, shareWith.map((id) => ({ member_id: id, weight: 1 })))) {
        itemTotals.set(part.member_id, itemTotals.get(part.member_id) + part.amount_paise);
      }
    });
    const chargeTotal = charges.reduce((s, c) => s + Math.round(Number(c.amount_paise) || 0), 0);
    const computed = allItemsTotal + chargeTotal;
    const total = total_paise === null || total_paise === undefined ? computed : Math.round(total_paise);
    const selectedWeightTotal = [...selectedExact.values()].reduce((s, v) => s + Math.max(0, v), 0);
    const ideal = new Map(members.map((id) => {
      const chargeExact = selectedWeightTotal > 0
        ? chargeTotal * Math.max(0, selectedExact.get(id)) / selectedWeightTotal
        : chargeTotal / members.length;
      return [id, selectedExact.get(id) + unselectedExact.get(id) + chargeExact];
    }));
    // One final largest-remainder allocation of the receipt total by ideal
    // shares: equal sharing stays equal (696/3 = 232 each), sum is exact.
    const finalParts = allocatePaise(total, members.map((id) => ({ member_id: id, weight: Math.max(0, ideal.get(id)) })));
    const finalMap = new Map(finalParts.map((part) => [part.member_id, part.amount_paise]));
    const memberTotals = members.map((id) => {
      const itemPaise = itemTotals.get(id) || 0;
      const memberTotal = finalMap.get(id) || 0;
      return {
        member_id: id,
        item_paise: itemPaise,
        charge_paise: memberTotal - itemPaise,
        rounding_paise: Math.round(memberTotal - ideal.get(id)),
        total_paise: memberTotal,
      };
    });
    return {
      member_totals: memberTotals,
      selected_subtotal_paise: selectedSubtotal,
      items_total_paise: allItemsTotal,
      charges_total_paise: chargeTotal,
      computed_total_paise: computed,
      total_paise: total,
      mismatch_paise: total - computed,
    };
  }
  function itemParseScore(parsed) {
    if (!parsed || !parsed.items || parsed.items.length < 2) return -1;
    const sum = parsed.items.reduce((s, i) => s + i.amount_paise, 0);
    let score = parsed.items.length * 20;
    if (parsed.subtotal_paise) score += Math.max(0, 80 - Math.abs(sum - parsed.subtotal_paise) / 100);
    if (parsed.computed_total_paise && parsed.amount_paise) score += Math.max(0, 80 - Math.abs(parsed.computed_total_paise - parsed.amount_paise) / 100);
    // Prefer the variant whose items+tax reconcile to its total; a total
    // at/below the subtotal while charges exist is an impossible bill.
    const chargesTotal = (parsed.charges || []).reduce((s, c) => s + c.amount_paise, 0);
    if (chargesTotal > 0 && parsed.amount_paise && parsed.amount_paise <= sum) score -= 80;
    if (parsed.mismatch_paise && Math.abs(parsed.mismatch_paise) > 100) {
      score -= Math.min(60, Math.abs(parsed.mismatch_paise) / 100);
    }
    score += (parsed.charges || []).length * 8;
    if (parsed.description) score += 10;
    return score;
  }


  // Itemised arithmetic correction (v1.10.8). OCR can glue qty onto an item
  // amount as the ONLY figure on the row ("Paneer Paratha 1160.00", no
  // separate 160.00 for joinedQtySuspects to compare), misread a tax digit
  // in both halves ("15.57" for 16.57) and misread gross ("694" for 696).
  // Bill arithmetic is the referee: item sum must match subtotal, SGST/CGST
  // are equal halves of a standard GST slab, total = subtotal + charges.
  function stripLeadingQtyDigit(amountPaise) {
    const rupees = Math.floor(amountPaise / 100);
    const paise = amountPaise % 100;
    const raw = String(rupees);
    if (raw.length < 3 || raw[0] === '0') return null;
    const stripped = Number(raw.slice(1)) * 100 + paise;
    return stripped > 0 ? { amount_paise: stripped, qty: Number(raw[0]) } : null;
  }
  function correctItemAmounts(items, target) {
    if (!items.length || !target || target <= 0) return items;
    const originalSum = items.reduce((s2, i) => s2 + i.amount_paise, 0);
    const originalDiff = Math.abs(originalSum - target);
    if (originalDiff <= Math.max(200, target * 0.01)) return items;
    // Search strip-leading-qty-digit alternatives (items are few).
    const options = items.map((item) => {
      const stripped = stripLeadingQtyDigit(item.amount_paise);
      return stripped && stripped.amount_paise !== item.amount_paise
        ? [{ ...item }, { ...item, amount_paise: stripped.amount_paise, qty: stripped.qty,
            rate_paise: Math.round(stripped.amount_paise / stripped.qty), corrected: 'joined-qty' }]
        : [{ ...item }];
    });
    let best = null;
    const combos = options.reduce((n, o) => n * o.length, 1);
    if (combos <= 4096) {
      for (let mask = 0; mask < combos; mask++) {
        let n = mask; const chosen = [];
        for (const opts of options) { chosen.push(opts[n % opts.length]); n = Math.floor(n / opts.length); }
        if (!chosen.some((c) => c.corrected)) continue;
        const diff = Math.abs(chosen.reduce((s2, i) => s2 + i.amount_paise, 0) - target);
        if (!best || diff < best.diff) best = { chosen, diff };
      }
    }
    // Apply only on a dramatic reconciliation win — never guess-edit a
    // bill whose arithmetic does not clearly point at the correction.
    if (best && best.diff <= Math.max(200, target * 0.01) && best.diff < originalDiff * 0.2) return best.chosen;
    return items;
  }
  function correctTaxSlab(charges, subtotal, gross = null) {
    if (!subtotal || subtotal <= 0) return charges;
    const sg = charges.find((c) => c.kind === 'sgst');
    const cg = charges.find((c) => c.kind === 'cgst');
    if (!sg || !cg) return charges;
    const half = Math.max(sg.amount_paise, cg.amount_paise);
    const pctOf = (c) => {
      const m = String(c.label || '').match(/(\d+(?:\.\d+)?)%/);
      return m ? Number(m[1]) : null;
    };
    const otherCharges = charges
      .filter((c) => c.kind !== 'sgst' && c.kind !== 'cgst')
      .reduce((s2, c) => s2 + c.amount_paise, 0);
    const referee = refereeTaxHalf({
      half, subtotal, gross, otherCharges,
      labelRate: pctOf(sg) ?? pctOf(cg),
    });
    if (referee) {
      for (const c of [sg, cg]) {
        c.amount_paise = referee.amount_paise;
        c.label = `${c.kind === 'sgst' ? 'SGST' : 'CGST'} ${referee.rate}%`;
        if (referee.amount_paise !== half) c.corrected = 'gst-slab';
      }
    }
    return charges;
  }
  function correctItemised(items, charges, subtotal, gross) {
    const chargeTotal = charges.reduce((s2, c) => s2 + c.amount_paise, 0);
    const target = subtotal || (gross ? gross - chargeTotal : null);
    const fixedItems = correctItemAmounts(items.map((i) => ({ ...i })), target);
    // Tax base: printed subtotal, else the corrected item sum.
    const itemSumFixed = fixedItems.reduce((s2, i) => s2 + i.amount_paise, 0);
    const base = subtotal || (fixedItems.length >= 2 ? itemSumFixed : null);
    const fixedCharges = correctTaxSlab(charges.map((c) => ({ ...c })), base, gross);
    return { items: fixedItems, charges: fixedCharges };
  }
  // Single total truth for itemised parses: corrected items matching the
  // subtotal + charges make the rounded computed total win over a misread
  // gross — and with charges > 0 the total can never sit at/below the
  // item sum (that was total = subtotal 662.60 with SGST/CGST on screen).
  function reconcileFinalAmount(finalAmount, itemsTotal, chargesTotal, computedTotal, subtotal) {
    if (computedTotal === null || itemsTotal === null) return finalAmount;
    const base = subtotal || itemsTotal;
    if (Math.abs(itemsTotal - base) > 200) return finalAmount;
    if (finalAmount === null) return Math.round(computedTotal / 100) * 100;
    if (chargesTotal > 0 && finalAmount <= itemsTotal && computedTotal > finalAmount) {
      return Math.round(computedTotal / 100) * 100;
    }
    const diff = Math.abs(finalAmount - computedTotal);
    if (diff > 100 && diff <= 300) return Math.round(computedTotal / 100) * 100;
    return finalAmount;
  }

  function parseReceiptText(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const found = findAmount(lines);
    const { amount_paise, confidence, reconciled } = found;
    const description = findMerchant(lines);
    const date = findDate(lines.join('\n'));
    const fromName = suggestCategory(description);
    const category = fromName !== 'other' ? fromName : suggestCategory(lines.join(' '));
    const rawItems = parseItems(lines);
    const rawCharges = parseCharges(lines);
    const corrected = correctItemised(rawItems, rawCharges, found.subtotal_paise ?? null, amount_paise);
    const items = corrected.items;
    const charges = corrected.charges;
    const itemsTotal = items.reduce((sum, i) => sum + i.amount_paise, 0);
    const chargesTotal = charges.reduce((sum, c) => sum + c.amount_paise, 0);
    const computedTotal = items.length ? itemsTotal + chargesTotal : null;
    // Strong itemised reconciliation beats a misread gross digit: items
    // match the printed subtotal and charges are slab-corrected, so the
    // rounded computed total (695.74 -> 696) wins over OCR "694" — and
    // over a gross lost entirely, where total fell back to subtotal.
    const finalAmount = items.length >= 2
      ? reconcileFinalAmount(amount_paise, itemsTotal, chargesTotal, computedTotal, found.subtotal_paise ?? null)
      : amount_paise;
    return {
      amount_paise: finalAmount,
      description,
      date,
      category,
      confidence: finalAmount && description ? confidence : (finalAmount ? 'medium' : 'low'),
      ok: Boolean(finalAmount),
      reconciled: Boolean(reconciled),
      candidates: found.candidates || [],
      subtotal_paise: found.subtotal_paise ?? null,
      tax_paise: found.tax_paise ?? null,
      item_sum_paise: found.item_sum_paise ?? null,
      labelled_paise: found.labelled_paise ?? null,
      items,
      charges,
      items_total_paise: items.length ? itemsTotal : null,
      charges_total_paise: charges.length ? chargesTotal : null,
      computed_total_paise: computedTotal,
      receipt_total_paise: finalAmount,
      mismatch_paise: finalAmount !== null && computedTotal !== null ? finalAmount - computedTotal : null,
    };
  }

  // Multi-variant voting: OCR the same bill 2-3 ways (flat-field / gray /
  // threshold), parse each, and let arithmetic + consensus decide. A
  // reconciled subtotal+tax total (score 100) beats an item-sum-only
  // figure (55) from a worse read; repeated amounts earn consensus bonus.
  function combineReceiptParses(parses) {
    const list = (parses || []).filter((r) => r && (r.ok || (r.candidates && r.candidates.length)));
    if (!list.length) return parseReceiptText('');
    const pool = [];
    const addVote = (amount, kind, score) => {
      if (!amount || amount < 100) return;
      let near = pool.find((c) => Math.abs(c.amount_paise - amount) <= 100);
      if (!near) { near = { amount_paise: amount, kind, score: 0, votes: 0 }; pool.push(near); }
      near.score += score;
      near.votes += 1;
      if (score >= 88) { near.kind = kind; near.amount_paise = amount; }
    };
    for (const r of list) {
      const cands = (r.candidates && r.candidates.length)
        ? r.candidates
        : (r.amount_paise ? [{ amount_paise: r.amount_paise, kind: r.reconciled ? 'reconciled' : 'labelled', score: r.reconciled ? 100 : 70 }] : []);
      // Penalise impossible totals in voting: charges exist but the
      // amount sits at/below the subtotal (total fell back to subtotal).
      const rCharges = (r.charges || []).reduce((s, c) => s + c.amount_paise, 0);
      const impossible = (amt) => rCharges > 0 && r.subtotal_paise && amt <= r.subtotal_paise;
      for (const c of cands) {
        // Reconciled candidates are rounded to whole rupees; when the
        // parse itself chose an exact labelled total nearby (674.60),
        // vote for the exact figure, not the rounded 675.
        const amt = c.kind === 'reconciled' && r.amount_paise
          && Math.abs(c.amount_paise - r.amount_paise) <= 100 ? r.amount_paise : c.amount_paise;
        addVote(amt, c.kind, c.score - (impossible(amt) ? 60 : 0));
      }
      // The parse's own chosen amount gets a small extra vote.
      if (r.amount_paise) addVote(r.amount_paise, r.reconciled ? 'reconciled' : 'chosen', 12 - (impossible(r.amount_paise) ? 60 : 0));
    }
    pool.sort((a, b) => b.score - a.score);
    const best = pool[0];
    const anyReconciled = list.some((r) => r.reconciled && Math.abs(r.amount_paise - best.amount_paise) <= 100);
    const consensus = list.filter((r) => r.amount_paise && Math.abs(r.amount_paise - best.amount_paise) <= 100).length;
    // Merchant/date/category: majority of sane values.
    const pickCommon = (vals) => {
      const counts = new Map();
      for (const v of vals) if (v) counts.set(v, (counts.get(v) || 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(b[0]).length - String(a[0]).length)[0]?.[0] || '';
    };
    const merchantScore = (r) => {
      const d = r.description || '';
      if (!d || isGibberishMerchant(d)) return -1;
      const words = d.split(/\s+/);
      return (r.reconciled ? 30 : 0) + (r.confidence === 'high' ? 15 : 5)
        + Math.min(words.length, 3) * 6
        + words.reduce((sum, w) => sum + Math.min(w.length, 7), 0);
    };
    const description = [...list].sort((a, b) => merchantScore(b) - merchantScore(a))
      .find((r) => merchantScore(r) >= 0)?.description || '';
    const date = pickCommon(list.map((r) => r.date)) || null;
    const category = pickCommon(list.map((r) => r.category).filter((c) => c && c !== 'other')) || 'other';
    const bestItemsParse = [...list].sort((a, b) => itemParseScore(b) - itemParseScore(a))[0];
    const hasItems = bestItemsParse && bestItemsParse.items && bestItemsParse.items.length >= 2;
    const combinedItems = hasItems ? bestItemsParse.items : [];
    const combinedCharges = hasItems ? (bestItemsParse.charges || []) : [];
    const combinedComputed = hasItems ? combinedItems.reduce((s,i)=>s+i.amount_paise,0) + combinedCharges.reduce((s,c)=>s+c.amount_paise,0) : null;
    // Same strong reconciliation as parseReceiptText: corrected items
    // matching the printed subtotal make the rounded computed total the
    // single truth, even if variant voting picked a misread gross (694)
    // or the subtotal itself (662.60 with tax on the bill).
    const combinedItemsTotal = hasItems ? combinedItems.reduce((s,i)=>s+i.amount_paise,0) : null;
    const combinedChargesTotal = hasItems ? combinedCharges.reduce((s,c)=>s+c.amount_paise,0) : 0;
    const finalAmount = hasItems
      ? reconcileFinalAmount(best.amount_paise, combinedItemsTotal, combinedChargesTotal,
          combinedComputed, bestItemsParse.subtotal_paise ?? null)
      : best.amount_paise;
    return {
      amount_paise: finalAmount,
      description,
      date,
      category,
      confidence: anyReconciled || consensus >= 2 ? 'high' : 'medium',
      ok: true,
      reconciled: anyReconciled,
      candidates: pool.slice(0, 4).map(({ amount_paise, kind, score, votes }) => ({ amount_paise, kind, score, votes })),
      variants: list.length,
      consensus,
      items: combinedItems,
      charges: combinedCharges,
      subtotal_paise: hasItems ? (bestItemsParse.subtotal_paise ?? null) : null,
      items_total_paise: hasItems ? combinedItems.reduce((s,i)=>s+i.amount_paise,0) : null,
      charges_total_paise: hasItems ? combinedCharges.reduce((s,c)=>s+c.amount_paise,0) : null,
      computed_total_paise: combinedComputed,
      receipt_total_paise: finalAmount,
      mismatch_paise: combinedComputed !== null ? finalAmount - combinedComputed : null,
    };
  }

  return { parseReceiptText, suggestCategory, combineReceiptParses, isGibberishMerchant, parseItems, parseCharges, computeItemSplit, allocatePaise, correctItemised };
});
