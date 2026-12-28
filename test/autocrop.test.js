// Auto-crop edge detection (v1.10.1): geometry units + synthetic photos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
require('../public/autocrop.js');
const A = globalThis.TKAutoCrop;

test('convexHull + orderCorners: noisy rectangle ke kone', () => {
  const pts = [];
  for (let x = 20; x <= 180; x += 8) { pts.push({ x, y: 30 }); pts.push({ x, y: 260 }); }
  for (let y = 30; y <= 260; y += 8) { pts.push({ x: 20, y }); pts.push({ x: 180, y }); }
  pts.push({ x: 100, y: 150 }, { x: 60, y: 90 }); // andar ke points
  const hull = A.convexHull(pts);
  assert.equal(hull.length, 4);
  assert.deepEqual(A.orderCorners([...hull].reverse()),
    [{ x: 20, y: 30 }, { x: 180, y: 30 }, { x: 180, y: 260 }, { x: 20, y: 260 }]);
});

test('validateQuad: chhota / tedha / non-convex reject', () => {
  const good = [{ x: 40, y: 40 }, { x: 260, y: 50 }, { x: 250, y: 360 }, { x: 50, y: 350 }];
  const v = A.validateQuad(good, 300, 400);
  assert.ok(v && v.areaFrac > 0.5 && v.rectangularity > 0.9);
  // Frame ka 4% — receipt itna chhota nahi mana jayega.
  assert.equal(A.validateQuad(
    [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 90 }, { x: 10, y: 90 }], 300, 400), null);
  // Poora frame — crop karne ko kuch nahi.
  assert.equal(A.validateQuad(
    [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }, { x: 0, y: 400 }], 300, 400), null);
  // Non-convex (ek kona andar dhansa).
  assert.equal(A.validateQuad(
    [{ x: 40, y: 40 }, { x: 260, y: 40 }, { x: 150, y: 200 }, { x: 40, y: 360 }], 300, 400), null);
  // Bahut nukila kona.
  assert.equal(A.validateQuad(
    [{ x: 150, y: 10 }, { x: 270, y: 390 }, { x: 160, y: 390 }, { x: 30, y: 390 }], 300, 400), null);
});

test('approxQuad: hull ke extra points se sahi 4 kone', () => {
  const hull = A.convexHull([
    { x: 50, y: 40 }, { x: 150, y: 32 }, { x: 255, y: 45 }, { x: 262, y: 200 },
    { x: 248, y: 355 }, { x: 140, y: 362 }, { x: 45, y: 348 }, { x: 38, y: 190 },
  ]);
  const v = A.approxQuad(hull, 300, 400);
  assert.ok(v);
  const [tl, tr, br, bl] = v.corners;
  assert.ok(Math.abs(tl.x - 50) < 15 && Math.abs(tr.x - 255) < 15);
  assert.ok(Math.abs(br.y - 355) < 15 && Math.abs(bl.x - 45) < 15);
});

// Synthetic photo: gehri lakdi ki mez par safed bill, text lines + shadow.
function syntheticPhoto(w, h, quad, { shadow = false } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x, y) => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = quad[i], b = quad[(i + 1) % 4];
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      if (Math.abs(c) < 1e-9) continue;
      const s = Math.sign(c);
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (inside(x, y)) {
      let v = 228;
      if (shadow && y > h * 0.55) v = 150 - (y / h - 0.55) * 60; // neeche parchhai
      const text = (y % 18) < 3 && x % 7 < 5; // nakli text lines
      const c = text ? 60 : v;
      data[i] = c; data[i + 1] = c - 6; data[i + 2] = c - 14;
    } else {
      data[i] = 96; data[i + 1] = 52; data[i + 2] = 28; // lakdi
    }
    data[i + 3] = 255;
  }
  return data;
}

test('detect: tedha (rotated) bill mez par — kone sahi jagah', () => {
  const w = 300, h = 400;
  const quad = [{ x: 70, y: 25 }, { x: 245, y: 55 }, { x: 225, y: 375 }, { x: 45, y: 340 }];
  const r = A.detectReceiptCorners(syntheticPhoto(w, h, quad), w, h);
  assert.ok(r, 'receipt milna chahiye');
  r.corners.forEach((c, i) => {
    assert.ok(Math.abs(c.x - quad[i].x / w) < 0.07, `corner ${i} x ${c.x}`);
    assert.ok(Math.abs(c.y - quad[i].y / h) < 0.07, `corner ${i} y ${c.y}`);
  });
  assert.ok(r.confidence > 0.5);
});

