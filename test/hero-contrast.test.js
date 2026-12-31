// ss-v1.12.70 local: blue hero text must stay white/readable.
// Regression: generic .pos/.neg recoloured the whole Settle up hero
// dark green/red on blue (user screenshot 2026-12-31).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAppSource, readStyleSource } from './source-bundle.js';

const css = readStyleSource();
const app = readAppSource();

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (fg, bg, alpha) => '#' + [1, 3, 5].map((i) =>
  Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha
    + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha))
    .toString(16).padStart(2, '0')).join('');

test('hero contrast: white text on every blue gradient stop (AA)', () => {
  for (const stop of ['#0F4C9C', '#1769C2', '#1B6FC4', '#0B3F8F', '#1266D6']) {
    assert.ok(contrast('#FFFFFF', stop) >= 4.5, `${stop} ${contrast('#FFFFFF', stop)}`);
    // Label/meta are rgba(255,255,255,.94) over the same stops.
    assert.ok(contrast(blend('#FFFFFF', stop, 0.94), stop) >= 4.5,
      `${stop} label ${contrast(blend('#FFFFFF', stop, 0.94), stop)}`);
  }
  // The old lightest stop failed AA for small white text; it must not return
  // on the settle/payments/UPI heroes.
  assert.ok(contrast('#FFFFFF', '#2F8FE8') < 4.5);
  assert.ok(!css.includes('.settle-summary{margin:8px 0 12px;padding:17px 18px;border-radius:20px;color:#fff;background:linear-gradient(135deg,#0f4c9c,#1769c2 58%,#2f8fe8)')
    || css.includes('body .settle-summary.pos'));
});

test('hero contrast: settle/payments/UPI headings forced white, tone is dot only', () => {
  for (const marker of [
    'body .settle-summary.pos,.settle-summary.neg,.settle-summary.zero,',
    'body .payments-summary{',
    'color:#fff;background:linear-gradient(135deg,#0f4c9c,#1769c2 58%,#1b6fc4)',
    'body .settle-summary .settle-summary-label,.payments-summary .payments-summary-label{',
    'color:rgba(255,255,255,.94);opacity:1',
    'body .settle-summary.pos .settle-summary-label::before{background:#86efac}',
    'body .settle-summary.neg .settle-summary-label::before{background:#fecdd3}',
    'body .settle-summary .settle-summary-amt,.payments-summary strong{color:#fff}',
    'body .settle-summary .settle-summary-meta,.payments-summary span:last-child{',
    'body .settle-summary .settle-summary-pending.objection{align-self:flex-start;color:#fff;',
    'body .settle-sheet .upi-hero{background:linear-gradient(145deg,#0b3f8f 0%,#1266d6 58%,#1b6fc4 100%)}',
    'body .settle-sheet .upi-hero-label,.settle-sheet .upi-hero small{color:rgba(255,255,255,.94)}',
  ]) assert.ok(css.includes(marker), marker);
  // Tone dots are non-text indicators: keep >= 3:1 on the lightest stop.
  assert.ok(contrast('#86EFAC', '#1B6FC4') >= 3);
  assert.ok(contrast('#FECDD3', '#1B6FC4') >= 3);
});

test('hero contrast: light-blue summaries semantic colours meet AA both themes', () => {
  // Home summary + Cashbook strip + entry-detail viewer pill.
  assert.ok(contrast('#137333', '#E5F0FC') >= 4.5);
  assert.ok(contrast('#C81E1E', '#E5F0FC') >= 4.5);
  assert.ok(contrast('#137333', '#EEF6FF') >= 4.5);
  assert.ok(contrast('#C81E1E', '#EEF6FF') >= 4.5);
  assert.ok(contrast('#30D158', '#1D3552') >= 4.5);
  assert.ok(contrast('#FF8A80', '#1D3552') >= 4.5);
  for (const marker of [
    'body .home-summary.owed strong,.cash-summary-strip .pos,',
    'body .detail-hero .detail-viewer.pos{color:#137333}',
    'body .home-summary.owe strong,.cash-summary-strip .neg,',
    'body .detail-hero .detail-viewer.neg{color:#c81e1e}',
    'html[data-theme="dark"] .detail-hero .detail-viewer.pos{color:#30d158}',
    'html[data-theme="dark"] .detail-hero .detail-viewer.neg{color:#ff8a80}',
  ]) assert.ok(css.includes(marker), marker);
});

test('payment card: You never wraps mid-word, long names wrap at spaces', () => {
  assert.ok(app.includes("bal-person${isYou ? ' is-you' : ''}"));
  for (const marker of [
    'body .payment-full-card .bal-person-text b,.settled-settlement-card .bal-person-text b{',
    'overflow-wrap:break-word;word-break:normal;hyphens:none',
    'body .bal-person.is-you{flex:none}',
    'body .bal-person.is-you .bal-person-text b{white-space:nowrap;overflow-wrap:normal}',
  ]) assert.ok(css.includes(marker), marker);
  assert.ok(app.includes("VERSION = 'ss-v1.12.70'"));
});
