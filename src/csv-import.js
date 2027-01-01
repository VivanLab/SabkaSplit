// Import parsing/mapping; server authoritative, money integer paise.
import { CATEGORIES, computeBalances, computeSplits, suggestCategory } from './money.js';
import { autoMappingFor as autoMappingWithDeps, cashModeFor, cashTypeFor,
  groupImportIssues, headerScore as headerScoreWithDeps, parseCsvTime }
  from './csv-import-auto.js';
export { groupImportIssues, parseCsvTime };

export const CSV_IMPORT_MAX_BYTES = 1_000_000;
export const CSV_IMPORT_MAX_ROWS = 500;
export const CSV_IMPORT_MAX_COLUMNS = 64;
export const CSV_SKIP_MEMBER = '__skip__';

const FIELD_ALIASES = {
  date: ['date', 'entry date', 'transaction date', 'txn date', 'txn dt',
    'transaction dt', 'value date', 'posting date', 'day', 'dated'],
  description: ['description', 'desc', 'title', 'expense', 'item', 'particulars',
    'details', 'detail', 'note', 'notes', 'name', 'expense name', 'transaction',
    'narration', 'remarks', 'remark', 'memo'],
  category: ['category', 'cat', 'expense category', 'group'],
  amount: ['amount', 'amt', 'cost', 'total', 'total amount', 'amount inr',
    'amount rs', 'amount (rs)', 'amount (inr)', 'price', 'value',
    'expense amount', 'sum', 'txn amount', 'transaction amount'],
  amount_in: ['amount in', 'cash in', 'credit', 'credit amount', 'deposit',
    'deposit amt', 'deposit amount', 'money in', 'received amount'],
  amount_out: ['amount out', 'cash out', 'debit', 'debit amount',
    'withdrawal', 'withdrawal amt', 'withdrawal amount', 'money out',
    'paid amount'],
  balance: ['balance', 'running balance', 'closing balance',
    'available balance', 'balance amount'],
  currency: ['currency', 'curr', 'currency code'],
  paid_by: ['paid by', 'payer', 'paidby', 'who paid', 'spender', 'paid',
    'received by', 'paid by name'],
  participants: ['participants', 'participant', 'split with', 'split between',
    'members', 'people', 'shared with', 'split among', 'for whom',
    'beneficiaries', 'split members'],
  split_type: ['split type', 'split method', 'division type', 'split'],
  split_values: ['split values', 'split value', 'shares', 'share', 'split shares',
    'member shares', 'exact amounts', 'exact amount', 'exact split', 'percent',
    'percentage', 'percentages', 'split percent', 'split percentage'],
  type: ['type', 'transaction type', 'entry type', 'kind', 'mode'],
  from: ['from', 'paid from', 'sender', 'settlement from', 'from member'],
  to: ['to', 'paid to', 'receiver', 'recipient', 'settlement to', 'to member'],
};
const ALIAS_TO_FIELD = new Map();
for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
  for (const alias of aliases) if (!ALIAS_TO_FIELD.has(alias)) ALIAS_TO_FIELD.set(alias, field);
}
export const CSV_IMPORT_FIELDS = [
  'ignore', 'date', 'description', 'category', 'amount', 'amount_in',
  'amount_out', 'balance', 'currency', 'paid_by', 'participants',
  'split_type', 'split_values', 'type', 'from', 'to', 'member_balance',
];

const CATEGORY_ALIASES = new Map(Object.entries({
  food: 'khana', dining: 'khana', restaurant: 'khana', 'food & drink': 'khana',
  'food and drink': 'khana', meals: 'khana', groceries: 'groceries',
  grocery: 'groceries', transport: 'travel', transportation: 'travel',
  travel: 'travel', taxi: 'travel', fuel: 'fuel', petrol: 'fuel',
  accommodation: 'stay', lodging: 'stay', hotel: 'stay', stay: 'stay',
  shopping: 'shopping', home: 'ghar', household: 'ghar', rent: 'rent',
  utilities: 'bills', utility: 'bills', bills: 'bills', 'bills & utilities': 'bills',
  medical: 'health', health: 'health', education: 'education',
  entertainment: 'fun', fun: 'fun', gifts: 'gifts', gift: 'gifts',
  work: 'work', business: 'work', fees: 'fees', fee: 'fees', other: 'other',
  payment: 'other', settlement: 'other', general: 'other', misc: 'other',
  miscellaneous: 'other',
}));
for (const c of CATEGORIES) {
  CATEGORY_ALIASES.set(c.key.toLowerCase(), c.key);
  CATEGORY_ALIASES.set(c.label.toLowerCase(), c.key);
}

export const normalizeCsvName = (value) => String(value || '')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function cleanCsvText(value, max = 200) {
  let text = String(value ?? '').replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max).trim();
  // Spreadsheet formula text is data only. A leading apostrophe also stops
  // it becoming a formula if the text is exported to CSV again later.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return text;
}

const headerKey = (value) => normalizeCsvName(
  String(value || '').replace(/\((?:inr|rs\.?|₹)\)/gi, ' '));
const headerScore = (row, aliasMap = ALIAS_TO_FIELD) =>
  headerScoreWithDeps(row, aliasMap, { headerKey });

export function parseDelimitedCsv(text, delimiter) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const src = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; continue; }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
      continue;
    }
    cell += ch;
  }
  if (quoted) return { error: 'The CSV has an unfinished quoted field. Please check the file and try again.' };
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { rows };
}

export function detectCsv(text, { maxRows = CSV_IMPORT_MAX_ROWS, aliasMap = ALIAS_TO_FIELD } = {}) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  if (!raw.trim()) return { error: 'Choose a CSV file with at least one row.' };
  if (/%PDF-\d/.test(raw.slice(0, 1024))) {
    return { error: 'This is a PDF file. Please choose it again so the PDF reader can open it.' };
  }
  // PDF text layer se kabhi NUL/control glyph note me aa jata hai; us ek
  // character par poori file reject nahi hogi, saaf karke aage badho.
  const src = raw.replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  let best = null;
  for (const delimiter of [',', ';', '\t']) {
    const parsed = parseDelimitedCsv(src, delimiter);
    if (parsed.error) continue;
    const rows = parsed.rows.filter((r) => r.some((c) => String(c).trim() !== ''));
    if (!rows.length) continue;
    const widths = rows.slice(0, 30).map((r) => r.length);
    const commonWidth = widths.sort((a, b) =>
      widths.filter((x) => x === b).length - widths.filter((x) => x === a).length)[0] || 1;
    const consistent = widths.filter((w) => w === commonWidth).length;
    const bestHeader = Math.max(...rows.slice(0, 20).map((r) => headerScore(r, aliasMap)), 0);
    const score = bestHeader * 20 + consistent * 2 + Math.min(commonWidth, 12)
      + (commonWidth > 1 ? 10 : 0);
    if (!best || score > best.score) best = { delimiter, rows: parsed.rows, score };
  }
  if (!best) return { error: 'Could not read this CSV file. Please check the file and try again.' };

  const nonBlank = best.rows
    .map((cells, index) => ({ cells, sourceRow: index + 1 }))
    .filter((r) => r.cells.some((c) => String(c).trim() !== ''));
  let headerAt = -1, bestScore = 0;
  for (let i = 0; i < Math.min(nonBlank.length, 20); i++) {
    const cells = nonBlank[i].cells;
    const hasDateOrAmount = cells.some((c) => {
      const v = String(c).trim();
      return v && (!parseCsvDate(v).error || !parseCsvAmount(v).error);
    });
    // Headerless data row me date/amount hota hai. Sirf IN/OUT/Cash jaisi
    // values par header reject nahi hoga, kyunki Cash In / Debit / Credit
    // asal header bhi hote hain.
    if (hasDateOrAmount) continue;
    const score = headerScore(cells, aliasMap);
    if (score > bestScore) { bestScore = score; headerAt = i; }
  }
  const hasHeader = headerAt >= 0 && bestScore >= 6;
  let headers, dataRows, titleRows = [];
  if (hasHeader) {
    headers = nonBlank[headerAt].cells.map((h, i) =>
      cleanCsvText(h, 80) || `Column ${i + 1}`);
    titleRows = nonBlank.slice(0, headerAt);
    dataRows = nonBlank.slice(headerAt + 1);
  } else {
    const width = Math.max(...nonBlank.map((r) => r.cells.length), 1);
    headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    dataRows = nonBlank;
  }
  if (headers.length > CSV_IMPORT_MAX_COLUMNS) {
    return { error: `This CSV has too many columns (maximum ${CSV_IMPORT_MAX_COLUMNS}).` };
  }
  if (dataRows.length > maxRows) {
    return { error: `This CSV has ${dataRows.length} rows. Import up to ${maxRows} rows at a time.` };
  }
  return { delimiter: best.delimiter, headers, dataRows, titleRows, hasHeader };
}

