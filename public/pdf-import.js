'use strict';
// PDF import (Import Split Data / Import Cashbook Data). PDF phone par hi
// padha jata hai (PDF.js lazy CDN, Tesseract jaisa pattern) — PDF server par
// upload nahi hota. Text-layer table positions se rows banti hain, phir wahi
// CSV preview/mapping/validation server par chalta hai. Scanned/photo PDF
// reliably nahi padha ja sakta, isliye clear error — galat import kabhi nahi.
const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const PDF_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7,
  aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const PDF_IMPORT_MAX_PAGES = 1000;

// iOS Files kabhi MIME blank/octet-stream deta hai aur naam bhi badla ho
// sakta hai. Asli pehchan file ke pehle bytes hain: %PDF magic hamesha
// naam/MIME se upar. CSV bhi naam ke bina chalega agar text CSV jaisa hai.
const sanitizeImportText = (value) => String(value ?? '')
  .replace(/\0/g, '')
  .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
  // Statement PDF me Devanagari ि matra cluster se pehle print hoti hai;
  // text order wapas sahi karo (िबजली -> बिजली).
  .replace(/\u093F([\u0915-\u0939](?:\u094D[\u0915-\u0939])*)/g, '$1\u093F');
async function detectImportFileKind(file) {
  let head = '';
  try {
    const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    head = [...bytes].map((b) => String.fromCharCode(b)).join('');
  } catch { /* naam/MIME fallback neeche hai */ }
  if (/%PDF-\d/.test(head)) return 'pdf';
  const name = String(file?.name || '').trim().toLowerCase();
  const type = String(file?.type || '').trim().toLowerCase();
  if (name.endsWith('.pdf') || type === 'application/pdf'
      || type === 'application/x-pdf') return 'pdf';
  if (name.endsWith('.csv') || type === 'text/csv'
      || type === 'application/csv' || type === 'text/x-csv') return 'csv';
  // Naam/MIME dono gum hon to text head dekho: comma/semicolon/tab wali
  // printable lines CSV hain, binary nahi.
  if (head && !head.includes('\0')) {
    const printable = [...head].filter((c) => c >= ' ' || '\n\r\t'.includes(c)).length;
    if (printable / head.length > 0.95 && /[,;\t]/.test(head)) return 'csv';
  }
  return '';
}

function pdfAmountPaise(text) {
  const m = String(text || '').replace(/₹/g, '').trim()
    .match(/^-?[\d,]+(?:\.\d{1,2})?$/);
  if (!m) return null;
  const neg = m[0].startsWith('-');
  const [whole, frac = ''] = m[0].replace('-', '').replaceAll(',', '').split('.');
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return neg ? -paise : paise;
}
const pdfAmountsIn = (text) =>
  [...String(text || '').matchAll(/₹\s*-?[\d,]+(?:\.\d{1,2})?/g)]
    .map((m) => pdfAmountPaise(m[0]));

// Positioned text items -> lines (y tolerance), har line x-sorted.
// Tolerance strategy ka hissa hai: kuch PDF generators ek hi row ke items
// ko thoda alag y par rakhte hain, isliye parser kai tolerance try karke
// referee (day totals/entry count/summary) se best chunata hai.
function pdfPagesToLines(pages, tolerance = 4, order = 'yx') {
  const lines = [];
  pages.forEach((page, pageIndex) => {
    // 'yx' geometry order; 'content' PDF ka apna item order.
    const items = [...(page.items || [])]
      .filter((it) => sanitizeImportText(it.str).trim() !== '');
    if (order !== 'content') items.sort((a, b) => a.y - b.y || a.x - b.x);
    let current = null;
    for (const item of items) {
      if (!current || Math.abs(item.y - current.y) > tolerance) {
        current = { page: pageIndex, width: page.width, y: item.y, items: [] };
        lines.push(current);
      }
      current.items.push(item);
    }
  });
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items.map((it) => sanitizeImportText(it.str).trim()).join(' ')
      .replace(/\s+/g, ' ').trim();
  }
  return lines;
}
const joinPdfNote = (a, b) => !a ? b
  : /[\u2010-]$/.test(a) ? a.slice(0, -1) + b : `${a} ${b}`;
const pdfIsFooter = (text) =>
  /^(Page \d+ of \d+|Start Using|Help:|T&C Apply|Install$|Report Generated)/i.test(text);

// Date header me aksar year nahi hota ("01 Jan"); multi-year statement me
// har date pehle saal me daalna galat hai (dusra saal merge ho jata hai).
// Phone (Safari) bug: "29 Feb" ka candidate 2023-02-29 banta tha; V8
// Date.parse use 01 Mar roll-over karta hai, Safari NaN deta hai —
// diff/penalty/sort NaN hokar resolver poison ho jata tha (672 din,
// 3813 entries). Isliye invalid candidate banta hi nahi (leap day sirf
// leap year), Date.parse bilkul nahi — civil-days maths har engine me same.
const pdfIsLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pdfValidDate = (day, month, year) => {
  const d = Number(day), m = Number(month), y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return false;
  if (m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = [31, pdfIsLeapYear(y) ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31][m - 1];
  return d <= daysInMonth;
};
// Howard Hinnant civil-from-days inverse: 1970-01-01 se din, bina Date ke.
const pdfCivilDays = (y, m, d) => {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
};
const pdfIsoDays = (isoDate) => {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m || !pdfValidDate(m[3], m[2], m[1])) return null;
  return pdfCivilDays(Number(m[1]), Number(m[2]), Number(m[3]));
};
const pdfIsoValid = (isoDate) => pdfIsoDays(isoDate) !== null;

