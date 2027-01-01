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
  .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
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
function pdfPagesToLines(pages) {
  const lines = [];
  pages.forEach((page, pageIndex) => {
    const items = [...(page.items || [])]
      .filter((it) => sanitizeImportText(it.str).trim() !== '')
      .sort((a, b) => a.y - b.y || a.x - b.x);
    let current = null;
    for (const item of items) {
      if (!current || Math.abs(item.y - current.y) > 4) {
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

// ---- Khatabook-style detailed cashbook statement (exact format) ----
// Columns: Date | Total IN | Total OUT | Daily Balance | Total Balance.
// Date group "01 Dec / 2 Entries", entry time + note, amount IN ya OUT
// column me, ONLINE label = online, bina label = cash. Total Balance ka
// formula PDF khud batata hai: kuch statements me sirf cash, kuch me
// cash+online. Isliye opening offset guess nahi hota — har din ke
// Total Balance se formula + opening dono auto-detect hote hain.
function parseKhatabookStatement(pages) {
  const lines = pdfPagesToLines(pages);
  const fullText = lines.map((l) => l.text).join('\n');
  if (!/Cashbook Statement/i.test(fullText) || !/Daily Balance/i.test(fullText)) {
    return null;
  }
  const warnings = [];
  const range = fullText.match(
    /(\d{1,2}) (\w{3}) (\d{4})\s*-\s*(\d{1,2}) (\w{3}) (\d{4})/);
  const iso = (d, mon, y) =>
    `${y}-${String(PDF_MONTHS[mon.toLowerCase()] || 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dateFrom = range ? iso(range[1], range[2], range[3]) : null;
  const dateTo = range ? iso(range[4], range[5], range[6]) : null;
  const startYear = range ? Number(range[3]) : new Date().getFullYear();
  const endYear = range ? Number(range[6]) : startYear;
  const dateFor = (day, mon) => {
    const month = PDF_MONTHS[mon.toLowerCase()];
    for (let y = startYear; y <= endYear; y++) {
      const candidate = iso(day, mon, y);
      if ((!dateFrom || candidate >= dateFrom) && (!dateTo || candidate <= dateTo)) {
        return candidate;
      }
      if (month && y === endYear) return candidate;
    }
    return iso(day, mon, startYear);
  };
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
    .map((it) => sanitizeImportText(it.str).trim()).join(' ').trim();

  const entries = [];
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
    const dayMatch = text.match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i);
    if (dayMatch && pdfAmountsIn(text).length >= 4) {
      const amounts = pdfAmountsIn(text);
      currentDay = {
        date: dateFor(dayMatch[1], dayMatch[2]),
        total_in_paise: amounts[0], total_out_paise: amounts[1],
        daily_balance_paise: amounts[2], total_balance_paise: amounts[3],
        entry_count: null,
      };
      days.push(currentDay);
      lastEntry = null; pendingEntry = null;
      continue;
    }
    if (dayMatch && !pdfAmountsIn(text).length) {
      // Asal statement me day totals agli line par aate hain.
      currentDay = { date: dateFor(dayMatch[1], dayMatch[2]),
        total_in_paise: null, total_out_paise: null,
        daily_balance_paise: null, total_balance_paise: null,
        entry_count: null };
      days.push(currentDay);
      lastEntry = null; pendingEntry = null;
      continue;
    }
    if (currentDay && currentDay.total_in_paise === null
        && pdfAmountsIn(text).length >= 4 && !/^\d{1,2}:\d{2}/.test(text)) {
      const amounts = pdfAmountsIn(text);
      [currentDay.total_in_paise, currentDay.total_out_paise,
        currentDay.daily_balance_paise, currentDay.total_balance_paise] = amounts;
      continue;
    }
    const countMatch = text.match(/^(\d+) Entr(?:y|ies)$/i);
    if (countMatch && currentDay) {
      currentDay.entry_count = Number(countMatch[1]);
      continue;
    }
    const timeMatch = text.match(/^(\d{1,2}:\d{2}(?:AM|PM))\b/i);
    if (timeMatch && currentDay) {
      pendingEntry = { date: currentDay.date,
        time: timeMatch[1].toUpperCase(),
        mode: line.items.some((it) => it.str === 'ONLINE') ? 'online' : 'cash', note: '' };
      lastEntry = null;
      // Amount usi line par bhi ho sakta hai.
      const amountItem = line.items.find((it) => /₹/.test(it.str));
      if (amountItem) {
        const amount = pdfAmountsIn(amountItem.str)[0] ?? pdfAmountPaise(amountItem.str);
        const centerFrac = (amountItem.x + (amountItem.width || 0) / 2)
          / (line.width || 596);
        lastEntry = { ...pendingEntry, type: centerFrac < 0.383 ? 'in' : 'out',
          note: '', amount_paise: Math.abs(amount) };
        entries.push(lastEntry);
        pendingEntry = null;
      }
      continue;
    }
    if (pendingEntry) {
      const amountItem = line.items.find((it) => /₹/.test(it.str));
      if (amountItem) {
        const amount = pdfAmountsIn(amountItem.str)[0] ?? pdfAmountPaise(amountItem.str);
        const centerFrac = (amountItem.x + (amountItem.width || 0) / 2)
          / (line.width || 596);
        lastEntry = { ...pendingEntry,
          type: centerFrac < 0.383 ? 'in' : 'out', note: '',
          amount_paise: Math.abs(amount),
          mode: line.items.some((it) => it.str === 'ONLINE')
            ? 'online' : pendingEntry.mode,
          note: pendingEntry.note || '' };
        const noteOnLine = line.items
          .filter((it) => it.x < (line.width || 596) * 0.205 && it.str !== 'ONLINE')
          .map((it) => sanitizeImportText(it.str).trim()).join(' ');
        if (noteOnLine) {
          lastEntry.note = `${lastEntry.note} ${noteOnLine}`.trim();
        }
        entries.push(lastEntry);
        pendingEntry = null;
        continue;
      }
      // Note amount se pehle wrap ho sakta hai — pending rakho.
      if (line.items.every((it) => it.x < (line.width || 596) * 0.205)) {
        pendingEntry.note = joinPdfNote(pendingEntry.note || '', text);
        continue;
      }
      warnings.push(`Entry at ${pendingEntry.time} on ${pendingEntry.date} has no readable amount and was skipped.`);
      pendingEntry = null;
    }
    // Note line: sirf date column me text, pichhli entry ka note.
    if (lastEntry && line.items.every((it) => it.x < (line.width || 596) * 0.205)
        && !/^\d+ Entr/i.test(text)) {
      lastEntry.note = joinPdfNote(lastEntry.note, text);
    }
  }
  if (!entries.length && !days.length) return null;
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
    if (!bad.length) return;
    const examples = bad.slice(0, 3).map((d) => d.day.date).join(', ');
    warnings.push(`${label}: ${bad.length} of ${days.length} days`
      + `${bad.length > 3 ? ` (for example ${examples})` : ` (${examples})`}.`);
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
  const balanceCandidates = [
    ['cash', 'Cash only', (d) => d.cashNet],
    ['total', 'Cash + Online', (d) => d.totalNet],
    ['online', 'Online only', (d) => d.onlineNet],
  ].map(([name, label, pick], order) => {
    let cumulative = 0;
    const offsets = [];
    for (const d of dayFacts) {
      cumulative += pick(d);
      if (d.day.total_balance_paise !== null) {
        offsets.push({ date: d.day.date,
          offset: d.day.total_balance_paise - cumulative });
      }
    }
    const counts = new Map();
    for (const o of offsets) counts.set(o.offset, (counts.get(o.offset) || 0) + 1);
    const [bestOffset = null, matched = 0] = [...counts.entries()]
      .sort((a, b) => b[1] - a[1]
        || (opening !== null && a[0] === opening ? -1 : 0)
        || (opening !== null && b[0] === opening ? 1 : 0))[0] || [];
    return { name, label, order, offsets, opening: bestOffset, matched,
      total: offsets.length,
      summaryOpeningMatches: opening !== null && bestOffset === opening };
  }).sort((a, b) => b.matched - a.matched
    || Number(b.summaryOpeningMatches) - Number(a.summaryOpeningMatches)
    || a.order - b.order);
  const balance = balanceCandidates[0];
  const inferredOpening = balance?.total ? balance.opening : opening;
  const lastDayBalance = [...days].reverse()
    .find((d) => d.total_balance_paise !== null)?.total_balance_paise ?? null;
  const inferredClosing = lastDayBalance ?? closing;
  if (balance?.total && balance.matched < balance.total) {
    const bad = balance.offsets.filter((o) => o.offset !== balance.opening);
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
    },
  };
}

// ---- Generic PDF table (bank/cashbook/split statements) ----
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
function parseGenericPdfTable(pages) {
  const lines = pdfPagesToLines(pages);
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
globalThis.__sabkaPdfImport = { parseKhatabookStatement, parseGenericPdfTable,
  pdfPagesToLines, pdfAmountPaise, pdfRowsToCsv, detectImportFileKind,
  sanitizeImportText, PDF_IMPORT_MAX_PAGES };