export function parseCsvAmount(value) {
  let text = String(value ?? '').trim();
  if (!text) return { error: 'Amount is missing' };
  let negative = false;
  if (/^\(.*\)$/.test(text)) { negative = true; text = text.slice(1, -1).trim(); }
  if (/^-/.test(text)) { negative = true; text = text.slice(1).trim(); }
  if (/^\+/.test(text)) text = text.slice(1).trim();
  if (/\bcr$/i.test(text)) text = text.replace(/\bcr$/i, '').trim();
  if (/\bdr$/i.test(text)) text = text.replace(/\bdr$/i, '').trim();
  text = text.replace(/₹/g, '').replace(/\b(?:inr|rs\.?)\b/gi, '')
    .replace(/[\s,]/g, '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return { error: `Amount “${cleanCsvText(value, 40)}” is not a valid number` };
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > 2 && !/^0*$/.test(fraction.slice(2))) {
    return { error: `Amount “${cleanCsvText(value, 40)}” has more than 2 decimal places` };
  }
  const paise = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  if (!Number.isSafeInteger(paise)) return { error: 'Amount is too large' };
  return { paise: negative ? -paise : paise };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7,
  aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const validDate = (y, m, d) => {
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
};
export function parseCsvDate(value) {
  const text = String(value ?? '').trim();
  if (!text) return { error: 'Date is missing' };
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/);
  if (m) {
    const date = validDate(+m[1], +m[2], +m[3]);
    return date ? { date } : { error: `Date “${cleanCsvText(text, 40)}” is not valid` };
  }
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let year = +m[3]; if (year < 100) year += year >= 70 ? 1900 : 2000;
    // India-first: DD/MM/YYYY. Only swap when the first part cannot be a day.
    const date = +m[1] > 12 && +m[2] <= 12
      ? validDate(year, +m[1], +m[2]) : validDate(year, +m[2], +m[1]);
    return date ? { date } : { error: `Date “${cleanCsvText(text, 40)}” is not valid` };
  }
  m = text.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{2,4})$/);
  if (m && MONTHS[m[2].slice(0, 4).toLowerCase()] || m && MONTHS[m[2].slice(0, 3).toLowerCase()]) {
    let year = +m[3]; if (year < 100) year += year >= 70 ? 1900 : 2000;
    const month = MONTHS[m[2].slice(0, 4).toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()];
    const date = validDate(year, month, +m[1]);
    return date ? { date } : { error: `Date “${cleanCsvText(text, 40)}” is not valid` };
  }
  m = text.match(/^([A-Za-z]{3,9})[ -](\d{1,2}),?[ -](\d{4})$/);
  if (m) {
    const month = MONTHS[m[1].slice(0, 4).toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()];
    const date = month ? validDate(+m[3], month, +m[2]) : null;
    return date ? { date } : { error: `Date “${cleanCsvText(text, 40)}” is not valid` };
  }
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000);
    const date = validDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    if (date) return { date };
  }
  return { error: `Date “${cleanCsvText(text, 40)}” is not in a supported format` };
}

const splitNames = (value) => String(value ?? '')
  .split(/[;|\n,]+/).map((x) => cleanCsvText(x, 80)).filter(Boolean);

function parseValueSpec(value) {
  const text = String(value ?? '').trim();
  if (!text) return { entries: [], aligned: [] };
  const chunks = text.split(/[;|\n]+/).map((x) => x.trim()).filter(Boolean);
  const entries = [];
  let named = 0;
  for (const chunk of chunks) {
    const m = chunk.match(/^(.+?)\s*(?::|=|x|×)\s*(-?[\d,]+(?:\.\d+)?\s*%?)$/i)
      || chunk.match(/^(.+?)\s+(-?[\d,]+(?:\.\d+)?\s*%)$/);
    if (m && !/^-?[\d,]+(?:\.\d+)?%?$/.test(m[1].trim())) {
      entries.push({ name: cleanCsvText(m[1], 80), value: m[2].trim() });
      named++;
    }
  }
  if (named && named === chunks.length) return { entries, aligned: [] };
  const aligned = text.split(/[;|,\n]+/).map((x) => x.trim()).filter(Boolean);
  return { entries: [], aligned };
}

function autoDeps() {
  return { headerKey, normalizeName: normalizeCsvName,
    parseDate: parseCsvDate, parseAmount: parseCsvAmount,
    parseTime: parseCsvTime, typeFor: cashTypeFor, modeFor: cashModeFor };
}
const autoMappingFor = (opts) => autoMappingWithDeps(opts);
function autoColumnMapping(headers, hasHeader, dataRows = []) {
  const result = autoMappingFor({ headers, dataRows, hasHeader,
    aliasMap: ALIAS_TO_FIELD, deps: autoDeps(),
    fields: CSV_IMPORT_FIELDS.filter((f) => f !== 'ignore'
      && f !== 'member_balance'),
    required: ['date'] });
  const { mapping } = result;
  const fields = new Set(Object.values(mapping));
  if (!fields.has('amount') && !fields.has('amount_in')
      && !fields.has('amount_out')) {
    result.meta.confidence = 'review';
    result.meta.missing_fields.push('amount');
    result.meta.ambiguous_fields.push('amount');
  }
  const unmapped = headers.map((h, i) => i)
    .filter((i) => mapping[i] === 'ignore');
  // Splitwise-style: core columns first, then one net-balance column per
  // member. Sirf numeric unmapped columns; Balance column member nahi hai.
  if (hasHeader && fields.has('date') && fields.has('description')
      && fields.has('amount') && unmapped.length >= 2) {
    const numeric = unmapped.filter((i) => {
      const values = dataRows.slice(0, 250)
        .map((r) => String(r.cells[i] ?? '').trim()).filter(Boolean);
      return values.length
        && values.filter((v) => !parseCsvAmount(v).error).length
          / values.length >= 0.6;
    });
    if (numeric.length >= 2 && numeric.length === unmapped.length) {
      for (const i of numeric) mapping[i] = 'member_balance';
    }
  }
  return result;
}
function categoryFor(rawCategory, description) {
  const raw = cleanCsvText(rawCategory, 80);
  if (raw) {
    const alias = CATEGORY_ALIASES.get(raw.toLowerCase())
      || CATEGORY_ALIASES.get(normalizeCsvName(raw));
    if (alias) return { category: alias, corrected: alias !== raw };
    const suggested = suggestCategory(`${raw} ${description}`);
    return { category: suggested, corrected: true, unknown: raw };
  }
  return { category: suggestCategory(description), corrected: false };
}

