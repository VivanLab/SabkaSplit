// Import column auto-matching: fuzzy headers + content profiling.
// Dependencies csv-import.js se aati hain taaki circular import na ho aur
// dono files 60KB guard ke neeche rahein.
function editDistance(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = old;
    }
  }
  return dp[b.length];
}
export function fuzzyHeaderField(header, aliasMap, deps) {
  const key = deps.headerKey(header);
  if (!key) return null;
  if (aliasMap.has(key)) return { field: aliasMap.get(key), score: 100 };
  const tokens = new Set(key.split(' '));
  let best = null;
  for (const [alias, field] of aliasMap.entries()) {
    let score = 0;
    const aliasTokens = alias.split(' ');
    if (aliasTokens.every((t) => tokens.has(t))) score = 88;
    else if (key.includes(alias) || alias.includes(key)) score = 78;
    else if (Math.min(key.length, alias.length) >= 4) {
      const ratio = 1 - editDistance(key, alias)
        / Math.max(key.length, alias.length);
      if (ratio >= 0.78) score = Math.round(55 + ratio * 25);
    }
    if (score && (!best || score > best.score)) best = { field, score };
  }
  return best;
}
export function headerScore(row, aliasMap, deps) {
  let score = 0;
  const seen = new Set();
  for (const cell of row) {
    const hit = fuzzyHeaderField(cell, aliasMap, deps);
    if (hit && hit.score >= 70 && !seen.has(hit.field)) {
      score += ['amount', 'amount_in', 'amount_out', 'cash_in', 'cash_out', 'date']
        .includes(hit.field) ? 4 : 3;
      seen.add(hit.field);
    }
  }
  return score;
}
export function groupImportIssues(issues = [], maxGroups = 8) {
  const groups = new Map();
  for (const issue of issues) {
    const key = `${issue.severity}|${String(issue.reason || '')
      .replace(/“[^”]*”/g, '“…”').replace(/\d[\d,]*(?:\.\d+)?/g, '#')}`;
    if (!groups.has(key)) {
      groups.set(key, { ...issue, count: 0, rows: [] });
    }
    const group = groups.get(key);
    group.count++;
    if (issue.row && group.rows.length < 3 && !group.rows.includes(issue.row)) {
      group.rows.push(issue.row);
    }
  }
  const severityRank = { error: 0, duplicate: 1, skipped: 2, warning: 3 };
  return [...groups.values()]
    .sort((a, b) => (severityRank[a.severity] ?? 4)
      - (severityRank[b.severity] ?? 4) || b.count - a.count)
    .slice(0, maxGroups)
    .map((g) => ({
      row: g.row, severity: g.severity, description: g.description || '',
      count: g.count, rows: g.rows,
      reason: g.count > 1
        ? `${g.reason} (${g.count} rows; for example row${g.rows.length > 1 ? 's' : ''} ${g.rows.join(', ')})`
        : g.reason,
    }));
}
function columnProfile(dataRows, index, deps) {
  const values = (dataRows || []).slice(0, 250)
    .map((r) => String(r.cells[index] ?? '').trim()).filter(Boolean);
  const ratio = (fn) => values.length
    ? values.filter(fn).length / values.length : 0;
  return {
    values,
    date: ratio((v) => !deps.parseDate(v).error),
    amount: ratio((v) => !deps.parseAmount(v).error),
    time: ratio((v) => deps.parseTime(v) !== null
      && deps.parseTime(v) !== undefined),
    type: ratio((v) => deps.typeFor(v) !== undefined && deps.typeFor(v) !== null
      || ['expense', 'income', 'settlement', 'transfer', 'payment']
        .includes(deps.normalizeName(v))),
    mode: ratio((v) => deps.modeFor(v) !== undefined && deps.modeFor(v) !== null),
    currency: ratio((v) => ['inr', 'rs', 'rupees', 'usd', 'eur']
      .includes(deps.normalizeName(v))),
    text: ratio((v) => /[a-z]/i.test(v) && deps.parseAmount(v).error
      && deps.parseDate(v).error && !deps.typeFor(v) && !deps.modeFor(v)),
    names: ratio((v) => v.split(/[,;|]/).every((part) =>
      /^[a-z][a-z .'-]{1,60}$/i.test(part.trim()))
      && !deps.typeFor(v) && !deps.modeFor(v)),
    avgLength: values.length
      ? values.reduce((sum, v) => sum + v.length, 0) / values.length : 0,
    distinct: new Set(values.map((v) => deps.normalizeName(v))).size,
  };
}
function profileScore(field, profile, deps) {
  if (!profile.values.length) return 0;
  switch (field) {
    case 'date': return profile.date * 100;
    case 'amount': case 'amount_in': case 'amount_out':
    case 'cash_in': case 'cash_out': case 'balance':
      return profile.amount * 100;
    case 'time': return profile.time * 100;
    case 'type': return profile.type * 100;
    case 'mode': return profile.mode * 100;
    case 'currency': return profile.currency * 100;
    case 'description': case 'note':
      return profile.text * 62 + Math.min(profile.avgLength, 40) * 0.65
        + (profile.values.length > 1
          && profile.distinct / profile.values.length > 0.6 ? 12 : 0)
        - (profile.values.some((v) => /[;|]/.test(v)) ? 18 : 0);
    case 'paid_by': case 'from': case 'to':
      return profile.names * 76 + (profile.avgLength <= 28 ? 8 : 0)
        + (profile.values.length > 1
          && profile.distinct / profile.values.length <= 0.6 ? 10 : 0)
        - (profile.values.some((v) => /[,;|]/.test(v)) ? 30 : 0);
    case 'participants':
      return profile.names * 62
        + (profile.values.some((v) => /[,;|]/.test(v)) ? 32 : 0);
    default: return 0;
  }
}
const CONTENT_MAPPABLE = new Set(['date', 'description', 'note', 'amount',
  'time', 'type', 'mode', 'currency', 'paid_by', 'participants']);
export function autoMappingFor({ headers, dataRows = [], hasHeader, aliasMap, fields,
  required = [], deps }) {
  const profiles = headers.map((_, i) => columnProfile(dataRows, i, deps));
  const candidates = [];
  headers.forEach((header, index) => {
    const hit = hasHeader ? fuzzyHeaderField(header, aliasMap, deps) : null;
    for (const field of fields) {
      const headerHit = hit?.field === field ? hit.score : 0;
      const content = profileScore(field, profiles[index], deps);
      let score = 0;
      if (headerHit >= 55) score = headerHit + content * 0.18;
      else if (CONTENT_MAPPABLE.has(field) && content >= 68) {
        score = Math.min(92, content);
        if (!hasHeader) {
          const prior = { date: 0, description: 1, note: 1, amount: 2,
            paid_by: 3, participants: 4, type: 2, mode: 4 };
          if (prior[field] === index) score += 14;
        }
      }
      if (score >= 55) candidates.push({ index, field, score, content });
    }
  });
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  const mapping = Object.fromEntries(headers.map((_, i) => [i, 'ignore']));
  const usedFields = new Set(), usedColumns = new Set(), chosen = new Map();
  for (const c of candidates) {
    if (usedFields.has(c.field) || usedColumns.has(c.index)) continue;
    // Ek hi Amount column ho to use Cash In/Out me zabardasti nahi todna.
    mapping[c.index] = c.field;
    usedFields.add(c.field); usedColumns.add(c.index); chosen.set(c.field, c);
  }
  const ambiguous = [];
  for (const [field, pick] of chosen.entries()) {
    const rival = candidates.find((c) => c.field === field
      && c.index !== pick.index && c.score >= pick.score - 8);
    if (pick.score < 74 || rival) ambiguous.push(field);
  }
  const missing = required.filter((field) => !chosen.has(field));
  return { mapping, meta: {
    auto: true,
    confidence: missing.length || ambiguous.length ? 'review' : 'high',
    ambiguous_fields: [...new Set([...missing, ...ambiguous])],
    missing_fields: missing,
  } };
}


const normalizeCsvName = (value) => String(value || '')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function cashTypeFor(raw) {
  const text = normalizeCsvName(raw);
  if (!text) return null;
  if (['in', 'cash in', 'credit', 'cr', 'income', 'received', 'receipt',
    'deposit', 'jama', 'plus'].includes(text)) return 'in';
  if (['out', 'cash out', 'debit', 'dr', 'expense', 'paid', 'payment',
    'withdrawal', 'kharch', 'minus'].includes(text)) return 'out';
  return undefined; // unknown value
}
export function cashModeFor(raw) {
  const text = normalizeCsvName(raw);
  if (!text) return null;
  if (text === 'cash' || text === 'offline') return 'cash';
  if (['online', 'upi', 'bank', 'bank transfer', 'neft', 'imps', 'rtgs',
    'card', 'credit card', 'debit card', 'cheque', 'check', 'wallet',
    'paytm', 'phonepe', 'gpay', 'google pay', 'net banking', 'netbanking']
    .includes(text)) return 'online';
  if (/\b(upi|bank|online|card|cheque|wallet)\b/.test(text)) return 'online';
  if (/\bcash\b/.test(text)) return 'cash';
  return undefined;
}
// "10:30 AM" / "22:15" / "10:30:45" -> minutes-of-day, warna null.
export function parseCsvTime(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const m = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (!m) return undefined;
  let hour = +m[1];
  const minute = +m[2], second = +(m[3] || 0);
  if (minute > 59 || second > 59) return undefined;
  if (m[4]) {
    if (hour < 1 || hour > 12) return undefined;
    if (/pm/i.test(m[4]) && hour !== 12) hour += 12;
    if (/am/i.test(m[4]) && hour === 12) hour = 0;
  } else if (hour > 23) return undefined;
  return hour * 3600 + minute * 60 + second;
}