test('detect: shadow wala bill bhi milta hai', () => {
  const w = 300, h = 400;
  const quad = [{ x: 55, y: 15 }, { x: 250, y: 20 }, { x: 258, y: 385 }, { x: 48, y: 380 }];
  const r = A.detectReceiptCorners(syntheticPhoto(w, h, quad, { shadow: true }), w, h);
  assert.ok(r, 'shadow me bhi receipt milna chahiye');
  assert.ok(Math.abs(r.corners[0].x - 55 / w) < 0.08);
  assert.ok(Math.abs(r.corners[2].y - 385 / h) < 0.08);
});

test('detect: fallback — poora safed frame / andhera / chhoti image = null', () => {
  const w = 200, h = 260;
  const white = new Uint8ClampedArray(w * h * 4).fill(240);
  assert.equal(A.detectReceiptCorners(white, w, h), null);
  const dark = new Uint8ClampedArray(w * h * 4).fill(30);
  assert.equal(A.detectReceiptCorners(dark, w, h), null);
  assert.equal(A.detectReceiptCorners(new Uint8ClampedArray(10 * 10 * 4), 10, 10), null);
  assert.equal(A.detectReceiptCorners(null, 300, 400), null);
});

test('UI wiring: auto-detect on load, Auto re-run, Full reset, version', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.ok(app.includes("VERSION = 'tk-v1.12.23'"));
  assert.ok(app.includes('loadAutoCrop'));
  assert.ok(app.includes('detectReceiptCorners'));
  assert.ok(app.includes('Receipt detected — drag the corners to adjust'));
  assert.ok(app.includes('userTouched')); // drag ke baad override nahi
  assert.ok(!sw.includes('/autocrop.js?v=')); // lazy, precache nahi (v1.11.8)
});

test('warp: Mannat-like bill — sirf crop quad upload hota hai, table bahar', () => {
  const w = 400, h = 600;
  // Bill beech me tang lamba quad, dono taraf bhuri table (screenshot jaisa).
  const quad = [{ x: 150, y: 20 }, { x: 265, y: 35 }, { x: 255, y: 575 }, { x: 135, y: 555 }];
  const data = syntheticPhoto(w, h, quad);
  const corners = quad.map((c) => ({ x: c.x / (w - 1), y: c.y / (h - 1) }));
  const out = A.warpQuadPixels(data, w, h, corners);
  assert.ok(out);
  // Output bill ke aspect ka hai, poori photo ke 400x600 ka nahi.
  assert.ok(out.width < 160 && out.height > 500, `${out.width}x${out.height}`);
  // Kinaro samet koi pixel table ke bhure rang ka nahi hona chahiye.
  let brown = 0;
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i] === 96 && out.data[i + 1] === 52 && out.data[i + 2] === 28) brown++;
  }
  assert.equal(brown, 0, 'table pixels crop ke bahar reh gaye');
});

test('crop layout: one page, tall image contained, actions visible', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(app.includes('crop-stage-wrap'));
  assert.ok(app.includes('crop-actions'));
  assert.ok(app.includes("setProperty('--crop-ar'"));
  assert.match(css, /\.cropwrap\{[^}]*height:100dvh[^}]*overflow:hidden/);
  assert.match(css, /\.crop-panel\{[^}]*height:100%[^}]*max-height:100dvh[^}]*display:flex[^}]*flex-direction:column/);
  assert.match(css, /\.crop-stage-wrap\{[^}]*flex:1 1 auto[^}]*min-height:0[^}]*overflow:hidden/);
  assert.match(css, /\.crop-stage\{[^}]*max-height:calc\(100% - 4px\)[^}]*var\(--crop-ar/);
  assert.match(css, /\.crop-actions\{[^}]*position:sticky[^}]*bottom:0[^}]*safe-area-inset-bottom/);
  assert.ok(!css.includes('.cropwrap{position:fixed;inset:0;z-index:90;background:#050807;color:#fff;overflow-y:auto'));
});