function typeFor(rawType, rawCategory, description) {
  const text = normalizeCsvName(`${rawType || ''}`);
  if (['settlement', 'payment', 'settle', 'settled', 'paid back', 'reimbursement'].includes(text)) return 'settlement';
  if (['income', 'received', 'credit', 'refund'].includes(text)) return 'income';
  if (['transfer', 'sent', 'gave'].includes(text)) return 'transfer';
  if (['expense', 'spent', 'debit', 'purchase'].includes(text)) return 'expense';
  if (normalizeCsvName(rawCategory) === 'payment') return 'settlement';
  if (!text && /\bsettlement\b/i.test(description || '')) return 'settlement';
  return text ? null : 'expense';
}

export const entryImportSignature = (e) => JSON.stringify([
  'entry', e.type, e.entry_date, normalizeCsvName(e.description),
  e.amount_paise, e.category, e.payer_id,
  [...(e.splits || [])].map((s) => [s.member_id, s.amount_paise])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
]);
export const settlementImportSignature = (s) => JSON.stringify([
  'settlement', s.entry_date || String(new Date(s.created_at).toISOString()).slice(0, 10),
  s.from_id, s.to_id, s.amount_paise,
]);

function reconstructNetRow({ nets, amountPaise, type }) {
  // nets: Map member_id -> net paise (positive = should receive / paid more).
  const positives = [...nets.entries()].filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, left: v }));
  const negatives = [...nets.entries()].filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, left: -v }));
  if (type === 'settlement') {
    const settlements = [];
    let i = 0, j = 0;
    while (i < positives.length && j < negatives.length) {
      const pay = Math.min(positives[i].left, negatives[j].left);
      if (pay > 0) settlements.push({ from_id: positives[i].id, to_id: negatives[j].id, amount_paise: pay });
      positives[i].left -= pay; negatives[j].left -= pay;
      if (!positives[i].left) i++;
      if (!negatives[j].left) j++;
    }
    return { settlements };
  }
  const totalPositive = positives.reduce((s, x) => s + x.left, 0);
  if (!positives.length) return { error: 'Member balance columns do not show who paid' };
  if (amountPaise < totalPositive) {
    return { error: 'Member balances are larger than the expense amount, so this row cannot be rebuilt safely' };
  }
  // Preserve the original cost and exact balances. Each positive member is
  // a payer; their own share is part of (cost - total positive balance),
  // allocated by net balance. Negative members' shares are allocated across
  // payer entries so every entry sums exactly.
  const ownShareTotal = amountPaise - totalPositive;
  const ownShares = totalPositive
    ? computeSplits(Math.max(ownShareTotal, 1), 'shares',
      positives.map((p) => ({ member_id: p.id, shares: p.left })))
    : [];
  const ownById = new Map(ownShares.map((s) => [s.member_id, ownShareTotal ? s.amount_paise : 0]));
  const debtQueue = negatives.map((x) => ({ ...x }));
  const entries = [];
  for (const payer of positives) {
    let debtLeft = payer.left;
    const splits = [];
    const own = ownById.get(payer.id) || 0;
    if (own > 0) splits.push({ member_id: payer.id, amount_paise: own });
    while (debtLeft > 0 && debtQueue.length) {
      const take = Math.min(debtLeft, debtQueue[0].left);
      if (take > 0) splits.push({ member_id: debtQueue[0].id, amount_paise: take });
      debtLeft -= take; debtQueue[0].left -= take;
      if (!debtQueue[0].left) debtQueue.shift();
    }
    const paid = payer.left + own;
    if (paid > 0 && splits.length) {
      entries.push({ payer_id: payer.id, amount_paise: paid, splits });
    }
  }
  return { entries };
}

