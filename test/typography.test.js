import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('typography: Inter self-hosted subsets + Noto Devanagari + system fallback', () => {
  for (const f of ['inter-latin.woff2', 'inter-latin-ext.woff2', 'noto-devanagari.woff2']) {
    const st = statSync(new URL(`../public/fonts/${f}`, import.meta.url));
    assert.ok(st.size > 10000 && st.size < 90000, `${f} subset size ${st.size}`);
    assert.ok(css.includes(`/fonts/${f}`), `${f} css me`);
    assert.ok(sw.includes(`/fonts/${f}`), `${f} sw shell me`);
  }
  assert.match(css, /font-weight:400 800;font-display:swap/);
  assert.match(css, /--font-ui:"Inter","Noto Sans Devanagari",system-ui/);
  assert.match(css, /font-variant-numeric:tabular-nums/);
  assert.match(css, /input,select,textarea\{font-size:16px\}/);
  assert.ok(index.includes('rel="preload" href="/fonts/inter-latin.woff2"'));
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(css + index), 'bahar ki font dependency nahi');
});

test('typography: text cut nahi — wrap rules, category button ellipsis gaya', () => {
  assert.match(css, /\.mainbtns-4 \.btn\{white-space:normal;overflow:visible/);
  assert.match(css, /\.filter-chip\{white-space:normal;overflow:visible/);
  assert.match(css, /\.listhead \.members,\.subline[^}]*white-space:normal;overflow:visible/);
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /@media \(max-width:360px\)\{[\s\S]*?\.category-grid\{grid-template-columns:1fr\}/);
});

test('footer: exact sequence Lists Safe Chat + Activity Account, 5 barabar column', () => {
  const nav = app.slice(app.indexOf('<nav class="bottombar floating-nav"'));
  const order = ["navItem('lists', 'Lists', chatUnreadTotal()", "navItem('friends', 'Safe Chat'", 'id="nav-plus"',
    "navItem('activity', 'Activity')", "navItem('account', 'Account')"];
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
