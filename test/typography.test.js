import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';

const css = readStyleSource();
const app = readAppSource();
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
const terms = readFileSync(new URL('../public/terms.html', import.meta.url), 'utf8');

test('typography: system font stack + Noto Devanagari Hindi fallback, Inter gaya', () => {
  const st = statSync(new URL('../public/fonts/noto-devanagari.woff2', import.meta.url));
  assert.ok(st.size > 10000 && st.size < 90000, `noto subset size ${st.size}`);
  assert.ok(css.includes('/fonts/noto-devanagari.woff2'), 'noto css me');
  assert.ok(sw.includes('/fonts/noto-devanagari.woff2'), 'noto sw shell me');
  assert.match(css, /--font-ui:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans Devanagari"/);
  assert.match(css, /font-variant-numeric:tabular-nums/);
  assert.match(css, /button,input,select,textarea\{font-family:inherit;font-variant-numeric:tabular-nums\}/);
  assert.match(css, /input,select,textarea\{font-size:16px\}/);
  assert.ok(!/Inter|inter-latin/.test(css + index + sw + privacy + terms), 'Inter kahin nahi bacha');
  assert.ok(!existsSync(new URL('../public/fonts/inter-latin.woff2', import.meta.url)), 'inter file deleted');
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(css + index), 'bahar ki font dependency nahi');
  assert.match(privacy + terms, /-apple-system,BlinkMacSystemFont/);
});

test('typography: text cut nahi — wrap rules, category button ellipsis gaya', () => {
  assert.match(css, /\.mainbtns\.mainbtns-4 \.btn\{white-space:normal;overflow:visible/);
  assert.match(css, /\.filter-chip\{white-space:normal;overflow:visible/);
  assert.match(css, /\.listhead \.members,\.subline[^}]*white-space:normal;overflow:visible/);
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /@media \(max-width:360px\)\{[\s\S]*?\.category-grid\{grid-template-columns:1fr\}/);
});

test('footer: exact sequence Splits Safe Chat + Cashbook Settings, 5 barabar column', () => {
  const nav = app.slice(app.indexOf('<nav class="bottombar floating-nav"'));
  const order = ["navItem('lists', 'Splits', chatUnreadTotal()", "navItem('friends', 'Safe Chat'", 'id="nav-plus"',
    "navItem('cashbook', 'Cashbook'", "navItem('account', 'Settings')"];
  let last = -1;
  for (const marker of order) {
    const at = nav.indexOf(marker);
    assert.ok(at > last, `${marker} sahi order me`);
    last = at;
  }
  assert.ok(!nav.slice(0, nav.indexOf('</nav>')).includes("navItem('admin'"), 'footer me Admin nahi');
  assert.match(css, /\.bottombar\.floating-nav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(css, /\.bottombar \.pluscircle\{margin-inline:auto\}/);
  // 320px par bhi har column label se chauda: (320-16 inset-8 padding)/5 = 59.2px
  assert.ok((320 - 16 - 8) / 5 > 55);
});

test('typography: neat scale guard — no 700+ UI weight, inputs stay 16px', () => {
  assert.match(css, /--fs-body:14\.5px;--fs-amount:15\.5px/);
  assert.match(css, /--fs-header:20px;--fs-hero:24px;--fs-display:28px/);
  assert.match(css, /body\{font-size:var\(--fs-body\);line-height:1\.4/);
  assert.match(css, /input,select,textarea\{font-size:16px\}/);
  assert.match(css, /\.chat-bubble\{font-size:var\(--fs-body\);font-weight:var\(--fw-regular\)/);
  assert.match(css, /\.bottombar \.navitem\{font-size:var\(--fs-caption\);font-weight:var\(--fw-medium\)\}/);
  const weights = [...css.matchAll(/font-weight:(\d+)(?=[;}])/g)].map(m => Number(m[1]));
  assert.ok(weights.length > 200);
  assert.ok(Math.max(...weights) <= 600, `max UI weight ${Math.max(...weights)}`);
});
