import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { readAppSource, readStyleSource } from './source-bundle.js';

const src = readFileSync(new URL('../public/date-wheel.js', import.meta.url), 'utf8');
const ctx = { window: {}, document: { getElementById: () => null } };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const DW = ctx.window.TKDateWheel;

test('date wheel logic: leap, month lengths, clamp, parse, label', () => {
  assert.equal(DW.daysInMonth(2024, 2), 29); // leap
  assert.equal(DW.daysInMonth(2023, 2), 28);
  assert.equal(DW.daysInMonth(2026, 4), 30);
  assert.equal(DW.daysInMonth(2026, 12), 31);
  // 31 Jan -> Feb me jaane par din clamp, invalid date kabhi nahi.
  assert.deepEqual({ ...DW.clampDate(2024, 2, 31) }, { y: 2024, m: 2, d: 29 });
  assert.deepEqual({ ...DW.clampDate(2023, 2, 31) }, { y: 2023, m: 2, d: 28 });
  assert.deepEqual({ ...DW.clampDate(2026, 13, 40) }, { y: 2026, m: 12, d: 31 });
  assert.equal(DW.parseIso('2023-02-29'), null); // invalid reject
  assert.deepEqual({ ...DW.parseIso('2024-02-29') }, { y: 2024, m: 2, d: 29 });
  assert.equal(DW.toIso({ y: 2026, m: 12, d: 1 }), '2026-12-01');
  assert.equal(DW.formatLabel({ y: 2026, m: 12, d: 1 }), 'Tue, 01 Dec 26');
  assert.equal(DW.formatLabel({ y: 2027, m: 1, d: 1 }), 'Fri, 01 Jan 27');
});

test('date wheel range: start<=end auto-adjust dono taraf', () => {
  assert.deepEqual({ ...DW.normalizeRange('2026-12-01', '2027-01-01', 'from') },
    { from: '2026-12-01', to: '2027-01-01', moved: '' });
  const a = DW.normalizeRange('2027-02-01', '2027-01-01', 'from');
  assert.equal(a.from, '2027-02-01'); assert.equal(a.to, '2027-02-01');
  assert.ok(a.moved.includes('End date moved'));
  const b = DW.normalizeRange('2027-02-01', '2027-01-01', 'to');
  assert.equal(b.from, '2027-01-01'); assert.equal(b.to, '2027-01-01');
  assert.ok(b.moved.includes('Start date moved'));
});

test('date wheel UI: competitor sheet, har date jagah reuse, native input nahi', () => {
  const app = readAppSource();
  const css = readStyleSource();
  // Bottom sheet: Start Date label, selected top-right, Month|Day|Year,
  // Remove outline + Okay blue, outside/X/Escape cancel.
  assert.ok(src.includes("opts.label || 'Select date'"));
  assert.ok(src.includes('dw-selected'));
  assert.ok(src.includes('aria-label="Month"'));
  assert.ok(src.includes('aria-label="Day"'));
  assert.ok(src.includes('aria-label="Year"'));
  assert.ok(src.includes("opts.removeLabel || 'Remove'"));
  assert.ok(src.includes('>Okay</button>'));
  assert.ok(src.includes("e.key === 'Escape'"));
  assert.ok(src.includes('if (e.target === wrap) close()'));
  assert.ok(src.includes('ArrowDown') && src.includes('PageDown'));
  assert.ok(css.includes('.dw-col{height:200px;overflow-y:auto;scroll-snap-type:y mandatory'));
  assert.ok(css.includes('.dw-band{position:absolute'));
  assert.ok(css.includes('.dw-okay{border:0;background:var(--brand'));
  // Report Start/End + Remove default reset + range auto-adjust.
  assert.ok(app.includes("label: 'Start Date'"));
  assert.ok(app.includes("label: 'End Date'"));
  assert.ok(app.includes('normalizeRange(cashMonthStart()'));
  assert.ok(app.includes('normalizeRange(cashReportRange().from, cashToday()'));
  assert.ok(app.includes('setCashReportRange(r.from, r.to)'));
  // Cashbook entry + Split entry + receipt date bhi wahi picker.
  assert.ok(app.includes('id="cash-date-btn"'));
  assert.ok(app.includes('id="f-date-btn"'));
  assert.ok(app.includes('id="receipt-date-btn"'));
  // Native date input kahin nahi bacha (iOS bada dark calendar gaya).
  assert.equal(app.includes('type="date"'), false);
  assert.ok(app.includes("VERSION = 'ss-v1.12.81'"));
});
