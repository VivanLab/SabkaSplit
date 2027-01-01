// Best-combo theme: near-white 60% + trust blue 30% + orange CTA 10%.
// Semantic owe-red / owed-green unchanged; orange icon identity unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';

const css = readStyleSource();
const app = readAppSource();
const pdf = readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const manifest = readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('theme light: near-white + trust blue + orange CTA only', () => {
  for (const marker of [
    '--bg:#F6F9FD', '--card:#FFFFFF', '--ink:#102A43', '--navy:#0B2F57',
    '--muted:#526579', '--line:#D9E5F1', '--brand:#1769C2', '--brand-dark:#0F4C9C',
    '--brand-soft:#E5F0FC', '--field:#EEF4FA', '--cta:#C2410C', '--accent:#C2410C',
    '--brand-grad:linear-gradient(135deg,#1769C2,#0F4C9C)',
    '--cta-grad:linear-gradient(135deg,#C2410C,#9A3412)',
  ]) assert.ok(css.includes(marker), marker);
  assert.ok(!css.toLowerCase().includes('#fff8f1'));
  assert.ok(!css.toLowerCase().includes('#ffedd5'));
  assert.ok(css.includes('background:var(--cta-grad);color:var(--on-accent);min-height:46px'));
  assert.ok(css.includes('.save-pill{') && css.includes('background:var(--cta-grad)'));
  assert.ok(css.includes('background:var(--cta-grad-bright)'));
  assert.ok(css.includes('.bottombar .navitem.on{background:var(--brand-soft);color:var(--brand-dark)}'));
  assert.ok(css.includes('.category-filter-btn.active{background:var(--brand-grad)'));
  assert.ok(css.includes('.account-avatar{') && css.includes('background:var(--brand-grad)'));
});

test('theme dark: graphite + readable blue + orange CTA', () => {
  for (const marker of [
    '--bg:#000000', '--card:#1C1C1E', '--line:#38383A', '--brand:#64AFFF',
    '--brand-dark:#8FC2FF', '--brand-soft:#1D3552', '--accent:#FF9230',
    '--cta-grad:linear-gradient(135deg,#C2410C,#9A3412)',
  ]) assert.ok(css.includes(marker), marker);
  assert.ok(contrast('#FFFFFF', '#1C1C1E') >= 4.5);
  assert.ok(contrast('#AEAEB2', '#1C1C1E') >= 4.5);
  assert.ok(contrast('#64AFFF', '#1C1C1E') >= 4.5, contrast('#64AFFF', '#1C1C1E'));
  assert.ok(contrast('#8FC2FF', '#1D3552') >= 4.5, contrast('#8FC2FF', '#1D3552'));
  assert.ok(contrast('#FF9230', '#1C1C1E') >= 4.5);
});

test('theme: WCAG AA contrast light', () => {
  assert.ok(contrast('#102A43', '#F6F9FD') >= 4.5);
  assert.ok(contrast('#526579', '#F6F9FD') >= 4.5, contrast('#526579', '#F6F9FD'));
  assert.ok(contrast('#526579', '#FFFFFF') >= 4.5);
  assert.ok(contrast('#0F4C9C', '#E5F0FC') >= 4.5);
  assert.ok(contrast('#FFFFFF', '#1769C2') >= 4.5, contrast('#FFFFFF', '#1769C2'));
  assert.ok(contrast('#FFFFFF', '#0F4C9C') >= 4.5);
  assert.ok(contrast('#FFFFFF', '#C2410C') >= 4.5);
  assert.ok(contrast('#FFFFFF', '#9A3412') >= 4.5);
  assert.ok(contrast('#C2410C', '#FFFFFF') >= 4.5);
});

test('theme: semantic money colours unchanged', () => {
  assert.ok(css.includes('--red:#DC2626'));
  assert.ok(css.includes('--green:#15803D'));
  assert.ok(css.includes('--red:#FF6961'));
  assert.ok(css.includes('--green:#30D158'));
  assert.ok(contrast('#DC2626', '#FFFFFF') >= 4.5);
  assert.ok(contrast('#15803D', '#FFFFFF') >= 4.5);
});

test('theme: default list + PDF trust blue, icon orange unchanged', () => {
  assert.ok(app.includes("color = '#2563eb'"));
  assert.ok(pdf.includes('BLUE = [0, 0.29, 0.56]'), 'statement header blue');
  assert.ok(index.includes('linear-gradient(135deg,#0B2F57,#1769C2 58%,#2E86DE)'));
  assert.ok(manifest.includes('"theme_color": "#F6F9FD"'));
  assert.ok(app.includes("cashbook ? '#075DB8' : dark ? '#000000' : '#F6F9FD'"));
  assert.ok(app.includes("state.tab === 'cashbook'"));
  assert.ok(app.includes("cashbook || dark ? 'black-translucent' : 'default'"));
  assert.ok(app.includes("setProperty('--status-bar-bg', color)"));
  assert.ok(app.includes('syncThemeColor();'), 'render par status bar sync');
  assert.ok(index.includes('<meta name="theme-color" content="#0B2F57">'), 'splash blue, white flash nahi');
  assert.ok(index.includes("setProperty('--status-bar-bg','#0B2F57')"));
  assert.match(css, /body::before\{[^}]*height:env\(safe-area-inset-top\)[^}]*background:var\(--status-bar-bg,var\(--bg\)\)/);
});
