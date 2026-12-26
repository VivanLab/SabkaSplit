// Icon-orange theme: palette markers, semantic colours untouched,
// WCAG contrast for white text on the primary gradient stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const pdf = readFileSync(new URL('../public/pdf.js', import.meta.url), 'utf8');

function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('theme: icon orange palette, no teal vars left', () => {
  assert.ok(css.includes('--brand:#c2410c'));
  assert.ok(css.includes('--brand-dark:#9a3412'));
  assert.ok(css.includes('--brand-soft:#ffedd5'));
  assert.ok(css.includes('--brand-bright:#fd7a2e'));
  assert.ok(css.includes('--navy:#17365d'));
  assert.ok(css.includes('--bg:#fff8f1')); // warm cream
  assert.ok(css.includes('--brand-grad:linear-gradient(135deg,#c2410c,#9a3412)'));
  assert.ok(css.includes('--brand-grad-bright:linear-gradient(135deg,#fea316,#fd7a2e 55%,#ea580c)'));
  assert.ok(!css.includes('--teal'));
  assert.ok(!css.toLowerCase().includes('#0f766e'));
  // primary actions use the gradient
  assert.ok(css.includes('.btn{') && css.includes('background:var(--brand-grad)'));
  assert.ok(css.includes('.bottombar .navitem.on{background:var(--brand-soft)'));
});

test('theme: dark mode iOS Graphite (user Option 1)', () => {
  assert.ok(css.includes('--bg:#000000')); // pure black
  assert.ok(css.includes('--card:#1C1C1E')); // graphite card/footer
  assert.ok(css.includes('--line:#38383A'));
  assert.ok(css.includes('--brand:#FF9230')); // orange accent only
  assert.ok(css.includes('--brand-soft:#2C2C2E'));
  assert.ok(css.includes('--brand-grad:linear-gradient(135deg,#C2410C,#9A3412)')); // deep orange primary, white text
  assert.ok(!css.includes('#0f141c') && !css.includes('#1a2230')); // navy dark gaya
  assert.ok(contrast('#FFFFFF', '#1C1C1E') >= 4.5); // ink on card
  assert.ok(contrast('#AEAEB2', '#1C1C1E') >= 4.5); // muted on card
  assert.ok(contrast('#FF9230', '#000000') >= 4.5); // accent on bg
  assert.ok(contrast('#FF9230', '#1C1C1E') >= 4.5); // accent on card
  assert.ok(contrast('#ffffff', '#C2410C') >= 4.5); // primary button text
});

test('theme: WCAG white text on primary gradient stops', () => {
  assert.ok(contrast('#ffffff', '#c2410c') >= 4.5, contrast('#ffffff', '#c2410c'));
  assert.ok(contrast('#ffffff', '#9a3412') >= 4.5, contrast('#ffffff', '#9a3412'));
  assert.ok(contrast('#9a3412', '#ffedd5') >= 4.5); // brand-dark text on soft
  assert.ok(contrast('#1e2d3d', '#fff8f1') >= 4.5); // ink on cream
  assert.ok(contrast('#6f6259', '#fff8f1') >= 4.5); // muted on cream
});

test('theme: semantic colours unchanged and distinct from brand', () => {
  assert.ok(css.includes('--red:#dc2626')); // owe
  assert.ok(css.includes('--green:#15803d')); // owed
  assert.ok(css.includes('--red:#FF6961'));
  assert.ok(css.includes('--green:#30D158'));
  assert.notEqual('#c2410c', '#dc2626');
});

test('theme: default list colour + PDF header orange', () => {
  assert.ok(app.includes("color = '#ea580c'"));
  assert.ok(app.includes("!== '#0f766e'")); // old teal lists map to orange
  assert.ok(pdf.includes('BRAND = [0.761, 0.259, 0.047]'));
  assert.ok(!pdf.includes('TEAL'));
});

test('theme: status bar theme-color dynamic, manifest orange, light unchanged', () => {
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const manifest = readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');
  assert.ok(app.includes('syncThemeColor'));
  assert.ok(app.includes("dark ? '#000000' : '#fff8f1'"));
  assert.ok(app.includes("dark ? 'black-translucent' : 'default'"));
  assert.ok(app.includes("addEventListener('change'"));
  assert.ok(index.includes("dark?'#000000':'#fff8f1'"));
  assert.ok(manifest.includes('"theme_color": "#fd7a2e"'));
  // Light palette bilkul waisi hi (user: day colour ok hai)
  assert.ok(css.includes('--bg:#fff8f1; --card:#ffffff; --ink:#1e2d3d'));
  assert.ok(!css.includes('#17110d') && !css.includes('#241a13')); // brown dark gaya
  assert.ok(contrast('#AEAEB2', '#1C1C1E') >= 4.5); // muted on graphite card
  assert.ok(contrast('#FF6961', '#1C1C1E') >= 4.5); // owe red dark
  assert.ok(contrast('#30D158', '#1C1C1E') >= 4.5); // owed green dark
});