function makePdfDateResolver(range, mode = 'sequential') {
  const iso = (d, mon, y) =>
    `${y}-${String(PDF_MONTHS[String(mon).toLowerCase()] || 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dateFrom = range ? iso(range[1], range[2], range[3]) : null;
  const dateTo = range ? iso(range[4], range[5], range[6]) : null;
  const startYear = range ? Number(range[3]) : new Date().getFullYear();
  const endYear = range ? Number(range[6]) : startYear;
  const fromDays = pdfIsoDays(dateFrom);
  const toDays = pdfIsoDays(dateTo);
  let last = null; // hamesha valid ISO date hi rehta hai
  const resolve = (day, mon, explicitYear) => {
    const month = PDF_MONTHS[String(mon).toLowerCase()] || 1;
    if (explicitYear) {
      const y = Number(explicitYear) < 100 ? 2000 + Number(explicitYear)
        : Number(explicitYear);
      const picked = iso(day, mon, y);
      // Explicit invalid date last-valid ko poison na kare (score penalty alag).
      if (pdfValidDate(day, month, y)) last = picked;
      return picked;
    }
    let candidates = [];
    for (let y = startYear; y <= endYear; y++) {
      if (pdfValidDate(day, month, y)) candidates.push(iso(day, mon, y));
    }
    if (!candidates.length) return iso(day, mon, startYear);
    const inRange = candidates.filter((c) => (!dateFrom || c >= dateFrom)
      && (!dateTo || c <= dateTo));
    if (inRange.length) candidates = inRange;
    const withDiff = candidates.map((c) => ({
      c, days: pdfIsoDays(c),
      diff: last ? pdfIsoDays(c) - pdfIsoDays(last) : null,
    }));
    let picked;
    if (!last) {
      // Range-anchored pehla header: ascending 01 Jan, descending 31 Dec.
      if (mode === 'descending' || mode === 'last') {
        picked = candidates[candidates.length - 1];
      } else if (mode === 'first' || mode === 'ascending') {
        picked = candidates[0];
      } else if (fromDays !== null && toDays !== null) {
        picked = withDiff.sort((a, b) =>
          Math.min(Math.abs(a.days - fromDays), Math.abs(a.days - toDays))
          - Math.min(Math.abs(b.days - fromDays), Math.abs(b.days - toDays)))[0].c;
      } else picked = candidates[0];
    } else if (mode === 'first') {
      picked = candidates[0];
    } else if (mode === 'last') {
      picked = candidates[candidates.length - 1];
    } else if (mode === 'ascending') {
      // Page-break repeat din (chhota peeche) wahi saal rakhega.
      picked = (withDiff.find((x) => x.diff >= -2)
        || withDiff[withDiff.length - 1]).c;
    } else if (mode === 'descending') {
      picked = ([...withDiff].reverse().find((x) => x.diff <= 2)
        || withDiff[0]).c;
    } else {
      // Sequential: pichhli date ke sabse paas wala saal, dono disha.
      const penalty = (diff) => diff >= 0 ? diff
        : -diff * (Math.abs(diff) > 7 ? 10 : 1);
      picked = withDiff.sort((a, b) => penalty(a.diff) - penalty(b.diff)
        || Math.abs(a.diff) - Math.abs(b.diff))[0].c;
    }
    last = picked;
    return picked;
  };
  return { resolve, iso, dateFrom, dateTo, startYear, endYear };
}
const PDF_MONTH_RE = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
// Day header variants: "01 Jan", "01 Jan 2023", "01-Jan-23", "Jan 01, 2023".
function pdfDayHeader(text) {
  let m = String(text).match(new RegExp(
    `^(\\d{1,2})[\\s/-]${PDF_MONTH_RE}(?:[\\s/-](\\d{4}|\\d{2}))?\\b`, 'i'));
  if (m) return { day: m[1], mon: m[2], year: m[3] || null };
  m = String(text).match(new RegExp(
    `^${PDF_MONTH_RE}[\\s/-](\\d{1,2})(?:,?\\s*(\\d{4}))?\\b`, 'i'));
  if (m) return { day: m[2], mon: m[1], year: m[3] || null };
  return null;
}
// Ek line ke amounts: ₹ wale, ya bina symbol ke plain decimal amounts
// (kuch generators ₹ glyph alag item/font me dete hain).
function pdfLineAmounts(line) {
  const out = [];
  for (const item of line.items) {
    const text = sanitizeImportText(item.str).trim();
    const withSymbol = pdfAmountsIn(text);
    if (withSymbol.length) { out.push(...withSymbol); continue; }
    if (/^-?[\d,]+\.\d{2}$/.test(text)) out.push(pdfAmountPaise(text));
  }
  return out;
}
const pdfAmountItemOf = (line, noteRight) => line.items.find((it) => {
  const text = sanitizeImportText(it.str).trim();
  return /₹/.test(text)
    || (/^-?[\d,]+\.\d{2}$/.test(text) && it.x >= noteRight);
});
// Column boundaries fixed x par nirbhar nahi: pehle header row se
// (Date | Total IN | Total OUT | ...), phir amount right-edge clusters
// se, phir purani fixed fractions. Teeno strategies hain.
function pdfStatementColumns(lines, strategy) {
  const width = lines[0]?.width || 596;
  const fixed = { noteRight: width * 0.205, inOutBoundary: width * 0.383,
    source: 'fixed' };
  if (strategy === 'fixed') return fixed;
  if (strategy === 'header') {
    for (const line of lines) {
      if (!/^Date\b/i.test(line.text) || !/Total IN/i.test(line.text)
          || !/Total OUT/i.test(line.text)) continue;
      const groups = pdfHeaderGroups(line);
      if (groups.length >= 3) {
        const center = (g) => (g.left + g.right) / 2;
        return {
          noteRight: (groups[0].right + groups[1].left) / 2,
          inOutBoundary: (center(groups[1]) + center(groups[2])) / 2,
          source: 'header',
        };
      }
    }
    return fixed;
  }
  // cluster: amount items ke right edges jahan jamte hain wahi columns hain.
  const rights = [];
  for (const line of lines) {
    for (const item of line.items) {
      const text = sanitizeImportText(item.str).trim();
      if ((/₹/.test(text) || /^-?[\d,]+\.\d{2}$/.test(text))
          && item.x > width * 0.18) rights.push(item.x + (item.width || 0));
    }
  }
  rights.sort((a, b) => a - b);
  const clusters = [];
  for (const right of rights) {
    const last = clusters[clusters.length - 1];
    if (last && right - last.max <= 16) {
      last.max = right; last.sum += right; last.count++;
    } else clusters.push({ min: right, max: right, sum: right, count: 1 });
  }
  const strong = clusters.filter((c) => c.count >= 3)
    .map((c) => c.sum / c.count).sort((a, b) => a - b);
  if (strong.length >= 2) {
    return { noteRight: fixed.noteRight,
      inOutBoundary: (strong[0] + strong[1]) / 2 - width * 0.04,
      source: 'cluster' };
  }
  return fixed;
}

// ---- Khatabook-style detailed cashbook statement (exact format) ----
// Columns: Date | Total IN | Total OUT | Daily Balance | Total Balance.
// Date group "01 Dec / 2 Entries", entry time + note, amount IN ya OUT
// column me, ONLINE label = online, bina label = cash. Total Balance ka
// formula PDF khud batata hai: kuch statements me sirf cash, kuch me
// cash+online. Isliye opening offset guess nahi hota — har din ke
// Total Balance se formula + opening dono auto-detect hote hain.
function parseKhatabookStatementOnce(pages, opts = {}) {
  const lines = pdfPagesToLines(pages, opts.tolerance ?? 4, opts.order || 'yx');
  const fullText = lines.map((l) => l.text).join('\n');
  if (!/Cashbook Statement/i.test(fullText) || !/Daily Balance/i.test(fullText)) {
    return null;
  }
  const warnings = [];
  const range = fullText.match(
    /(\d{1,2}) (\w{3}) (\d{4})\s*-\s*(\d{1,2}) (\w{3}) (\d{4})/);
  const resolver = makePdfDateResolver(range, opts.dateMode || 'sequential');
  const { dateFrom, dateTo } = resolver;
  const dateFor = (day, mon, year) => resolver.resolve(day, mon, year);
  const columns = pdfStatementColumns(lines, opts.columns || 'header');
  // Summary box
  let totalIn = null, totalOut = null, cashIn = null, cashOut = null;
  let onlineIn = null, onlineOut = null, opening = null, closing = null;
  lines.forEach((line, i) => {
    if (/Total IN \(\+\)/i.test(line.text)) {
      const amounts = pdfAmountsIn(lines[i + 1]?.text || '');
      if (amounts.length >= 2) { [totalIn, totalOut] = amounts; }
    }
    if (/^Cash\s*:/i.test(line.text)) {
      const amounts = pdfAmountsIn(line.text);
      if (amounts.length >= 2) { [cashIn, cashOut] = amounts; }
      if (amounts.length >= 3) opening = amounts[2];
    }
    if (/^Online\s*:/i.test(line.text)) {
      const amounts = pdfAmountsIn(line.text);
      if (amounts.length >= 2) { [onlineIn, onlineOut] = amounts; }
      if (amounts.length >= 3) closing = amounts[2];
    }
  });
  const bookName = (lines[0]?.items || [])
    .filter((it) => it.x < (lines[0].width || 596) * 0.6)
    .map((it) => sanitizeImportText(it.str).trim()).join(' ').replace(/^₹\s*/, '').trim();

  let entries = [];
  const days = [];
  let currentDay = null;
  let lastEntry = null;
  let pendingEntry = null; // time line ke baad amount agli line par hota hai
  for (const line of lines) {
    const text = line.text;
    if (pdfIsFooter(text) || /^Date Total IN Total OUT/i.test(text)
        || text === bookName || /Cashbook Statement/i.test(text)
        || /Total IN \(\+\)|^Cash\s*:|^Online\s*:/i.test(text)
        || /\(Date Range\)/i.test(text)) { lastEntry = null; continue; }
    if (/^Grand Total/i.test(text)) { lastEntry = null; continue; }
    // Note bhi date se shuru ho sakta hai ("sep 26 bill clear") — bina
    // amounts wala day header sirf chhoti akeli date line hoti hai.
    const dayHeader = pdfDayHeader(text);
    const dayMatch = dayHeader && (pdfLineAmounts(line).length >= 4
      || text.trim().length <= 12) ? dayHeader : null;
    if (dayMatch && pdfLineAmounts(line).length >= 4) {
      const amounts = pdfLineAmounts(line);
      currentDay = {
        date: dateFor(dayMatch.day, dayMatch.mon, dayMatch.year),
        total_in_paise: amounts[0], total_out_paise: amounts[1],
        daily_balance_paise: amounts[2], total_balance_paise: amounts[3],
        entry_count: null, segment_index: days.length, entries: [],
      };
      days.push(currentDay);
      lastEntry = null; pendingEntry = null;
      continue;
    }
    if (dayMatch && !pdfLineAmounts(line).length) {
      // Asal statement me day totals agli line par aate hain.
      currentDay = { date: dateFor(dayMatch.day, dayMatch.mon, dayMatch.year),
        total_in_paise: null, total_out_paise: null,
        daily_balance_paise: null, total_balance_paise: null,
        entry_count: null, segment_index: days.length, entries: [] };
      days.push(currentDay);
      lastEntry = null; pendingEntry = null;
      continue;
    }
    if (currentDay && currentDay.total_in_paise === null
        && pdfLineAmounts(line).length >= 4 && !/^\d{1,2}:\d{2}/.test(text)) {
      const amounts = pdfLineAmounts(line);
      [currentDay.total_in_paise, currentDay.total_out_paise,
        currentDay.daily_balance_paise, currentDay.total_balance_paise] = amounts;
      continue;
    }
    const countMatch = text.match(/^(\d+) Entr(?:y|ies)$/i);
    if (countMatch && currentDay) {
      currentDay.entry_count = Number(countMatch[1]);
      continue;
    }
    // ONLINE label kabhi amount wali line par, kabhi time ke baad akeli
    // line par, kabhi amount ke baad akeli line par aata hai (2022 PDF).
    // Note me likha chhota 'online' mode nahi hai — sirf exact label.
    const hasOnlineLabel = line.items.some((it) =>
      sanitizeImportText(it.str).trim() === 'ONLINE'
      && it.x < columns.noteRight);
    const timeMatch = text.match(/^(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i);
    if (timeMatch && currentDay) {
      pendingEntry = { date: currentDay.date,
        time: timeMatch[1].toUpperCase().replace(/\s+/g, ''),
        mode: hasOnlineLabel ? 'online' : 'cash', note: '' };
      lastEntry = null;
      // Amount usi line par bhi ho sakta hai.
      const amountItem = pdfAmountItemOf(line, columns.noteRight);
      if (amountItem) {
        const amount = pdfAmountsIn(amountItem.str)[0] ?? pdfAmountPaise(amountItem.str);
        const center = amountItem.x + (amountItem.width || 0) / 2;
        lastEntry = { ...pendingEntry, type: center < columns.inOutBoundary ? 'in' : 'out',
          note: '', amount_paise: Math.abs(amount) };
        entries.push(lastEntry); currentDay.entries.push(lastEntry);
        pendingEntry = null;
      }
      continue;
    }
    if (pendingEntry) {
      const amountItem = pdfAmountItemOf(line, columns.noteRight);
      if (amountItem) {
        const amount = pdfAmountsIn(amountItem.str)[0] ?? pdfAmountPaise(amountItem.str);
        const center = amountItem.x + (amountItem.width || 0) / 2;
        lastEntry = { ...pendingEntry,
          type: center < columns.inOutBoundary ? 'in' : 'out', note: '',
          amount_paise: Math.abs(amount),
          mode: hasOnlineLabel ? 'online' : pendingEntry.mode,
          note: pendingEntry.note || '' };
        const noteOnLine = line.items
          .filter((it) => it.x < columns.noteRight && sanitizeImportText(it.str).trim() !== 'ONLINE')
          .map((it) => sanitizeImportText(it.str).trim()).join(' ');
        if (noteOnLine) {
          lastEntry.note = `${lastEntry.note} ${noteOnLine}`.trim();
        }
        entries.push(lastEntry); currentDay.entries.push(lastEntry);
        pendingEntry = null;
        continue;
      }
      if (text === 'ONLINE') { pendingEntry.mode = 'online'; continue; }
      // Note amount se pehle wrap ho sakta hai — pending rakho.
      if (line.items.every((it) => it.x < columns.noteRight)) {
        pendingEntry.note = joinPdfNote(pendingEntry.note || '', text);
        continue;
      }
      warnings.push(`Entry at ${pendingEntry.time} on ${pendingEntry.date} has no readable amount and was skipped.`);
      pendingEntry = null;
    }
    // Amount ke baad akeli ONLINE line pichhli entry ka mode hai, note nahi.
    if (lastEntry && text === 'ONLINE') { lastEntry.mode = 'online'; continue; }
    // Note line: sirf date column me text, pichhli entry ka note.
    if (lastEntry && line.items.every((it) => it.x < columns.noteRight)
        && !/^\d+ Entr/i.test(text)) {
      if (hasOnlineLabel) lastEntry.mode = 'online';
      const noteText = line.items
        .filter((it) => sanitizeImportText(it.str).trim() !== 'ONLINE')
        .map((it) => sanitizeImportText(it.str).trim()).join(' ');
      if (noteText) lastEntry.note = joinPdfNote(lastEntry.note, noteText);
    }
  }
  if (!entries.length && !days.length) return null;

  // Page break par ek hi date ka group dobara aa sakta hai (2022 PDF me
  // 366 groups / 365 dates, Aug 15 segment Aug 16 ke baad repeat). Pehle
  // same-date segments merge karo; repeated segment/entries sirf tab hatao
  // jab PDF day header (entry count + IN/OUT totals) referee ke roop me
  // excess dikhaye — legit identical entries (do baar chai) bachengi.
  let duplicateEntriesRemoved = 0;
  let transferredEntries = 0;
  entries.forEach((e, i) => { e._order = i; });
  let maxDateBefore = '';
  for (const segment of days) {
    segment.out_of_order = Boolean(maxDateBefore && segment.date < maxDateBefore);
    if (segment.date > maxDateBefore) maxDateBefore = segment.date;
  }
  const entryKey = (e) => [e.time || '', e.type, e.mode, e.amount_paise,
    String(e.note || '').trim().toLowerCase().replace(/\s+/g, ' ')].join('|');
  const entrySums = (list) => ({
    count: list.length,
    inPaise: list.filter((e) => e.type === 'in')
      .reduce((sum, e) => sum + e.amount_paise, 0),
    outPaise: list.filter((e) => e.type === 'out')
      .reduce((sum, e) => sum + e.amount_paise, 0),
  });
  const findEntrySubset = (candidates, targetCount, targetIn, targetOut) => {
    if (targetIn < 0 || targetOut < 0) return null;
    if (targetCount !== null && targetCount <= 0) return null;
    if (!targetIn && !targetOut) return null;
    // DP: state count|in|out -> {prev, entry}; candidates baad wale pehle
    // taaki repeated page segment ki copy hate, asal entry bache.
    const ordered = [...candidates].sort((a, b) => b._order - a._order);
    const states = new Map([['0|0|0', null]]);
    for (const entry of ordered) {
      const additions = [];
      for (const key of states.keys()) {
        const [count, inPaise, outPaise] = key.split('|').map(Number);
        const nextCount = count + 1;
        const nextIn = inPaise + (entry.type === 'in' ? entry.amount_paise : 0);
        const nextOut = outPaise + (entry.type === 'out' ? entry.amount_paise : 0);
        if (targetCount !== null && nextCount > targetCount) continue;
        if (nextIn > targetIn || nextOut > targetOut) continue;
        const nextKey = `${nextCount}|${nextIn}|${nextOut}`;
        if (!states.has(nextKey)) additions.push([nextKey, { prev: key, entry }]);
      }
      for (const [key, value] of additions) states.set(key, value);
      if (states.size > 200000) break;
    }
    let foundKey = null;
    for (const key of states.keys()) {
      const [count, inPaise, outPaise] = key.split('|').map(Number);
      if (inPaise === targetIn && outPaise === targetOut && count > 0
          && (targetCount === null || count === targetCount)) {
        foundKey = key; break;
      }
    }
    if (!foundKey) return null;
    const subset = [];
    for (let key = foundKey; states.get(key); key = states.get(key).prev) {
      subset.push(states.get(key).entry);
    }
    return subset;
  };
  const segmentsByDate = new Map();
  for (const segment of days) {
    if (!segmentsByDate.has(segment.date)) segmentsByDate.set(segment.date, []);
    segmentsByDate.get(segment.date).push(segment);
  }
  const mergedDays = [];
  for (const [date, segments] of segmentsByDate) {
    const completeHeaders = segments.filter((seg) => seg.total_in_paise !== null);
    const headerCounts = new Map();
    for (const seg of completeHeaders) {
      const tuple = [seg.total_in_paise, seg.total_out_paise,
        seg.daily_balance_paise, seg.total_balance_paise].join('|');
      headerCounts.set(tuple, (headerCounts.get(tuple) || 0) + 1);
    }
    const canonical = [...completeHeaders].sort((a, b) => {
      const tuple = (seg) => [seg.total_in_paise, seg.total_out_paise,
        seg.daily_balance_paise, seg.total_balance_paise].join('|');
      return (headerCounts.get(tuple(b)) - headerCounts.get(tuple(a)))
        || Number(b.entry_count !== null) - Number(a.entry_count !== null)
        || a.segment_index - b.segment_index;
    })[0] || segments[0];
    const countValues = segments.map((seg) => seg.entry_count)
      .filter((value) => value !== null);
    const entryCount = canonical.entry_count
      ?? (countValues.length ? Math.max(...countValues) : null);
    const rawEntries = segments.flatMap((seg) => seg.entries);
    const rawSums = entrySums(rawEntries);
    const refereeExcess = canonical.total_in_paise === null ? null : {
      count: entryCount === null ? null : rawSums.count - entryCount,
      inPaise: rawSums.inPaise - canonical.total_in_paise,
      outPaise: rawSums.outPaise - canonical.total_out_paise,
    };
    const hasExcess = refereeExcess && ((refereeExcess.count ?? 0) > 0
      || refereeExcess.inPaise > 0 || refereeExcess.outPaise > 0);
    let kept = [];
    for (const segment of segments) {
      let segmentEntries = [...segment.entries];
      if (kept.length && segmentEntries.length
          && (hasExcess || segment.out_of_order)) {
        const keptKeys = kept.map(entryKey);
        const segmentKeys = segmentEntries.map(entryKey);
        const contiguousAt = keptKeys.findIndex((_, start) =>
          segmentKeys.every((key, i) => keptKeys[start + i] === key));
        if (contiguousAt >= 0) {
          duplicateEntriesRemoved += segmentEntries.length;
          segmentEntries = [];
        } else {
          const maxOverlap = Math.min(kept.length, segmentEntries.length);
          for (let overlap = maxOverlap; overlap >= 1; overlap--) {
            const suffix = keptKeys.slice(-overlap);
            if (suffix.every((key, i) => segmentKeys[i] === key)) {
              duplicateEntriesRemoved += overlap;
              segmentEntries = segmentEntries.slice(overlap);
              break;
            }
          }
        }
      }
      kept.push(...segmentEntries);
    }
    mergedDays.push({
      date,
      total_in_paise: canonical.total_in_paise,
      total_out_paise: canonical.total_out_paise,
      daily_balance_paise: canonical.daily_balance_paise,
      total_balance_paise: canonical.total_balance_paise,
      entry_count: entryCount,
      segments, entries: kept,
    });
  }
  mergedDays.sort((a, b) => a.date.localeCompare(b.date));
  const dayExcessDeficit = (day) => {
    if (day.total_in_paise === null) return null;
    const sums = entrySums(day.entries);
    return {
      count: day.entry_count === null ? null : sums.count - day.entry_count,
      inPaise: sums.inPaise - day.total_in_paise,
      outPaise: sums.outPaise - day.total_out_paise,
    };
  };
  // Out-of-order repeated segment ki entries kabhi padosi din ki hoti hain
  // (Aug 15 header ke neeche Aug 16 ki entries). Sirf exact referee deficit
  // match par transfer karo, warna kuch invent/move nahi hota.
  for (let i = 0; i < mergedDays.length; i++) {
    const day = mergedDays[i];
    const excess = dayExcessDeficit(day);
    if (!excess || ((excess.count ?? 0) <= 0
        && excess.inPaise <= 0 && excess.outPaise <= 0)) continue;
    const anomalous = day.segments.filter((seg) => seg.out_of_order)
      .flatMap((seg) => seg.entries)
      .filter((entry) => day.entries.includes(entry));
    if (!anomalous.length) continue;
    for (const neighbour of [mergedDays[i - 1], mergedDays[i + 1]]) {
      if (!neighbour) continue;
      const neighbourDiff = dayExcessDeficit(neighbour);
      if (!neighbourDiff) continue;
      const deficitCount = neighbourDiff.count === null
        ? null : -neighbourDiff.count;
      const subset = findEntrySubset(anomalous, deficitCount,
        -neighbourDiff.inPaise, -neighbourDiff.outPaise);
      if (!subset) continue;
      if (excess.count !== null && subset.length > excess.count) continue;
      for (const entry of subset) {
        entry.date = neighbour.date;
        day.entries = day.entries.filter((e) => e !== entry);
        neighbour.entries.push(entry);
      }
      transferredEntries += subset.length;
      break;
    }
  }
  // Referee excess ke barabar exact duplicate copies hatao. Candidate sirf
  // woh occurrence hai jiski exact key pehle aa chuki ho; subset ka count
  // aur IN/OUT excess dono match hone chahiye.
  for (const day of mergedDays) {
    const excess = dayExcessDeficit(day);
    if (!excess || excess.inPaise < 0 || excess.outPaise < 0) continue;
    if ((excess.count ?? 0) <= 0 && !excess.inPaise && !excess.outPaise) continue;
    const seen = new Set();
    const duplicateCopies = [];
    for (const entry of [...day.entries].sort((a, b) => a._order - b._order)) {
      const key = entryKey(entry);
      if (seen.has(key)) duplicateCopies.push(entry);
      else seen.add(key);
    }
    const subset = findEntrySubset(duplicateCopies,
      excess.count !== null && excess.count > 0 ? excess.count : null,
      excess.inPaise, excess.outPaise);
    if (subset) {
      const remove = new Set(subset);
      day.entries = day.entries.filter((entry) => !remove.has(entry));
      duplicateEntriesRemoved += subset.length;
    }
  }
  entries = mergedDays.flatMap((day) => day.entries)
    .sort((a, b) => a.date.localeCompare(b.date) || a._order - b._order);
  for (const entry of entries) delete entry._order;
  const segmentCount = days.length;
  days.length = 0;
  days.push(...mergedDays.map((day) => ({
    date: day.date, total_in_paise: day.total_in_paise,
    total_out_paise: day.total_out_paise,
    daily_balance_paise: day.daily_balance_paise,
    total_balance_paise: day.total_balance_paise,
    entry_count: day.entry_count,
  })));
  // Daily + running reconciliation. Pehle har din ke cash/online/total net
  // nikalo, phir Total Balance column ka formula auto-detect karo:
  // opening offset = Total Balance - us din tak ka cumulative net.
  // Sahi formula par offset har din ek jaisa rahega, chahe PDF period se
  // pehle ka opening balance kuch bhi ho. Isi se 2022 jaise purane PDF
  // (opening offset alag / Total Balance = cash+online) bina saikdon
  // warnings ke reconcile hote hain.
  const byDate = new Map();
  for (const e of entries) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const netOf = (list, mode) => list
    .filter((e) => !mode || e.mode === mode)
    .reduce((sum, e) => sum + (e.type === 'in' ? e.amount_paise : -e.amount_paise), 0);
  const dayFacts = days.map((day) => {
    const dayEntries = byDate.get(day.date) || [];
    return { day, count: dayEntries.length,
      inPaise: dayEntries.filter((e) => e.type === 'in')
        .reduce((sum, e) => sum + e.amount_paise, 0),
      outPaise: dayEntries.filter((e) => e.type === 'out')
        .reduce((sum, e) => sum + e.amount_paise, 0),
      cashNet: netOf(dayEntries, 'cash'),
      onlineNet: netOf(dayEntries, 'online'),
      totalNet: netOf(dayEntries, null) };
  });
  const grouped = (label, bad) => {
    const uniqueBad = [...new Map(bad.map((d) => [d.day.date, d])).values()];
    if (!uniqueBad.length) return;
    const examples = uniqueBad.slice(0, 3).map((d) => d.day.date).join(', ');
    warnings.push(`${label}: ${uniqueBad.length} of ${days.length} days`
      + `${uniqueBad.length > 3 ? ` (for example ${examples})` : ` (${examples})`}.`);
  };
  grouped('Entry count does not match the PDF',
    dayFacts.filter((d) => d.day.entry_count !== null
      && d.day.entry_count !== d.count));
  grouped('Daily IN/OUT does not match the PDF day total',
    dayFacts.filter((d) => d.inPaise !== d.day.total_in_paise
      || d.outPaise !== d.day.total_out_paise));
  // Daily Balance column ka matlab bhi auto-detect (total / cash / online).
  const dailyCandidates = [
    ['total', (d) => d.totalNet], ['cash', (d) => d.cashNet],
    ['online', (d) => d.onlineNet],
  ].map(([name, pick]) => ({ name,
    // Kuch statements Daily Balance bina minus sign ke (absolute) dete hain.
    matched: dayFacts.filter((d) => d.day.daily_balance_paise !== null
      && Math.abs(pick(d)) === Math.abs(d.day.daily_balance_paise)).length,
    total: dayFacts.filter((d) => d.day.daily_balance_paise !== null).length }))
    .sort((a, b) => b.matched - a.matched);
  const dailyFormula = dailyCandidates[0]?.total ? dailyCandidates[0].name : 'total';
  if (dailyCandidates[0]?.total
      && dailyCandidates[0].matched < dailyCandidates[0].total) {
    warnings.push(`Daily Balance matched the ${dailyFormula} net on `
      + `${dailyCandidates[0].matched} of ${dailyCandidates[0].total} days.`);
  }
  // Har formula ka opening independently infer karo: residual
  // (Total Balance - cumulative net) ka mode hi opening hai, median
  // tie-break ke liye. Score = mode se matched unique days. Online
  // entries saal ke beech me shuru hon to Cash only pehle 97 din match
  // karke lock nahi hoga — Cash + Online baad ke din bhi match karke
  // zyada score layega. Summary opening sirf tie-break hai, zyada
  // matched days ko override nahi karta.
  const medianOf = (values) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid]
      : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  };
  const hasCashEntries = entries.some((e) => e.mode === 'cash');
  const hasOnlineEntries = entries.some((e) => e.mode === 'online');
  const balanceCandidates = [
    ['total', 'Cash + Online', (d) => d.totalNet],
    ['cash', 'Cash only', (d) => d.cashNet],
    ['online', 'Online only', (d) => d.onlineNet],
  ].map(([name, label, pick], order) => {
    let cumulative = 0;
    const offsets = [];
    // Total Balance chronological hai — cumulative date order me.
    const chronological = [...dayFacts]
      .sort((a, b) => a.day.date.localeCompare(b.day.date));
    for (const d of chronological) {
      cumulative += pick(d);
      if (d.day.total_balance_paise !== null) {
        // Total Balance negative ho to statement bina minus ke absolute
        // value dikhata hai (2022 Jan ke 3 din). Isliye residual ke dono
        // sign options rakho; sahi opening dono me se ek se match karega.
        const tb = d.day.total_balance_paise;
        offsets.push({ date: d.day.date, cumulative,
          options: [...new Set([tb - cumulative, -tb - cumulative])] });
      }
    }
    const counts = new Map();
    for (const o of offsets) {
      for (const option of o.options) {
        counts.set(option, (counts.get(option) || 0) + 1);
      }
    }
    const matched = counts.size ? Math.max(...counts.values()) : 0;
    const medianResidual = medianOf(offsets.map((o) => o.options[0]));
    const modeOffsets = [...counts.entries()]
      .filter(([, count]) => count === matched).map(([offset]) => offset);
    const bestOffset = modeOffsets.sort((a, b) => {
      const summaryDistance = (value) => opening === null
        ? 0 : Math.abs(value - opening);
      const medianDistance = (value) => medianResidual === null
        ? 0 : Math.abs(value - medianResidual);
      return summaryDistance(a) - summaryDistance(b)
        || medianDistance(a) - medianDistance(b);
    })[0] ?? null;
    const mad = medianOf(offsets.map((o) => Math.min(
      ...o.options.map((option) => Math.abs(option - medianResidual)))));
    // Dono mode ki entries hon aur score tie ho to total formula zyada
    // samjhata hai; sirf cash entries hon to Cash only hi sahi label hai.
    const coverage = name === 'total'
      ? (hasCashEntries && hasOnlineEntries ? 2 : 0)
      : (name === 'cash' ? Number(hasCashEntries) : Number(hasOnlineEntries));
    return { name, label, order, offsets, opening: bestOffset, matched,
      total: offsets.length, medianResidual, mad, coverage,
      summaryOpeningMatches: opening !== null && bestOffset === opening,
      summaryOpeningMatched: opening === null ? 0
        : offsets.filter((o) => o.options.includes(opening)).length,
      finalCumulative: cumulative };
  }).sort((a, b) => b.matched - a.matched
    || Number(b.summaryOpeningMatches) - Number(a.summaryOpeningMatches)
    || b.coverage - a.coverage
    || (a.mad ?? Infinity) - (b.mad ?? Infinity)
    || a.order - b.order);
  const balance = balanceCandidates[0];
  const inferredOpening = balance?.total ? balance.opening : opening;
  const lastDayBalance = [...days]
    .filter((d) => d.total_balance_paise !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1)?.total_balance_paise ?? null;
  const signedClosing = balance?.total && balance.opening !== null
    ? balance.opening + balance.finalCumulative : null;
  const inferredClosing = signedClosing !== null && lastDayBalance !== null
    && Math.abs(signedClosing) === Math.abs(lastDayBalance)
    ? signedClosing : (lastDayBalance ?? closing);
  if (balance?.total && balance.matched < balance.total) {
    const bad = balance.offsets.filter((o) => !o.options.includes(balance.opening));
    warnings.push(`Total Balance (${balance.label}) matched on `
      + `${balance.matched} of ${balance.total} days; `
      + `${bad.length} day${bad.length === 1 ? '' : 's'} differ`
      + `${bad.length ? ` (for example ${bad.slice(0, 3).map((o) => o.date).join(', ')})` : ''}.`);
  }
  if (opening !== null && inferredOpening !== null && opening !== inferredOpening) {
    warnings.push('PDF summary starting balance and the daily Total Balance '
      + 'column use different opening offsets; the daily column was used '
      + 'because it reconciles day by day.');
  }
  if (closing !== null && inferredClosing !== null && closing !== inferredClosing) {
    warnings.push('PDF summary closing balance differs from the last daily '
      + 'Total Balance; the daily column was used.');
  }
  return {
    format: 'Cashbook statement PDF',
    entries, days, warnings,
    summary: {
      book_name: bookName, date_from: dateFrom, date_to: dateTo,
      entry_count: entries.length,
      pdf_entry_count: days.length && days.every((d) => d.entry_count !== null)
        ? days.reduce((sum, d) => sum + d.entry_count, 0) : null,
      total_in_paise: totalIn, total_out_paise: totalOut,
      cash_in_paise: cashIn, cash_out_paise: cashOut,
      online_in_paise: onlineIn, online_out_paise: onlineOut,
      opening_balance_paise: inferredOpening,
      summary_opening_balance_paise: opening,
      closing_balance_paise: inferredClosing,
      closing_cash_paise: balance?.name === 'cash' ? inferredClosing : null,
      balance_formula: balance?.total ? balance.name : 'cash',
      balance_formula_label: balance?.total ? balance.label : 'Cash only',
      balance_matched_days: balance?.matched ?? 0,
      balance_day_count: balance?.total ?? 0,
      daily_balance_formula: dailyFormula,
      day_count: days.length,
      segment_count: segmentCount,
      duplicate_entries_removed: duplicateEntriesRemoved,
      transferred_entries: transferredEntries,
      auto_columns: columns.source,
      auto_date_mode: opts.dateMode || 'sequential',
      auto_tolerance: opts.tolerance ?? 4,
    },
  };
}

// Self-adjusting wrapper: ek hi layout assumption par bharosa nahi.
// Column source (header/cluster/fixed), line tolerance aur date-year
// mode ke combinations try hote hain; referee hai PDF khud — summary
// totals, day totals, entry counts aur running balance. Exact
// reconciliation milte hi ruk jata hai, warna best-scoring parse
// warnings ke saath wapas aata hai (galat chupchaap kabhi nahi).
function statementParseScore(parsed) {
  if (!parsed) return -Infinity;
  const s = parsed.summary;
  const sum = (type, mode) => parsed.entries
    .filter((e) => e.type === type && (!mode || e.mode === mode))
    .reduce((acc, e) => acc + e.amount_paise, 0);
  const diff = (expected, actual) => expected === null || expected === undefined
    ? 0 : Math.abs(expected - actual);
  const summaryDiff = diff(s.total_in_paise, sum('in'))
    + diff(s.total_out_paise, sum('out'))
    + diff(s.cash_in_paise, sum('in', 'cash'))
    + diff(s.cash_out_paise, sum('out', 'cash'))
    + diff(s.online_in_paise, sum('in', 'online'))
    + diff(s.online_out_paise, sum('out', 'online'));
  const balanceRatio = s.balance_day_count
    ? s.balance_matched_days / s.balance_day_count : 0;
  // Invalid date sabse bhari penalty — exact valid parse hamesha jeetega.
  const invalidDates = parsed.entries.filter((e) => !pdfIsoValid(e.date)).length
    + (parsed.days || []).filter((d) => !pdfIsoValid(d.date)).length;
  const entryCountDiff = s.pdf_entry_count === null || s.pdf_entry_count === undefined
    ? 0 : Math.abs(s.pdf_entry_count - parsed.entries.length);
  return balanceRatio * 100000
    - invalidDates * 1000000
    - entryCountDiff * 10000
    - parsed.warnings.length * 1000
    - Math.min(summaryDiff, 1000000) / 100
    + Math.min(parsed.entries.length, 10000) / 1000;
}
function statementParseExact(parsed) {
  if (!parsed || parsed.warnings.length) return false;
  if (parsed.entries.some((e) => !pdfIsoValid(e.date))) return false;
  if ((parsed.days || []).some((d) => !pdfIsoValid(d.date))) return false;
  const s = parsed.summary;
  const sum = (type, mode) => parsed.entries
    .filter((e) => e.type === type && (!mode || e.mode === mode))
    .reduce((acc, e) => acc + e.amount_paise, 0);
  const eq = (expected, actual) => expected === null
    || expected === undefined || expected === actual;
  return eq(s.total_in_paise, sum('in')) && eq(s.total_out_paise, sum('out'))
    && eq(s.cash_in_paise, sum('in', 'cash'))
    && eq(s.cash_out_paise, sum('out', 'cash'))
    && eq(s.online_in_paise, sum('in', 'online'))
    && eq(s.online_out_paise, sum('out', 'online'))
    && (s.pdf_entry_count === null || s.pdf_entry_count === undefined
      || s.pdf_entry_count === parsed.entries.length)
    && (!s.balance_day_count
      || s.balance_matched_days === s.balance_day_count);
}
function parseKhatabookStatement(pages) {
  const strategies = [
    { tolerance: 4, columns: 'header', dateMode: 'sequential' },
    { tolerance: 4, columns: 'header', dateMode: 'ascending' },
    { tolerance: 4, columns: 'header', dateMode: 'descending' },
    { tolerance: 4, columns: 'cluster', dateMode: 'sequential' },
    { tolerance: 4, columns: 'fixed', dateMode: 'sequential' },
    { tolerance: 2, columns: 'header', dateMode: 'sequential' },
    { tolerance: 6, columns: 'header', dateMode: 'sequential' },
    { tolerance: 1, columns: 'header', dateMode: 'ascending' },
    { tolerance: 8, columns: 'header', dateMode: 'descending' },
    { tolerance: 4, columns: 'header', dateMode: 'first' },
    { tolerance: 4, columns: 'header', dateMode: 'last' },
    { tolerance: 2, columns: 'cluster', dateMode: 'descending' },
    { tolerance: 6, columns: 'cluster', dateMode: 'ascending' },
    { tolerance: 4, columns: 'header', dateMode: 'sequential', order: 'content' },
    { tolerance: 4, columns: 'header', dateMode: 'descending', order: 'content' },
  ];
  let best = null;
  for (const opts of strategies) {
    const parsed = parseKhatabookStatementOnce(pages, opts);
    if (!parsed) return null;
    if (statementParseExact(parsed)) return parsed;
    if (!best || statementParseScore(parsed) > statementParseScore(best)) {
      best = parsed;
    }
  }
  return best;
}

// ---- Generic PDF table (bank/cashbook/split statements) ----

// ---- SabkaSplit Split Statement (own export, round-trip import) ----
// Columns: Date | Description | Paid by | Split among | Amount.
// Date group "01 Dec / 2 Entries / Day total", entry time + description +
// Category/Type line, participants "Name ₹share; ...", Grand Total,
// phir Settlements section. Totals referee hain — mismatch par warning.
function parseSabkaSplitStatementOnce(pages, opts = {}) {
  const lines = pdfPagesToLines(pages, opts.tolerance ?? 4, opts.order || 'yx');
  const fullText = lines.map((l) => l.text).join('\n');
  if (!/Split Statement/i.test(fullText) || !/Split among/i.test(fullText)) return null;
  const range = fullText.match(/(\d{1,2}) (\w{3}) (\d{4})\s*-\s*(\d{1,2}) (\w{3}) (\d{4})/);
  const resolver = makePdfDateResolver(range, opts.dateMode || 'sequential');
  const dateFor = (day, mon, year) => resolver.resolve(day, mon, year);
  // Column bounds header row se derive hote hain (shifted layout bhi
  // chalega); header na mile to purani fixed bounds fallback hain.
  let bounds = null;
  if ((opts.columns || 'header') === 'header') {
    for (const line of lines) {
      if (!/^Date\b/i.test(line.text) || !/Split among/i.test(line.text)) continue;
      const groups = pdfHeaderGroups(line);
      if (groups.length === 5) {
        bounds = groups.slice(1).map((g, i) => (groups[i].right + g.left) / 2);
        break;
      }
    }
  }
  if (!bounds) {
    const width = lines[0]?.width || 596;
    bounds = [108.5, 258.5, 350.5, 477.5].map((b) => b / 596 * width);
  }
  const cellsOf = (line) => {
    const cells = ['', '', '', '', ''];
    for (const item of line.items) {
      const center = item.x + (item.width || 0) / 2;
      let col = bounds.findIndex((b) => center < b);
      if (col === -1) col = 4;
      cells[col] = `${cells[col]} ${sanitizeImportText(item.str).trim()}`.trim();
    }
    return cells;
  };
  const entries = [], settlements = [], warnings = [];
  let currentDate = null, lastEntry = null, inSettlements = false;
  let grandTotal = null, dayTotal = null, dayExpense = 0;
  const checkDay = () => {
    if (dayTotal !== null && dayTotal !== dayExpense) {
      warnings.push(`Day total does not match entries on ${currentDate}.`);
    }
    dayTotal = null; dayExpense = 0;
  };
  for (const line of lines) {
    const text = line.text;
    if (pdfIsFooter(text) || /^Date Description Paid by Split among Amount$/i.test(text)) continue;
    if (/^Settlements$/i.test(text)) { checkDay(); inSettlements = true; lastEntry = null; continue; }
    const cells = cellsOf(line);
    const dayMatchRaw = pdfDayHeader(cells[0]);
    const dayMatch = dayMatchRaw && cells[0].length <= 12 ? dayMatchRaw : null;
    if (/^Grand Total$/i.test(cells[0])) {
      checkDay();
      grandTotal = pdfAmountsIn(cells[4])[0] ?? null;
      lastEntry = null;
      continue;
    }
    if (dayMatch && /Day total/i.test(cells[1])) {
      checkDay();
      currentDate = dateFor(dayMatch.day, dayMatch.mon, dayMatch.year);
      dayTotal = pdfAmountsIn(cells[4])[0] ?? null;
      lastEntry = null;
      continue;
    }
    if (/^\d+ Entr(?:y|ies)$/i.test(cells[0])) continue;
    const timeMatch = cells[0].match(/^(\d{1,2}:\d{2}(?:AM|PM))$/i);
    if (timeMatch && currentDate && !inSettlements) {
      const amount = pdfAmountsIn(cells[4])[0];
      if (amount === undefined) continue;
      lastEntry = { date: currentDate, time: timeMatch[1].toUpperCase().replace(/\s+/g, ''),
        description: cells[1], category: 'Other', type: 'expense',
        payer: cells[2], participantsText: cells[3], amount_paise: Math.abs(amount) };
      entries.push(lastEntry);
      continue;
    }
    if (inSettlements && dayMatch) {
      const amount = pdfAmountsIn(cells[4])[0];
      if (amount !== undefined) {
        settlements.push({ date: dateFor(dayMatch.day, dayMatch.mon, dayMatch.year),
          from: cells[2], to: cells[3], amount_paise: Math.abs(amount), status: '' });
      }
      continue;
    }
    if (inSettlements && /^Status:/i.test(cells[1]) && settlements.length) {
      settlements[settlements.length - 1].status = cells[1].replace(/^Status:\s*/i, '');
      continue;
    }
    if (lastEntry) {
      // Category line wrap ho sakti hai: "Category: Food & Drink · Type:" /
      // agli line "expense" — dono jod kar padho.
      if (lastEntry._pendingCategory) {
        cells[1] = `${lastEntry._pendingCategory} ${cells[1]}`.trim();
        lastEntry._pendingCategory = '';
      }
      if (/^Category:/i.test(cells[1]) && !/Type:\s*\w+/i.test(cells[1])) {
        lastEntry._pendingCategory = cells[1];
        cells[1] = '';
      }
      const catMatch = cells[1].match(/^Category:\s*(.+?)\s*[·-]?\s*Type:\s*(\w+)/i);
      if (catMatch) {
        lastEntry.category = catMatch[1].trim();
        lastEntry.type = catMatch[2].toLowerCase();
        if (lastEntry.type === 'expense') dayExpense += lastEntry.amount_paise;
      } else if (cells[1]) {
        lastEntry.description = joinPdfNote(lastEntry.description, cells[1]);
      }
      if (cells[3]) {
        lastEntry.participantsText = `${lastEntry.participantsText} ${cells[3]}`.trim();
      }
      if (cells[2] && !lastEntry.payer) lastEntry.payer = cells[2];
    }
  }
  checkDay();
  if (!entries.length && !settlements.length) return null;
  const expenseTotal = entries.filter((e) => e.type === 'expense')
    .reduce((s, e) => s + e.amount_paise, 0);
  if (grandTotal !== null && grandTotal !== expenseTotal) {
    warnings.push('Grand Total does not match the parsed expense entries.');
  }
  for (const e of entries) delete e._pendingCategory;
  const rows = entries.map((e) => {
    const parts = [...e.participantsText.matchAll(/([^;₹]+?)\s*₹\s*([\d,]+\.\d{2})/g)]
      .map((m) => ({ name: m[1].trim(), amount: pdfAmountPaise(m[2]) }));
    return [e.date, e.type, e.description, e.category,
      (e.amount_paise / 100).toFixed(2), 'INR', e.payer,
      parts.map((x) => x.name).join('; '), 'Exact',
      parts.map((x) => `${x.name}:${(x.amount / 100).toFixed(2)}`).join('; '), '', ''];
  });
  for (const s of settlements.filter((x) => x.status === 'confirmed')) {
    rows.push([s.date, 'Settlement', 'Settlement', 'Other',
      (s.amount_paise / 100).toFixed(2), 'INR', '', '', '', '', s.from, s.to]);
  }
  return { rows, warnings, grand_total_paise: grandTotal,
    entry_count: entries.length, settlement_count: settlements.length };
}
// Split statement bhi self-adjusting: tolerance/column/date-mode
// strategies, referee Grand Total + day totals (warnings).
function parseSabkaSplitStatement(pages) {
  const strategies = [
    { tolerance: 4, columns: 'header', dateMode: 'sequential' },
    { tolerance: 4, columns: 'header', dateMode: 'ascending' },
    { tolerance: 4, columns: 'header', dateMode: 'descending' },
    { tolerance: 4, columns: 'fixed', dateMode: 'sequential' },
    { tolerance: 2, columns: 'header', dateMode: 'sequential' },
    { tolerance: 6, columns: 'header', dateMode: 'sequential' },
    { tolerance: 4, columns: 'header', dateMode: 'first' },
    { tolerance: 4, columns: 'header', dateMode: 'last' },
    { tolerance: 4, columns: 'header', dateMode: 'sequential', order: 'content' },
    { tolerance: 4, columns: 'header', dateMode: 'descending', order: 'content' },
  ];
  let best = null;
  for (const opts of strategies) {
    const parsed = parseSabkaSplitStatementOnce(pages, opts);
    if (!parsed) return null;
    const invalidDates = parsed.rows.filter((r) => !pdfIsoValid(r[0])).length;
    if (!parsed.warnings.length && !invalidDates) return parsed;
    const score = -invalidDates * 1000000
      - parsed.warnings.length * 1000 + parsed.entry_count;
    if (!best || score > best.score) best = { parsed, score };
  }
  return best.parsed;
}

const PDF_HEADER_WORDS = ['date', 'description', 'details', 'particulars',
  'note', 'narration', 'amount', 'total', 'in', 'out', 'credit', 'debit',
  'balance', 'paid', 'participants', 'category', 'type', 'mode', 'currency',
  'shares', 'percent', 'exact', 'from', 'to', 'member', 'name', 'cost',
  'expense', 'split', 'remark', 'time', 'withdrawal', 'deposit', 'closing',
  'opening', 'narration', 'particulars', 'txn', 'amt', 'by', 'among'];
function pdfHeaderGroups(line) {
  const groups = [];
  for (const item of line.items) {
    const last = groups[groups.length - 1];
    if (last && item.x - last.right < 16) {
      last.text += ` ${sanitizeImportText(item.str).trim()}`;
      last.right = item.x + (item.width || 0);
    } else {
      groups.push({ text: sanitizeImportText(item.str).trim(), left: item.x,
        right: item.x + (item.width || 0) });
    }
  }
  return groups;
}
function parseGenericPdfTableOnce(pages, tolerance = 4) {
  const lines = pdfPagesToLines(pages, tolerance);
  let header = null, boundaries = [], headerText = '';
  const rows = [];
  let grandTotalPaise = null;
  for (const line of lines) {
    const text = line.text;
    if (pdfIsFooter(text)) continue;
    const groups = pdfHeaderGroups(line);
    const score = groups.filter((g) => PDF_HEADER_WORDS.some(
      (w) => new RegExp(`\\b${w}\\b`, 'i').test(g.text))).length;
    const looksHeader = groups.length >= 3 && score >= 3
      && /\bdate\b/i.test(text)
      && /\b(amount|total|in|out|credit|debit|cost|withdrawal|deposit)\b/i.test(text)
      && !/\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/.test(text);
    if (looksHeader) {
      if (!header || text !== headerText) {
        header = groups.map((g) => g.text);
        headerText = text;
        boundaries = groups.slice(1).map((g, i) =>
          (groups[i].right + g.left) / 2);
      }
      continue;
    }
    if (!header) continue;
    if (/^(grand total|total)\b/i.test(text)) {
      const amounts = pdfAmountsIn(text)
        .concat([...text.matchAll(/-?[\d,]+\.\d{2}/g)]
          .map((m) => pdfAmountPaise(m[0])));
      if (amounts.length) grandTotalPaise = amounts[amounts.length - 1];
      continue;
    }
    const cells = header.map(() => '');
    for (const item of line.items) {
      const center = item.x + (item.width || 0) / 2;
      let col = boundaries.findIndex((b) => center < b);
      if (col === -1) col = header.length - 1;
      cells[col] = `${cells[col]} ${sanitizeImportText(item.str).trim()}`.trim();
    }
    const hasDate = /\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i.test(text);
    const hasAmount = /-?[\d,]+\.\d{2}/.test(text);
    if (!hasDate && !hasAmount && rows.length) {
      // Wrapped description line: pichhli row ke note cell me jodo.
      const descCol = Math.max(0, header.findIndex((h) =>
        /description|details|particulars|note|narration|expense/i.test(h)));
      rows[rows.length - 1][descCol] =
        `${rows[rows.length - 1][descCol]} ${text}`.trim();
      continue;
    }
    if (cells.some((c) => c !== '')) rows.push(cells);
  }
  if (!header || !rows.length) return null;
  return { headers: header, rows, grand_total_paise: grandTotalPaise };
}
// Generic table: line tolerance strategies, score = date+amount wali
// rows. Header se boundaries pehle se derive hote hain (shifted columns
// chalenge), CSV mapping aage fuzzy scoring se auto-adjust hota hai.
function parseGenericPdfTable(pages) {
  let best = null;
  for (const tolerance of [4, 2, 6, 8]) {
    const table = parseGenericPdfTableOnce(pages, tolerance);
    if (!table) continue;
    const score = table.rows.filter((row) => {
      const text = row.join(' ');
      return /\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}-\d{2}-\d{2}/.test(text)
        && /-?[\d,]+\.\d{2}/.test(text);
    }).length * 10 + table.rows.length;
    if (!best || score > best.score) best = { table, score };
    if (tolerance === 4 && table.rows.length
        && score >= table.rows.length * 10) break;
  }
  return best?.table || null;
}

const pdfCsvCell = (value) => {
  const text = sanitizeImportText(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const pdfRowsToCsv = (headers, rows) =>
  [headers, ...rows].map((r) => r.map(pdfCsvCell).join(',')).join('\n');

async function extractPdfPages(file, onProgress) {
  if (!window.pdfjsLib) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PDFJS_CDN;
      script.onload = resolve;
      script.onerror = () => reject(new Error(
        'PDF reader could not load. Check your internet connection, or import a CSV file instead.'));
      document.head.appendChild(script);
    });
  }
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const data = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data }).promise;
  if (pdf.numPages > PDF_IMPORT_MAX_PAGES) {
    const total = pdf.numPages;
    await pdf.destroy?.();
    throw new Error(`This PDF has ${total} pages. Import up to ${PDF_IMPORT_MAX_PAGES} pages at a time — export a shorter date range and import it in parts.`);
  }
  const pages = [];
  let textChars = 0;
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.map((it) => ({
        str: sanitizeImportText(it.str), x: it.transform[4],
        y: viewport.height - it.transform[5], width: it.width || 0,
      }));
      textChars += items.reduce((s, it) => s + String(it.str).trim().length, 0);
      pages.push({ width: viewport.width, height: viewport.height, items });
      page.cleanup?.();
      if (onProgress && (p === 1 || p % 10 === 0 || p === pdf.numPages)) {
        onProgress(p, pdf.numPages);
      }
      // Bade full-year PDF par phone UI freeze na ho.
      if (p % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    await pdf.destroy?.();
  }
  if (textChars < 50) {
    throw new Error('This looks like a scanned or photo PDF with no readable text. Scanned PDFs cannot be imported reliably — please use the original text PDF or a CSV export.');
  }
  return pages;
}

async function parseCashbookPdfFile(file, onProgress) {
  const pages = await extractPdfPages(file, onProgress);
  const statement = parseKhatabookStatement(pages);
  if (statement) {
    const rows = statement.entries.map((e) => [e.date, e.time,
      e.type.toUpperCase(), e.note, (e.amount_paise / 100).toFixed(2),
      e.mode === 'online' ? 'Online' : 'Cash']);
    return {
      csvText: pdfRowsToCsv(
        ['Date', 'Time', 'Type', 'Note', 'Amount', 'Payment mode'], rows),
      summary: statement.summary, warnings: statement.warnings,
    };
  }
  const table = parseGenericPdfTable(pages);
  if (!table) {
    throw new Error('No readable table was found in this PDF. Try a cashbook statement PDF or a CSV export.');
  }
  const bankLike = /\b(debit|credit|withdrawal|deposit|narration|closing balance)\b/i
    .test(table.headers.join(' '));
  return {
    csvText: pdfRowsToCsv(table.headers, table.rows),
    summary: bankLike ? { suggested_default_mode: 'online' } : null,
    warnings: ['Columns were matched automatically from the PDF table. '
      + 'Open Column mapping only if a column looks wrong.'],
  };
}

async function parseSplitPdfFile(file, onProgress) {
  const pages = await extractPdfPages(file, onProgress);
  const statement = parseSabkaSplitStatement(pages);
  if (statement) {
    return {
      csvText: pdfRowsToCsv(
        ['Date', 'Type', 'Description', 'Category', 'Amount', 'Currency',
          'Paid by', 'Participants', 'Split type', 'Split values', 'From', 'To'],
        statement.rows),
      summary: statement.grand_total_paise !== null
        ? { total_amount_paise: Math.abs(statement.grand_total_paise) } : null,
      warnings: statement.warnings,
    };
  }
  const table = parseGenericPdfTable(pages);
  if (!table) {
    throw new Error('No readable table was found in this PDF. Try a split statement PDF or a CSV export.');
  }
  return {
    csvText: pdfRowsToCsv(table.headers, table.rows),
    summary: table.grand_total_paise !== null
      ? { total_amount_paise: Math.abs(table.grand_total_paise) } : null,
    warnings: ['Columns were matched automatically from the PDF table. '
      + 'Open Column mapping only if a column looks wrong.'],
  };
}

// Tests ke liye (browser me harmless).
globalThis.__sabkaPdfImport = { parseKhatabookStatement, parseSabkaSplitStatement, parseGenericPdfTable,
  pdfPagesToLines, pdfAmountPaise, pdfRowsToCsv, detectImportFileKind,
  makePdfDateResolver, pdfValidDate, pdfIsoValid,
  sanitizeImportText, PDF_IMPORT_MAX_PAGES };