export function normalizeCsvImport({
  csvText, columnMapping = null, memberMapping = {}, members = [],
  existingSignatures = new Set(), existingBalances = new Map(),
  alreadyImported = false, defaults = null,
} = {}) {
  const detected = detectCsv(csvText);
  if (detected.error) return { error: detected.error };
  const { headers, dataRows, titleRows, hasHeader, delimiter } = detected;
  const auto = autoColumnMapping(headers, hasHeader, dataRows);
  const autoMapping = auto.mapping;
  const mapping = {};
  const usedFields = new Set();
  const warnings = [];
  headers.forEach((_, i) => {
    let field = columnMapping?.[i] ?? columnMapping?.[String(i)] ?? autoMapping[i];
    if (!CSV_IMPORT_FIELDS.includes(field)) field = 'ignore';
    if (field !== 'ignore' && field !== 'member_balance' && usedFields.has(field)) {
      const label = field.replaceAll('_', ' ');
      if (!warnings.some((w) => w.includes(`already provides ${label}`))) {
        warnings.push(`Extra ${label} columns were ignored because one column already provides ${label}.`);
      }
      field = 'ignore';
    }
    if (field !== 'ignore' && field !== 'member_balance') usedFields.add(field);
    mapping[i] = field;
  });
  const fieldIndex = {};
  headers.forEach((_, i) => { if (mapping[i] !== 'ignore' && mapping[i] !== 'member_balance') fieldIndex[mapping[i]] = i; });
  const memberBalanceCols = headers.map((h, i) => ({ header: h, index: i }))
    .filter((x) => mapping[x.index] === 'member_balance');
  const format = memberBalanceCols.length >= 2
    ? 'Splitwise-style member balances'
    : hasHeader ? 'Generic CSV' : 'Generic CSV (no header row)';
  if (!('amount' in fieldIndex) && !('amount_in' in fieldIndex)
      && !('amount_out' in fieldIndex)) {
    return { error: 'Columns could not be matched automatically. Choose the amount column below.', headers, mapping, format, mapping_meta: auto.meta };
  }
  if (!('date' in fieldIndex)) {
    return { error: 'Columns could not be matched automatically. Choose the date column below.', headers, mapping, format, mapping_meta: auto.meta };
  }

  const memberById = new Map(members.map((m) => [m.id, m]));
  const autoMember = (name) => {
    const key = normalizeCsvName(name);
    if (!key) return null;
    const exact = members.filter((m) =>
      normalizeCsvName(m.name) === key || normalizeCsvName(m.username) === key);
    if (exact.length === 1) return exact[0].id;
    const partial = members.filter((m) => {
      const full = normalizeCsvName(m.name);
      const tokens = full.split(' ');
      return tokens.includes(key) || full.startsWith(`${key} `) || key.startsWith(`${full} `);
    });
    return partial.length === 1 ? partial[0].id : null;
  };

  // Collect every CSV person name first so the preview can ask for mapping
  // even when some rows also have other problems.
  const valueOf = (row, field) => field in fieldIndex ? String(row.cells[fieldIndex[field]] ?? '') : '';
  const csvNames = new Map();
  const rememberName = (name) => {
    const clean = cleanCsvText(name, 80);
    if (clean && !csvNames.has(normalizeCsvName(clean))) csvNames.set(normalizeCsvName(clean), clean);
  };
  for (const col of memberBalanceCols) rememberName(col.header);
  for (const row of dataRows) {
    splitNames(valueOf(row, 'paid_by')).forEach(rememberName);
    splitNames(valueOf(row, 'participants')).forEach(rememberName);
    splitNames(valueOf(row, 'from')).forEach(rememberName);
    splitNames(valueOf(row, 'to')).forEach(rememberName);
    parseValueSpec(valueOf(row, 'split_values')).entries.forEach((e) => rememberName(e.name));
  }
  const suggestedMemberMapping = {};
  for (const name of csvNames.values()) {
    const explicit = memberMapping?.[name];
    if (explicit === CSV_SKIP_MEMBER || memberById.has(explicit)) suggestedMemberMapping[name] = explicit;
    else {
      const auto = autoMember(name);
      if (auto) suggestedMemberMapping[name] = auto;
    }
  }
  const resolveName = (name) => {
    const clean = cleanCsvText(name, 80);
    const mapped = suggestedMemberMapping[clean];
    if (mapped === CSV_SKIP_MEMBER) return { skip: true, name: clean };
    if (memberById.has(mapped)) return { id: mapped, name: clean };
    return { unresolved: true, name: clean };
  };

  const issues = [];
  const ready = [];
  const seenSignatures = new Set();
  const unresolvedUsed = new Set();
  let duplicateCount = 0, skippedCount = 0, validSourceRows = 0;
  let totalAmountPaise = 0, totalExpensePaise = 0, parsedAmountPaise = 0, parsedCount = 0;
  const dates = [];
  const sample = [];
  const addIssue = (row, severity, reason, description = '') => {
    if (issues.length < 2000) issues.push({ row, severity, reason, description: cleanCsvText(description, 100) });
  };
  for (const row of titleRows) {
    addIssue(row.sourceRow, 'skipped', 'Title row before the CSV header was skipped');
  }

  const acceptGenerated = (sourceRow, generated, description) => {
    let accepted = 0;
    for (const item of generated) {
      parsedAmountPaise += item.amount_paise; parsedCount++;
      item.signature = item.kind === 'settlement'
        ? settlementImportSignature(item) : entryImportSignature(item);
      if (existingSignatures.has(item.signature) || seenSignatures.has(item.signature)) {
        duplicateCount++;
        addIssue(sourceRow, 'duplicate', 'Duplicate row — already in this list or repeated in the file', description);
        continue;
      }
      seenSignatures.add(item.signature);
      ready.push(item);
      accepted++;
      totalAmountPaise += item.amount_paise;
      if (item.kind === 'entry' && item.type === 'expense') totalExpensePaise += item.amount_paise;
      dates.push(item.entry_date);
      if (sample.length < 8) {
        sample.push({
          row: sourceRow, date: item.entry_date,
          type: item.kind === 'settlement' ? 'settlement' : item.type,
          description: item.description, category: item.category || 'other',
          amount_paise: item.amount_paise,
          paid_by: item.kind === 'settlement'
            ? memberById.get(item.from_id)?.name || ''
            : memberById.get(item.payer_id)?.name || '',
          participants: item.kind === 'settlement'
            ? [memberById.get(item.to_id)?.name || '']
            : item.splits.map((s) => memberById.get(s.member_id)?.name || ''),
        });
      }
    }
    if (accepted) validSourceRows++;
    return accepted;
  };

  for (const row of dataRows) {
    const descriptionRaw = valueOf(row, 'description');
    const description = cleanCsvText(descriptionRaw, 200);
    const rawCategory = valueOf(row, 'category');
    const amountInText = valueOf(row, 'amount_in').trim();
    const amountOutText = valueOf(row, 'amount_out').trim();
    const amountText = valueOf(row, 'amount').trim()
      || amountInText || amountOutText;
    const dateText = valueOf(row, 'date');
    const isSummary = /^(total|grand total|balance|closing balance|opening balance|summary)\b/i
      .test(description) && (!dateText.trim() || !valueOf(row, 'paid_by').trim());
    if (isSummary) {
      skippedCount++;
      addIssue(row.sourceRow, 'skipped', 'Summary/total row was skipped', description);
      continue;
    }
    const currency = cleanCsvText(valueOf(row, 'currency'), 20).toUpperCase();
    if (currency && !['INR', 'RS', 'RS.', '₹', 'RUPEE', 'RUPEES'].includes(currency)) {
      skippedCount++;
      addIssue(row.sourceRow, 'error', `Currency ${currency} is not supported. SabkaSplit imports INR only; this row was not converted.`, description);
      continue;
    }
    const parsedDate = parseCsvDate(dateText);
    if (parsedDate.error) {
      skippedCount++; addIssue(row.sourceRow, 'error', parsedDate.error, description); continue;
    }
    const parsedAmount = parseCsvAmount(amountText);
    if (parsedAmount.error) {
      skippedCount++; addIssue(row.sourceRow, 'error', parsedAmount.error, description); continue;
    }
    if (parsedAmount.paise === 0) {
      skippedCount++; addIssue(row.sourceRow, 'skipped', 'Zero-amount row was skipped', description); continue;
    }
    let type = typeFor(valueOf(row, 'type'), rawCategory, description);
    if (amountInText && amountOutText
        && parseCsvAmount(amountInText).paise
        && parseCsvAmount(amountOutText).paise) {
      skippedCount++;
      addIssue(row.sourceRow, 'error',
        'Both money-in and money-out columns have amounts in this row. Split it into two rows.', description);
      continue;
    }
    if (!valueOf(row, 'type').trim() && amountInText && !amountOutText) type = 'income';
    if (!valueOf(row, 'type').trim() && amountOutText && !amountInText) type = 'expense';
    if (!type) {
      skippedCount++;
      addIssue(row.sourceRow, 'error', `Type “${cleanCsvText(valueOf(row, 'type'), 40)}” is not supported`, description);
      continue;
    }
    const cat = categoryFor(rawCategory, description);
    if (cat.unknown) {
      addIssue(row.sourceRow, 'warning', `Category “${cat.unknown}” was corrected to ${CATEGORIES.find((c) => c.key === cat.category)?.label || 'Other'}`, description);
    }

    // Splitwise-style net-balance columns.
    const netCells = memberBalanceCols.map((col) => ({
      name: col.header, value: String(row.cells[col.index] ?? '').trim(),
    }));
    if (netCells.length >= 2 && netCells.some((x) => x.value !== '')) {
      const nets = new Map();
      let bad = null, skip = false;
      for (const cell of netCells) {
        const resolved = resolveName(cell.name);
        if (resolved.skip) { skip = true; continue; }
        if (resolved.unresolved) {
          unresolvedUsed.add(cell.name);
          bad = `Member “${cell.name}” is not matched to a list member`;
          continue;
        }
        const parsed = cell.value === '' ? { paise: 0 } : parseCsvAmount(cell.value);
        if (parsed.error) { bad = `Member balance for “${cell.name}” is not a valid amount`; continue; }
        nets.set(resolved.id, (nets.get(resolved.id) || 0) + parsed.paise);
      }
      if (skip) {
        skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row skipped because a member was set to “Skip rows”', description); continue;
      }
      if (bad) { skippedCount++; addIssue(row.sourceRow, 'error', bad, description); continue; }
      let netSum = [...nets.values()].reduce((s, v) => s + v, 0);
      if (netSum !== 0 && Math.abs(netSum) <= Math.max(2, nets.size)) {
        const largest = [...nets.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
        if (largest) { nets.set(largest[0], largest[1] - netSum); netSum = 0; }
        addIssue(row.sourceRow, 'warning', 'Small rounding difference in member balances was corrected', description);
      }
      if (netSum !== 0) {
        skippedCount++;
        addIssue(row.sourceRow, 'error', 'Member balances do not add up to zero, so this row cannot be rebuilt safely', description);
        continue;
      }
      const amountPaise = Math.abs(parsedAmount.paise);
      if (amountPaise > 100_000_000_00) {
        skippedCount++; addIssue(row.sourceRow, 'error', 'Amount is too large', description); continue;
      }
      const rebuilt = reconstructNetRow({ nets, amountPaise, type });
      if (rebuilt.error) {
        skippedCount++; addIssue(row.sourceRow, 'error', rebuilt.error, description); continue;
      }
      const generated = type === 'settlement'
        ? rebuilt.settlements.map((s) => ({
          kind: 'settlement', ...s, entry_date: parsedDate.date,
          description: description || 'Settlement payment', category: 'other', source_row: row.sourceRow,
        }))
        : rebuilt.entries.map((e) => ({
          kind: 'entry', type: 'expense', ...e, entry_date: parsedDate.date,
          description: description || 'Imported expense', category: cat.category,
          split_type: 'exact', source_row: row.sourceRow,
        }));
      if (!generated.length) {
        skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row has no balance effect and was skipped', description); continue;
      }
      acceptGenerated(row.sourceRow, generated, description);
      continue;
    }

    // Generic payer + participants row.
    let entryType = type;
    let amountPaise = parsedAmount.paise;
    if (amountPaise < 0) {
      if (entryType === 'settlement' || entryType === 'transfer') {
        skippedCount++;
        addIssue(row.sourceRow, 'error', 'Negative settlement/transfer amount cannot be imported safely', description);
        continue;
      }
      entryType = 'income';
      amountPaise = Math.abs(amountPaise);
      addIssue(row.sourceRow, 'warning', 'Negative amount was corrected to income/refund', description);
    }
    if (amountPaise > 100_000_000_00) {
      skippedCount++; addIssue(row.sourceRow, 'error', 'Amount is too large', description); continue;
    }
    if (entryType === 'settlement') {
      const fromNames = splitNames(valueOf(row, 'from') || valueOf(row, 'paid_by'));
      const toNames = splitNames(valueOf(row, 'to') || valueOf(row, 'participants'));
      if (fromNames.length !== 1 || toNames.length !== 1) {
        skippedCount++;
        addIssue(row.sourceRow, 'error', 'Settlement needs exactly one From member and one To member', description);
        continue;
      }
      const from = resolveName(fromNames[0]);
      const to = resolveName(toNames[0]);
      if (from.skip || to.skip) {
        skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row skipped because a member was set to “Skip rows”', description); continue;
      }
      if (from.unresolved || to.unresolved) {
        if (from.unresolved) unresolvedUsed.add(from.name);
        if (to.unresolved) unresolvedUsed.add(to.name);
        skippedCount++;
        addIssue(row.sourceRow, 'error', `Member “${from.unresolved ? from.name : to.name}” is not matched to a list member`, description);
        continue;
      }
      if (from.id === to.id) {
        skippedCount++; addIssue(row.sourceRow, 'error', 'Settlement From and To members are the same', description); continue;
      }
      acceptGenerated(row.sourceRow, [{
        kind: 'settlement', from_id: from.id, to_id: to.id, amount_paise: amountPaise,
        entry_date: parsedDate.date, description: description || 'Settlement payment',
        category: 'other', source_row: row.sourceRow,
      }], description);
      continue;
    }

    let payerNames = splitNames(valueOf(row, 'paid_by') || valueOf(row, 'from'));
    if (!payerNames.length && defaults?.payer_id
        && members.some((m) => m.id === defaults.payer_id)) {
      payerNames = [members.find((m) => m.id === defaults.payer_id).name];
      // Naam mapping se ghumne ke bajaye seedha id resolve hoga neeche.
      suggestedMemberMapping[payerNames[0]] = defaults.payer_id;
    }
    if (payerNames.length !== 1) {
      skippedCount++;
      addIssue(row.sourceRow, 'error', payerNames.length
        ? 'Multiple payers in one row cannot be imported safely. Split it into one row per payer.'
        : 'Paid by member is missing', description);
      continue;
    }
    const payer = resolveName(payerNames[0]);
    if (payer.skip) {
      skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row skipped because the payer was set to “Skip rows”', description); continue;
    }
    if (payer.unresolved) {
      unresolvedUsed.add(payer.name); skippedCount++;
      addIssue(row.sourceRow, 'error', `Member “${payer.name}” is not matched to a list member`, description);
      continue;
    }
    const spec = parseValueSpec(valueOf(row, 'split_values'));
    let participantNames = splitNames(valueOf(row, 'participants') || valueOf(row, 'to'));
    if (!participantNames.length && spec.entries.length) participantNames = spec.entries.map((e) => e.name);
    let defaultAll = false;
    let usedDefaultParticipants = false;
    if (!participantNames.length && Array.isArray(defaults?.participant_ids)
        && defaults.participant_ids.length) {
      participantNames = defaults.participant_ids
        .map((id) => members.find((m) => m.id === id))
        .filter(Boolean)
        .map((m) => { suggestedMemberMapping[m.name] = m.id; return m.name; });
      usedDefaultParticipants = participantNames.length > 0;
    }
    if (!participantNames.length) {
      participantNames = members.map((m) => m.name);
      defaultAll = true;
    }
    const participants = [];
    let badMember = null, skipRow = false;
    for (const name of participantNames) {
      const resolved = resolveName(name);
      if (resolved.skip) { skipRow = true; continue; }
      if (resolved.unresolved) { unresolvedUsed.add(resolved.name); badMember = resolved.name; continue; }
      if (!participants.some((p) => p.id === resolved.id)) participants.push({ id: resolved.id, name });
    }
    if (skipRow) {
      skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row skipped because a member was set to “Skip rows”', description); continue;
    }
    if (badMember || !participants.length) {
      skippedCount++;
      addIssue(row.sourceRow, 'error', badMember
        ? `Member “${badMember}” is not matched to a list member`
        : 'No split members were found', description);
      continue;
    }
    if (defaultAll) {
      addIssue(row.sourceRow, 'warning', 'No participants in file, so this row is split equally among all list members. Choose split members in the preview to change this.', description);
    }

    const valueByMember = new Map();
    const rawSplitType = normalizeCsvName(valueOf(row, 'split_type'));
    const splitValuesHeader = 'split_values' in fieldIndex ? headers[fieldIndex.split_values] : '';
    let splitType = ['equal', 'shares', 'percent', 'exact'].includes(rawSplitType)
      ? rawSplitType : null;
    if (!splitType) {
      if (/percent/i.test(splitValuesHeader)) splitType = 'percent';
      else if (/exact|member shares/i.test(splitValuesHeader)) splitType = 'exact';
      else if (spec.entries.length || spec.aligned.length) splitType = 'shares';
      else if (usedDefaultParticipants
          && ['shares', 'percent'].includes(defaults?.split_type)) {
        splitType = defaults.split_type;
        participants.forEach((part) => valueByMember.set(part.id,
          splitType === 'percent' ? String(100 / participants.length) : '1'));
      } else splitType = 'equal';
    }
    if (splitType !== 'equal' && !spec.entries.length && !spec.aligned.length) {
      if (usedDefaultParticipants
          && ['shares', 'percent'].includes(defaults?.split_type)) {
        splitType = defaults.split_type;
        participants.forEach((part) => valueByMember.set(part.id,
          splitType === 'percent' ? String(100 / participants.length) : '1'));
      } else {
        addIssue(row.sourceRow, 'warning', `No ${splitType} values were found, so this row was corrected to an equal split`, description);
        splitType = 'equal';
      }
    }
    let badValue = null;
    if (spec.entries.length) {
      for (const entry of spec.entries) {
        const resolved = resolveName(entry.name);
        if (resolved.skip) { skipRow = true; continue; }
        if (resolved.unresolved) { unresolvedUsed.add(resolved.name); badMember = resolved.name; continue; }
        valueByMember.set(resolved.id, entry.value);
        if (!participants.some((p) => p.id === resolved.id)) participants.push({ id: resolved.id, name: entry.name });
      }
    } else if (spec.aligned.length) {
      if (spec.aligned.length !== participants.length) {
        badValue = 'Split values do not match the number of participants';
      } else {
        participants.forEach((p, i) => valueByMember.set(p.id, spec.aligned[i]));
      }
    }
    if (skipRow) {
      skippedCount++; addIssue(row.sourceRow, 'skipped', 'Row skipped because a member was set to “Skip rows”', description); continue;
    }
    if (badMember || badValue) {
      skippedCount++;
      addIssue(row.sourceRow, 'error', badValue || `Member “${badMember}” is not matched to a list member`, description);
      continue;
    }
    const parts = participants.map((p) => {
      const raw = valueByMember.get(p.id);
      if (splitType === 'exact') {
        const parsed = raw === undefined ? { paise: 0 } : parseCsvAmount(raw);
        if (parsed.error || parsed.paise < 0) badValue = `Exact split for “${p.name}” is not valid`;
        return { member_id: p.id, exact_paise: parsed.paise || 0 };
      }
      if (splitType === 'percent') {
        const percent = raw === undefined ? 0 : Number(String(raw).replace('%', '').replaceAll(',', ''));
        if (!Number.isFinite(percent) || percent < 0) badValue = `Percent split for “${p.name}” is not valid`;
        return { member_id: p.id, percent };
      }
      if (splitType === 'shares') {
        const shares = raw === undefined ? 0 : Number(String(raw).replaceAll(',', ''));
        if (!Number.isFinite(shares) || shares < 0) badValue = `Share value for “${p.name}” is not valid`;
        return { member_id: p.id, shares };
      }
      return { member_id: p.id };
    });
    if (badValue) {
      skippedCount++; addIssue(row.sourceRow, 'error', badValue, description); continue;
    }
    let splits;
    try {
      splits = computeSplits(amountPaise, splitType, parts);
    } catch (err) {
      skippedCount++; addIssue(row.sourceRow, 'error', err.message, description); continue;
    }
    const echo = new Map(parts.map((p) => [p.member_id,
      splitType === 'shares' ? p.shares : splitType === 'percent' ? p.percent : null]));
    splits = splits.map((s) => ({ ...s, shares_echo: echo.get(s.member_id) ?? null }));
    acceptGenerated(row.sourceRow, [{
      kind: 'entry', type: entryType, description: description || 'Imported entry',
      amount_paise: amountPaise, category: cat.category, payer_id: payer.id,
      entry_date: parsedDate.date, split_type: splitType, splits, source_row: row.sourceRow,
    }], description);
  }

  const deltaBalances = computeBalances(
    members.map((m) => m.id),
    ready.filter((x) => x.kind === 'entry'),
    ready.filter((x) => x.kind === 'settlement')
      .map((x) => ({ ...x, status: 'confirmed' })));
  const balancesAfter = deltaBalances.map((b) => ({
    member_id: b.member_id,
    name: memberById.get(b.member_id)?.name || '',
    net_paise: (existingBalances.get(b.member_id) || 0) + b.net_paise,
    change_paise: b.net_paise,
  }));
  const unresolvedNames = [...csvNames.values()]
    .filter((name) => !suggestedMemberMapping[name]);
  const canSave = ready.length > 0 && unresolvedUsed.size === 0 && !alreadyImported;
  return {
    format,
    delimiter: delimiter === '\t' ? 'tab' : delimiter === ';' ? 'semicolon' : 'comma',
    headers, mapping, members: members.map((m) => ({
      id: m.id, name: m.name, username: m.username || null, role: m.role || 'member',
    })),
    csv_names: [...csvNames.values()],
    member_mapping: suggestedMemberMapping,
    unresolved_names: unresolvedNames,
    unresolved_used_names: [...unresolvedUsed],
    row_count: dataRows.length,
    valid_row_count: validSourceRows,
    ready_count: ready.length,
    duplicate_count: duplicateCount,
    skipped_count: skippedCount,
    total_amount_paise: totalAmountPaise,
    parsed_count: parsedCount,
    parsed_total_amount_paise: parsedAmountPaise,
    total_expense_paise: totalExpensePaise,
    date_from: dates.length ? [...dates].sort()[0] : null,
    date_to: dates.length ? [...dates].sort().at(-1) : null,
    balances_after: balancesAfter,
    sample, issues: groupImportIssues(issues), warnings,
    mapping_meta: auto.meta,
    needs_defaults: {
      payer: !('paid_by' in fieldIndex) && !('from' in fieldIndex)
        && memberBalanceCols.length < 2,
      participants: !('participants' in fieldIndex) && !('to' in fieldIndex)
        && !('split_values' in fieldIndex) && memberBalanceCols.length < 2,
    },
    already_imported: alreadyImported,
    can_save: canSave,
    rows: ready,
  };
}

// ---------- Cashbook CSV import (ss-v1.12.71 local) ----------
// Alag page/flow hai (Import Cashbook CSV), split import untouched.
// Bada purana book (8,514 entries) ek file me aa sake isliye limits bade
// hain; save server par chunked + resumable hai (routes-import.js).
export const CASH_CSV_IMPORT_MAX_BYTES = 5_000_000;
export const CASH_CSV_IMPORT_MAX_ROWS = 10_000;

const CASH_FIELD_ALIASES = {
  date: ['date', 'entry date', 'transaction date', 'txn date', 'txn dt',
    'transaction dt', 'value date', 'posting date', 'day', 'dated'],
  time: ['time', 'entry time', 'transaction time', 'txn time'],
  type: ['type', 'transaction type', 'entry type', 'in out', 'in/out',
    'cash in out', 'dr cr', 'credit debit'],
  note: ['note', 'notes', 'description', 'desc', 'details', 'detail',
    'particulars', 'remark', 'remarks', 'narration', 'title', 'name',
    'entry', 'transaction'],
  category: ['category', 'cat', 'group', 'head'],
  amount: ['amount', 'amt', 'total', 'total amount', 'amount inr',
    'amount rs', 'value', 'net amount', 'sum', 'entry amount',
    'txn amount', 'transaction amount'],
  cash_in: ['cash in', 'in', 'credit', 'credit amount', 'credit amt',
    'amount in', 'inflow', 'received', 'income', 'receipt', 'deposit',
    'deposit amt', 'deposit amount', 'money in', 'jama'],
  cash_out: ['cash out', 'out', 'debit', 'debit amount', 'debit amt',
    'amount out', 'outflow', 'paid', 'expense', 'payment', 'withdrawal',
    'withdrawal amt', 'withdrawal amount', 'money out', 'kharch'],
  mode: ['payment mode', 'mode', 'payment method', 'method', 'paid via',
    'payment type', 'account type', 'cash online'],
  currency: ['currency', 'curr', 'currency code'],
  balance: ['balance', 'running balance', 'closing balance',
    'balance amount', 'available balance', 'closing bal', 'bal'],
};
const CASH_ALIAS_TO_FIELD = new Map();
for (const [field, aliases] of Object.entries(CASH_FIELD_ALIASES)) {
  for (const alias of aliases) {
    if (!CASH_ALIAS_TO_FIELD.has(alias)) CASH_ALIAS_TO_FIELD.set(alias, field);
  }
}
export const CASH_CSV_IMPORT_FIELDS = [
  'ignore', 'date', 'time', 'type', 'note', 'category', 'amount',
  'cash_in', 'cash_out', 'mode', 'currency', 'balance',
];

export const cashImportSignature = (e) => JSON.stringify([
  'cash', e.entry_date, e.type, e.amount_paise, e.mode,
  normalizeCsvName(e.note || ''),
]);

function autoCashColumnMapping(headers, hasHeader, dataRows = []) {
  const result = autoMappingFor({ headers, dataRows, hasHeader,
    aliasMap: CASH_ALIAS_TO_FIELD, deps: autoDeps(),
    fields: CASH_CSV_IMPORT_FIELDS.filter((f) => f !== 'ignore'),
    required: ['date'] });
  const fields = new Set(Object.values(result.mapping));
  if (!fields.has('amount') && !fields.has('cash_in')
      && !fields.has('cash_out')) {
    result.meta.confidence = 'review';
    result.meta.missing_fields.push('amount');
    result.meta.ambiguous_fields.push('amount');
  }
  return result;
}
// Tabular rows -> cash entries. CSV aur (aage) PDF dono isi core ko feed
// karenge, isliye detected table alag parameter hai.
export function normalizeCashTable({
  headers, dataRows, titleRows = [], hasHeader = true, delimiter = ',',
  columnMapping = null, existingSignatureCounts = new Map(),
  balanceBeforePaise = 0, cashBeforePaise = 0, onlineBeforePaise = 0,
  alreadyImported = false, resumeImport = false, defaultMode = 'cash',
} = {}) {
  const auto = autoCashColumnMapping(headers, hasHeader, dataRows);
  const autoMapping = auto.mapping;
  const mapping = {};
  const usedFields = new Set();
  const warnings = [];
  headers.forEach((_, i) => {
    let field = columnMapping?.[i] ?? columnMapping?.[String(i)] ?? autoMapping[i];
    if (!CASH_CSV_IMPORT_FIELDS.includes(field)) field = 'ignore';
    if (field !== 'ignore' && usedFields.has(field)) {
      const label = field.replaceAll('_', ' ');
      if (!warnings.some((w) => w.includes(`already provides ${label}`))) {
        warnings.push(`Extra ${label} columns were ignored because one column already provides ${label}.`);
      }
      field = 'ignore';
    }
    if (field !== 'ignore') usedFields.add(field);
    mapping[i] = field;
  });
  const fieldIndex = {};
  headers.forEach((_, i) => { if (mapping[i] !== 'ignore') fieldIndex[mapping[i]] = i; });
  const format = ('cash_in' in fieldIndex || 'cash_out' in fieldIndex)
    ? 'Cash In / Cash Out columns'
    : hasHeader ? 'Generic cashbook CSV' : 'Generic cashbook CSV (no header row)';
  if (!('date' in fieldIndex)) {
    return { error: 'Columns could not be matched automatically. Choose the date column below.', headers, mapping, format, mapping_meta: auto.meta };
  }
  if (!('amount' in fieldIndex) && !('cash_in' in fieldIndex) && !('cash_out' in fieldIndex)) {
    return { error: 'Columns could not be matched automatically. Choose Amount, Cash In or Cash Out below.', headers, mapping, format, mapping_meta: auto.meta };
  }
  const valueOf = (row, field) =>
    field in fieldIndex ? String(row.cells[fieldIndex[field]] ?? '') : '';

  const issues = [];
  const ready = [];
  const seenCounts = new Map();
  let duplicateCount = 0, skippedCount = 0;
  let totalIn = 0, totalOut = 0, cashIn = 0, cashOut = 0;
  let parsedIn = 0, parsedOut = 0, parsedCashIn = 0, parsedCashOut = 0;
  let parsedOnlineIn = 0, parsedOnlineOut = 0, parsedCount = 0;
  let onlineIn = 0, onlineOut = 0;
  const dates = [];
  const sample = [];
  const balanceObservations = [];
  let explicitOpeningPaise = null;
  const addIssue = (row, severity, reason, description = '') => {
    if (issues.length < 2000) {
      issues.push({ row, severity, reason, description: cleanCsvText(description, 100) });
    }
  };
  for (const row of titleRows) {
    addIssue(row.sourceRow, 'skipped', 'Title row before the CSV header was skipped');
  }

  for (const row of dataRows) {
    const noteRaw = cleanCsvText(valueOf(row, 'note'), 300);
    const categoryRaw = cleanCsvText(valueOf(row, 'category'), 80);
    const note = cleanCsvText(
      categoryRaw && noteRaw && normalizeCsvName(categoryRaw) !== normalizeCsvName(noteRaw)
        ? `${categoryRaw} · ${noteRaw}` : (noteRaw || categoryRaw), 300);
    const dateText = valueOf(row, 'date').trim();
    const isSummary = /^(total|grand total|balance|closing balance|opening balance|summary)\b/i
      .test(note) && !dateText;
    if (isSummary) {
      if (/opening balance/i.test(note)) {
        const openingText = valueOf(row, 'balance').trim()
          || valueOf(row, 'amount').trim() || valueOf(row, 'cash_in').trim();
        const openingParsed = openingText ? parseCsvAmount(openingText) : null;
        if (openingParsed && !openingParsed.error) {
          explicitOpeningPaise = openingParsed.paise;
        }
      }
      skippedCount++;
      addIssue(row.sourceRow, 'skipped', 'Summary/total row was skipped', note);
      continue;
    }
    const currency = cleanCsvText(valueOf(row, 'currency'), 20).toUpperCase();
    if (currency && !['INR', 'RS', 'RS.', '₹', 'RUPEE', 'RUPEES'].includes(currency)) {
      skippedCount++;
      addIssue(row.sourceRow, 'error',
        `Currency ${currency} is not supported. SabkaSplit imports INR only; this row was not converted.`, note);
      continue;
    }
    const parsedDate = parseCsvDate(dateText);
    if (parsedDate.error) {
      skippedCount++; addIssue(row.sourceRow, 'error', parsedDate.error, note); continue;
    }
    // Time: alag column, ya date cell me "2026-01-05 10:30".
    let timeSeconds = parseCsvTime(valueOf(row, 'time'));
    if (timeSeconds === undefined) {
      addIssue(row.sourceRow, 'warning', 'Time could not be read, so only the date was kept', note);
      timeSeconds = null;
    }
    if (timeSeconds === null) {
      const inDate = dateText.match(/(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp][Mm])?)\s*$/);
      if (inDate) timeSeconds = parseCsvTime(inDate[1]) ?? null;
    }

    // Amount + type: teen shapes — alag Cash In/Out columns, Type+Amount,
    // ya signed Amount (positive IN, negative OUT).
    let type = null, amountPaise = null;
    const inText = valueOf(row, 'cash_in').trim();
    const outText = valueOf(row, 'cash_out').trim();
    if (inText || outText) {
      const inParsed = inText ? parseCsvAmount(inText) : { paise: 0 };
      const outParsed = outText ? parseCsvAmount(outText) : { paise: 0 };
      if (inParsed.error || outParsed.error) {
        skippedCount++;
        addIssue(row.sourceRow, 'error', (inParsed.error || outParsed.error), note);
        continue;
      }
      const inAmt = Math.abs(inParsed.paise), outAmt = Math.abs(outParsed.paise);
      if (inAmt && outAmt) {
        skippedCount++;
        addIssue(row.sourceRow, 'error',
          'Both Cash In and Cash Out have amounts in this row. Split it into two rows.', note);
        continue;
      }
      if (!inAmt && !outAmt) {
        skippedCount++;
        addIssue(row.sourceRow, 'skipped', 'Zero-amount row was skipped', note);
        continue;
      }
      type = inAmt ? 'in' : 'out';
      amountPaise = inAmt || outAmt;
    } else {
      const parsedAmount = parseCsvAmount(valueOf(row, 'amount'));
      if (parsedAmount.error) {
        skippedCount++; addIssue(row.sourceRow, 'error', parsedAmount.error, note); continue;
      }
      if (parsedAmount.paise === 0) {
        skippedCount++;
        addIssue(row.sourceRow, 'skipped', 'Zero-amount row was skipped', note);
        continue;
      }
      const rawType = valueOf(row, 'type');
      const fromType = cashTypeFor(rawType);
      if (fromType === undefined) {
        skippedCount++;
        addIssue(row.sourceRow, 'error',
          `Type “${cleanCsvText(rawType, 40)}” is not supported. Use IN/OUT or Credit/Debit.`, note);
        continue;
      }
      if (fromType) {
        type = fromType;
        amountPaise = Math.abs(parsedAmount.paise);
        if (parsedAmount.paise < 0) {
          addIssue(row.sourceRow, 'warning',
            `Negative amount was corrected using the Type column (${type.toUpperCase()})`, note);
        }
      } else {
        type = parsedAmount.paise > 0 ? 'in' : 'out';
        amountPaise = Math.abs(parsedAmount.paise);
      }
    }
    if (amountPaise > 100_000_000_00) {
      skippedCount++; addIssue(row.sourceRow, 'error', 'Amount is too large', note); continue;
    }
    const rawMode = valueOf(row, 'mode');
    const parsedMode = cashModeFor(rawMode);
    if (parsedMode === undefined) {
      skippedCount++;
      addIssue(row.sourceRow, 'error',
        `Payment mode “${cleanCsvText(rawMode, 40)}” is not supported. Use Cash, Online, UPI or Bank, or ignore that column.`, note);
      continue;
    }
    const mode = parsedMode || (defaultMode === 'online' ? 'online' : 'cash');

    const entry = {
      type, amount_paise: amountPaise, mode, note,
      entry_date: parsedDate.date, time_seconds: timeSeconds,
      source_row: row.sourceRow,
    };
    entry.signature = cashImportSignature(entry);
    parsedCount++;
    if (type === 'in') { parsedIn += amountPaise; if (mode === 'cash') parsedCashIn += amountPaise; else parsedOnlineIn += amountPaise; }
    else { parsedOut += amountPaise; if (mode === 'cash') parsedCashOut += amountPaise; else parsedOnlineOut += amountPaise; }
    if ('balance' in fieldIndex && valueOf(row, 'balance').trim()) {
      const balanceParsed = parseCsvAmount(valueOf(row, 'balance'));
      if (!balanceParsed.error) {
        balanceObservations.push({
          balance_paise: balanceParsed.paise,
          cash_net_paise: parsedCashIn - parsedCashOut,
          online_net_paise: parsedOnlineIn - parsedOnlineOut,
          total_net_paise: parsedIn - parsedOut,
          row: row.sourceRow,
        });
      }
    }
    // Ek jaisi legit entries (roz ki chai ₹100) repeat ho sakti hain, isliye
    // duplicate count-based hai: file ki n-th copy tabhi duplicate hai jab
    // book me pehle se utni copies maujood hon.
    const occurrence = (seenCounts.get(entry.signature) || 0) + 1;
    seenCounts.set(entry.signature, occurrence);
    entry.occurrence = occurrence;
    if (occurrence <= (existingSignatureCounts.get(entry.signature) || 0)) {
      duplicateCount++;
      addIssue(row.sourceRow, 'duplicate',
        'Duplicate row — an identical entry is already in this cashbook', note);
      continue;
    }
    ready.push(entry);
    dates.push(entry.entry_date);
    if (type === 'in') { totalIn += amountPaise; if (mode === 'cash') cashIn += amountPaise; else onlineIn += amountPaise; }
    else { totalOut += amountPaise; if (mode === 'cash') cashOut += amountPaise; else onlineOut += amountPaise; }
    if (sample.length < 8) {
      sample.push({
        row: row.sourceRow, date: entry.entry_date, type, note, mode,
        amount_paise: amountPaise,
      });
    }
  }

  const netPaise = totalIn - totalOut;
  let fileBalanceCheck = null;
  if (balanceObservations.length) {
    const candidates = [
      ['total', 'Cash + Online', 'total_net_paise'],
      ['cash', 'Cash only', 'cash_net_paise'],
      ['online', 'Online only', 'online_net_paise'],
    ].map(([name, label, key], order) => {
      const counts = new Map();
      for (const obs of balanceObservations) {
        const offset = obs.balance_paise - obs[key];
        counts.set(offset, (counts.get(offset) || 0) + 1);
      }
      const [opening, matched] = [...counts.entries()]
        .sort((a, b) => b[1] - a[1]
          || (explicitOpeningPaise !== null && a[0] === explicitOpeningPaise ? -1 : 0)
          || (explicitOpeningPaise !== null && b[0] === explicitOpeningPaise ? 1 : 0))[0];
      return { name, label, order, opening, matched };
    }).sort((a, b) => b.matched - a.matched || a.order - b.order);
    const best = candidates[0];
    fileBalanceCheck = {
      opening_balance_paise: best.opening,
      closing_balance_paise: balanceObservations.at(-1).balance_paise,
      balance_formula: best.name,
      balance_formula_label: best.label,
      matched_rows: best.matched,
      row_count: balanceObservations.length,
    };
    if (best.matched < balanceObservations.length) {
      warnings.push(`Balance column (${best.label}) matched on ${best.matched} `
        + `of ${balanceObservations.length} rows; the rest differ.`);
    }
  } else if (explicitOpeningPaise !== null) {
    fileBalanceCheck = {
      opening_balance_paise: explicitOpeningPaise,
      closing_balance_paise: explicitOpeningPaise + parsedIn - parsedOut,
      balance_formula: 'total', balance_formula_label: 'Cash + Online',
      matched_rows: 0, row_count: 0,
    };
  }
  return {
    format,
    delimiter: delimiter === '\t' ? 'tab' : delimiter === ';' ? 'semicolon' : 'comma',
    headers, mapping,
    row_count: dataRows.length,
    ready_count: ready.length,
    duplicate_count: duplicateCount,
    skipped_count: skippedCount,
    total_in_paise: totalIn,
    total_out_paise: totalOut,
    parsed_count: parsedCount,
    parsed_total_in_paise: parsedIn,
    parsed_total_out_paise: parsedOut,
    parsed_cash_in_paise: parsedCashIn,
    parsed_cash_out_paise: parsedCashOut,
    parsed_online_in_paise: parsedOnlineIn,
    parsed_online_out_paise: parsedOnlineOut,
    net_paise: netPaise,
    cash_in_paise: cashIn, cash_out_paise: cashOut,
    online_in_paise: onlineIn, online_out_paise: onlineOut,
    balance_before_paise: balanceBeforePaise,
    balance_after_paise: balanceBeforePaise + netPaise,
    cash_before_paise: cashBeforePaise,
    cash_after_paise: cashBeforePaise + cashIn - cashOut,
    online_before_paise: onlineBeforePaise,
    online_after_paise: onlineBeforePaise + onlineIn - onlineOut,
    date_from: dates.length ? [...dates].sort()[0] : null,
    date_to: dates.length ? [...dates].sort().at(-1) : null,
    sample, issues: groupImportIssues(issues), warnings,
    mapping_meta: auto.meta,
    file_balance_check: fileBalanceCheck,
    already_imported: alreadyImported,
    resume_import: resumeImport,
    can_save: ready.length > 0 && !alreadyImported,
    rows: ready,
  };
}

export function normalizeCashCsvImport({
  csvText, columnMapping = null, existingSignatureCounts = new Map(),
  balanceBeforePaise = 0, cashBeforePaise = 0, onlineBeforePaise = 0,
  alreadyImported = false, resumeImport = false, defaultMode = 'cash',
} = {}) {
  const detected = detectCsv(csvText, {
    maxRows: CASH_CSV_IMPORT_MAX_ROWS, aliasMap: CASH_ALIAS_TO_FIELD,
  });
  if (detected.error) return { error: detected.error };
  return normalizeCashTable({
    ...detected, columnMapping, existingSignatureCounts,
    balanceBeforePaise, cashBeforePaise, onlineBeforePaise,
    alreadyImported, resumeImport, defaultMode,
  });
}
