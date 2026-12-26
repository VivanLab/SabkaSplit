// SabkaSplit receipt auto-crop: pure-JS edge/segmentation detection of
// the receipt quadrilateral, on-device, no OpenCV (multi-MB) needed.
// Photo load par ~400px downscale karke chalta hai (<1s phone par).
// Do candidate bante hain — bright-paper mask (Otsu) aur Sobel edges —
// dono ka convex hull -> 4-corner approx, phir edge support + andar/bahar
// brightness + rectangularity se score. Confident na ho to null, aur
// caller purane fixed inset par fallback karta hai (kabhi worse nahi).
// Browser me window.TKAutoCrop, Node tests me module.exports.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKAutoCrop = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  // ---------- geometry helpers (unit-tested) ----------
  function polygonArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return a / 2;
  }
  function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

  // Andrew monotonic chain. Points {x,y}; returns CCW hull without dup end.
  function convexHull(points) {
    const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const uniq = [];
    for (const p of pts) {
      const last = uniq[uniq.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) uniq.push(p);
    }
    if (uniq.length < 3) return uniq;
    const lower = [], upper = [];
    for (const p of uniq) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    for (let i = uniq.length - 1; i >= 0; i--) {
      const p = uniq[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }

  // Order 4 corners TL, TR, BR, BL (image coords, y down).
  function orderCorners(pts) {
    const bySum = [...pts].sort((a, b) => (a.x + a.y) - (b.x + b.y));
    const tl = bySum[0], br = bySum[3];
    const rest = bySum.slice(1, 3);
    const tr = rest[0].x - rest[0].y > rest[1].x - rest[1].y ? rest[0] : rest[1];
    const bl = tr === rest[0] ? rest[1] : rest[0];
    return [tl, tr, br, bl];
  }

  function sideLengths(q) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    return [d(q[0], q[1]), d(q[1], q[2]), d(q[2], q[3]), d(q[3], q[0])];
  }
  function cornerAngles(q) {
    const out = [];
    for (let i = 0; i < 4; i++) {
      const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4];
      const v1 = { x: p.x - c.x, y: p.y - c.y }, v2 = { x: n.x - c.x, y: n.y - c.y };
      const m = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
      if (!m) return null;
      out.push(Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / m))) * 180 / Math.PI);
    }
    return out;
  }
  function isConvexQuad(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
      if (Math.abs(c) < 1e-9) return false;
      const s = Math.sign(c);
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  // Quad sane hai? area fraction 25-98%, convex, angles 50-130, aspect sane.
  function validateQuad(q, w, h) {
    if (!q || q.length !== 4 || !w || !h) return null;
    const ordered = orderCorners(q);
    if (!isConvexQuad(ordered)) return null;
    const areaFrac = Math.abs(polygonArea(ordered)) / (w * h);
    if (areaFrac < 0.25 || areaFrac > 0.98) return null;
    const sides = sideLengths(ordered);
    const minSide = Math.min(...sides);
    if (minSide < 0.12 * Math.min(w, h)) return null;
    const avgW = (sides[0] + sides[2]) / 2, avgH = (sides[1] + sides[3]) / 2;
    const aspect = avgW / Math.max(1, avgH);
    if (aspect < 0.22 || aspect > 4.5) return null;
    const angles = cornerAngles(ordered);
    if (!angles || angles.some((a) => a < 50 || a > 130)) return null;
    const rect = Math.abs(polygonArea(ordered)) / Math.max(1, avgW * avgH);
    return { corners: ordered, areaFrac, sides, aspect, angles, rectangularity: Math.min(1, rect) };
  }

  // Ramer-Douglas-Peucker ek open chain par.
  function rdp(chain, eps) {
    if (chain.length < 3) return chain.slice();
    const keep = new Uint8Array(chain.length);
    keep[0] = keep[chain.length - 1] = 1;
    const stack = [[0, chain.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const A = chain[a], B = chain[b];
      const dx = B.x - A.x, dy = B.y - A.y;
      const len = Math.hypot(dx, dy) || 1;
      let far = -1, farD = eps;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs(dy * chain[i].x - dx * chain[i].y + B.x * A.y - B.y * A.x) / len;
        if (d > farD) { farD = d; far = i; }
      }
      if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    return chain.filter((_, i) => keep[i]);
  }

  // Hull -> best 4 corners. Pehle RDP se ring chhota karo, phir bache
  // points me se area + angle quality par best 4-subset chuno.
  function approxQuad(hull, w, h) {
    if (!hull || hull.length < 4) return null;
    let ring = hull;
    if (ring.length > 10) {
      // Diameter endpoints par ring ko do chain me todo, RDP badhte eps ke saath.
      let ai = 0, bi = 1, best = -1;
      for (let i = 0; i < ring.length; i++) {
        for (let j = i + 1; j < ring.length; j++) {
          const d = (ring[i].x - ring[j].x) ** 2 + (ring[i].y - ring[j].y) ** 2;
          if (d > best) { best = d; ai = i; bi = j; }
        }
      }
      const chain1 = [], chain2 = [];
      for (let i = ai; ; i = (i + 1) % ring.length) { chain1.push(ring[i]); if (i === bi) break; }
      for (let i = bi; ; i = (i + 1) % ring.length) { chain2.push(ring[i]); if (i === ai) break; }
      const peri = Math.sqrt(best) * 2;
      for (const f of [0.01, 0.02, 0.035, 0.05, 0.08, 0.12]) {
        const s1 = rdp(chain1, peri * f), s2 = rdp(chain2, peri * f);
        const merged = s1.concat(s2.slice(1, -1));
        if (merged.length <= 10) { ring = merged; break; }
        ring = merged;
      }
    }
    if (ring.length < 4) return null;
    if (ring.length === 4) return validateQuad(ring, w, h);
    let bestQuad = null, bestScore = -1;
    const n = ring.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
        const q = [ring[a], ring[b], ring[c], ring[d]];
        const v = validateQuad(q, w, h);
        if (!v) continue;
        const angleDev = v.angles.reduce((s, x) => s + Math.abs(90 - x), 0) / 4;
        // Opposite sides takreeban barabar hone chahiye (perspective me bhi
        // 0.6 se neeche kam hi jata hai) — mez ke safed inlay jaisi
        // protrusion area badha deti hai par side ratio bigaad deti hai.
        const ratio = (a, b) => Math.min(a, b) / Math.max(a, b);
        const sideRatio = (ratio(v.sides[0], v.sides[2]) + ratio(v.sides[1], v.sides[3])) / 2;
        const score = Math.sqrt(v.areaFrac) * (1 - angleDev / 90) * v.rectangularity * sideRatio;
        if (score > bestScore) { bestScore = score; bestQuad = v; }
      }
    return bestQuad;
  }

  // ---------- image helpers ----------
  function otsuThreshold(gray) {
    const hist = new Float64Array(256);
    for (let i = 0; i < gray.length; i++) hist[Math.max(0, Math.min(255, Math.round(gray[i])))]++;
    const total = gray.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, thr = 127;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = i; }
    }
    return thr;
  }

  function boxBlur(src, w, h) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -2; x <= 2; x++) acc += src[y * w + Math.max(0, Math.min(w - 1, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = acc / 5;
        acc -= src[y * w + Math.max(0, x - 2)];
        acc += src[y * w + Math.min(w - 1, x + 3)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -2; y <= 2; y++) acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = acc / 5;
        acc -= tmp[Math.max(0, y - 2) * w + x];
        acc += tmp[Math.min(h - 1, y + 3) * w + x];
      }
    }
    return out;
  }

  function sobelMagnitude(gray, w, h) {
    const mag = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = -gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1]
                   + gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1];
        const gy = -gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1]
                   + gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1];
        mag[i] = Math.hypot(gx, gy) / 4;
      }
    }
    return mag;
  }

  // Morphology closing (dilate phir erode, radius r) — text ke chhed band
  // karke paper ek tukda banta hai, shadow ki darar bhi judti hai.
  function morph(mask, w, h, r, dilate) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const xx = Math.max(0, Math.min(w - 1, x + k));
        const m = mask[y * w + xx];
        if (dilate && m) { v = 1; break; }
        if (!dilate && !m) { v = 0; break; }
      }
      tmp[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k++) {
        const yy = Math.max(0, Math.min(h - 1, y + k));
        const m = tmp[yy * w + x];
        if (dilate && m) { v = 1; break; }
        if (!dilate && !m) { v = 0; break; }
      }
      out[y * w + x] = v;
    }
    return out;
  }

  // Sabse bada connected component; boundary points lautata hai.
  function largestComponentBoundary(mask, w, h) {
    const label = new Int32Array(w * h).fill(-1);
    let bestId = -1, bestSize = 0, nextId = 0;
    const stack = [];
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || label[s] >= 0) continue;
      const id = nextId++;
      let size = 0;
      stack.length = 0; stack.push(s); label[s] = id;
      while (stack.length) {
        const i = stack.pop(); size++;
        const x = i % w, y = (i / w) | 0;
        if (x > 0 && mask[i - 1] && label[i - 1] < 0) { label[i - 1] = id; stack.push(i - 1); }
        if (x < w - 1 && mask[i + 1] && label[i + 1] < 0) { label[i + 1] = id; stack.push(i + 1); }
        if (y > 0 && mask[i - w] && label[i - w] < 0) { label[i - w] = id; stack.push(i - w); }
        if (y < h - 1 && mask[i + w] && label[i + w] < 0) { label[i + w] = id; stack.push(i + w); }
      }
      if (size > bestSize) { bestSize = size; bestId = id; }
    }
    if (bestId < 0) return null;
    const pts = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (label[i] !== bestId) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
          label[i - 1] !== bestId || label[i + 1] !== bestId ||
          label[i - w] !== bestId || label[i + w] !== bestId) pts.push({ x, y });
    }
    return { points: pts, areaFrac: bestSize / (w * h) };
  }

  function pointInQuad(px, py, q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      const c = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (Math.abs(c) < 1e-9) continue;
      const s = Math.sign(c);
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  function scoreQuad(v, gray, mag, w, h, paperScore, paperThr) {
    const q = v.corners;
    // Edge support: har side par sample, 3x3 me sabse tez Sobel.
    let hits = 0, samples = 0;
    for (let s = 0; s < 4; s++) {
      const a = q[s], b = q[(s + 1) % 4];
      for (let t = 0.04; t <= 0.96; t += 0.02) {
        const x = Math.round(a.x + (b.x - a.x) * t);
        const y = Math.round(a.y + (b.y - a.y) * t);
        let m = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) m = Math.max(m, mag[yy * w + xx]);
        }
        samples++;
        if (m > 24 || x < 4 || y < 4 || x > w - 5 || y > h - 5) hits++; // frame kinare par bill bahar ja raha hai
      }
    }
    const edgeSupport = samples ? hits / samples : 0;
    // Andar vs bahar brightness (paper aam taur par mez se halka).
    let inSum = 0, inN = 0, outSum = 0, outN = 0, inPaper = 0;
    const step = Math.max(2, Math.floor(Math.min(w, h) / 60));
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      if (pointInQuad(x, y, q)) { inSum += gray[y * w + x]; inN++; if (paperScore && paperScore[y * w + x] > paperThr) inPaper++; }
      else { outSum += gray[y * w + x]; outN++; }
    }
    const contrast = inN && outN ? clamp01(((inSum / inN) - (outSum / outN)) / 110) : 0;
    const angleDev = v.angles.reduce((s, x) => s + Math.abs(90 - x), 0) / 4;
    const angleScore = clamp01(1 - angleDev / 45);
    // Nakli kinara pakdo: side ke theek bahar bhi paper jaisa dikhe to wo
    // bill ka kinara nahi, shadow/text ki line hai (bill wahi kata hua
    // mana jayega). Frame kinare wali side chhod do — bill bahar ja raha hai.
    let outsidePaper = 0;
    if (paperScore) {
      const cxq = q.reduce((s2, p) => s2 + p.x, 0) / 4;
      const cyq = q.reduce((s2, p) => s2 + p.y, 0) / 4;
      let hits2 = 0, n2 = 0;
      for (let s3 = 0; s3 < 4; s3++) {
        const a = q[s3], b = q[(s3 + 1) % 4];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (mx < 6 || my < 6 || mx > w - 7 || my > h - 7) continue;
        let nx = -(b.y - a.y), ny = b.x - a.x;
        const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
        if ((mx + nx * 8 - cxq) ** 2 + (my + ny * 8 - cyq) ** 2 <
            (mx - cxq) ** 2 + (my - cyq) ** 2) { nx = -nx; ny = -ny; }
        for (let t = 0.15; t <= 0.85; t += 0.07) {
          const x = Math.round(a.x + (b.x - a.x) * t + nx * 8);
          const y = Math.round(a.y + (b.y - a.y) * t + ny * 8);
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          n2++;
          if (paperScore[y * w + x] > paperThr) hits2++;
        }
      }
      outsidePaper = n2 ? hits2 / n2 : 0;
    }
    // Andar paper ka hissa: mez/inlay ghusane wala bada quad andar se
    // aadha lakdi hota hai — tight quad yahan jeet-ta hai.
    const insidePaper = inN ? inPaper / inN : 0;
    return {
      confidence: edgeSupport * 0.36 + contrast * 0.2 + v.rectangularity * 0.12
        + angleScore * 0.06 + v.areaFrac * 0.04 + insidePaper * 0.22 - outsidePaper * 0.4,
      edgeSupport, contrast, outsidePaper, insidePaper,
    };
  }

  // data: RGBA pixels (ImageData.data jaisa), w/h usi ke. Corners
  // normalized {x,y} 0..1, TL TR BR BL. Confident na ho to null.
  function detectReceiptCorners(data, w, h) {
    if (!data || !w || !h || w < 40 || h < 40 || data.length < w * h * 4) return null;
    const gray0 = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      gray0[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    }
    const gray = boxBlur(boxBlur(gray0, w, h), w, h);
    const mag = sobelMagnitude(gray, w, h);
    // Paper-score: brightness minus saturation penalty. Shadow wala paper
    // bhi lakdi ki mez se kam saturated hota hai, isliye ye score gray se
    // behtar alag karta hai (safed inlay phir bhi ghus sakta hai — scoring
    // aur hull approx use sambhalte hain).
    const score0 = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx ? (mx - mn) / mx : 0;
      score0[i] = gray0[i] - 150 * sat; // v1.10.8: lakdi/inlay zyada saturated, sakht penalty
    }
    const paperScore = boxBlur(boxBlur(score0, w, h), w, h);
    const candidates = [];

    // Candidate 1: bright paper mask. Shadow wala hissa bhi aaye isliye
    // threshold Otsu se thoda neeche; closing se text/shadow darar band.
    const otsu = otsuThreshold(paperScore);
    for (const thr of [Math.max(25, otsu - 55), Math.max(35, otsu - 25), otsu, otsu + 25, otsu + 50]) {
      const mask = new Uint8Array(w * h);
      let bright = 0;
      for (let i = 0; i < w * h; i++) if (paperScore[i] > thr) { mask[i] = 1; bright++; }
      const frac = bright / (w * h);
      if (frac < 0.12 || frac > 0.97) continue;
      const closed = morph(morph(mask, w, h, 2, true), w, h, 2, false); // radius 2: safed inlay bill se na jude
      const comp = largestComponentBoundary(closed, w, h);
      if (!comp || comp.areaFrac < 0.2 || comp.areaFrac > 0.99) continue;
      const stride = Math.max(1, Math.floor(comp.points.length / 3000));
      const hull = convexHull(comp.points.filter((_, i) => i % stride === 0));
      const v = approxQuad(hull, w, h);
      if (v) candidates.push({ v, method: 'paper' });
    }

    // Candidate 2: tez edges ka hull (paper/mez kinara sabse lambi line).
    const magSorted = Float32Array.from(mag).sort();
    const p97 = magSorted[Math.floor(magSorted.length * 0.97)] || 0;
    const edgeThr = Math.max(55, p97);
    const edgePts = [];
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
      if (mag[y * w + x] > edgeThr) edgePts.push({ x, y });
    }
    if (edgePts.length >= 40) {
      const hull = convexHull(edgePts);
      const v = approxQuad(hull, w, h);
      if (v) candidates.push({ v, method: 'edges' });
    }

    let best = null;
    for (const c of candidates) {
      const s = scoreQuad(c.v, gray, mag, w, h, paperScore, Math.max(35, otsu - 25));
      const entry = { ...c, ...s };
      if (!best || entry.confidence > best.confidence) best = entry;
    }
    if (!best || best.confidence < 0.42 || best.edgeSupport < 0.35) return null;
    // Blur/threshold kinara ~2px andar kheenchta hai — kone centroid se
    // halka bahar dhakelo taaki bill ka kinara na kate.
    const cx = best.v.corners.reduce((s2, p) => s2 + p.x, 0) / 4;
    const cy = best.v.corners.reduce((s2, p) => s2 + p.y, 0) / 4;
    const push = 0.008 * Math.min(w, h); // halka hi bahar, kinara overshoot na kare
    const expanded = best.v.corners.map((p) => {
      const dx = p.x - cx, dy = p.y - cy, m = Math.hypot(dx, dy) || 1;
      return { x: p.x + dx / m * push, y: p.y + dy / m * push };
    });
    return {
      corners: expanded.map((p) => ({ x: clamp01(p.x / (w - 1)), y: clamp01(p.y / (h - 1)) })),
      confidence: best.confidence,
      edgeSupport: best.edgeSupport,
      contrast: best.contrast,
      areaFrac: best.v.areaFrac,
      method: best.method,
    };
  }


  // Perspective warp: output ke har pixel ko sirf quad ke andar se sample
  // karo. Quad ke bahar ki mez/table output canvas me aa hi nahi sakti.
  function solveHomography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dst[i], [u, v] = src[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (let col = 0; col < 8; col++) {
      let pivot = col;
      for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
      if (Math.abs(A[pivot][col]) < 1e-9) return null;
      [A[col], A[pivot]] = [A[pivot], A[col]]; [b[col], b[pivot]] = [b[pivot], b[col]];
      for (let r = 0; r < 8; r++) {
        if (r === col) continue;
        const f = A[r][col] / A[col][col];
        for (let c = col; c < 8; c++) A[r][c] -= f * A[col][c];
        b[r] -= f * b[col];
      }
    }
    return b.map((v, i) => v / A[i][i]);
  }

  // corners normalized TL,TR,BR,BL. Returns {data,width,height} or null.
  function warpQuadPixels(data, w, h, corners, maxWidth = 1100) {
    if (!data || !w || !h || !corners || corners.length !== 4) return null;
    const srcPts = corners.map((c) => [c.x * (w - 1), c.y * (h - 1)]);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const quadW = (dist(srcPts[0], srcPts[1]) + dist(srcPts[3], srcPts[2])) / 2;
    const quadH = (dist(srcPts[0], srcPts[3]) + dist(srcPts[1], srcPts[2])) / 2;
    if (quadW < 8 || quadH < 8) return null;
    const outW = Math.max(80, Math.min(maxWidth, Math.round(quadW)));
    const outH = Math.max(80, Math.min(2400, Math.round(outW * quadH / quadW)));
    const dstPts = [[0, 0], [outW - 1, 0], [outW - 1, outH - 1], [0, outH - 1]];
    const hom = solveHomography(srcPts, dstPts);
    if (!hom) return null;
    const out = new Uint8ClampedArray(outW * outH * 4);
    for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
      const den = hom[6] * x + hom[7] * y + 1;
      const u = (hom[0] * x + hom[1] * y + hom[2]) / den;
      const v = (hom[3] * x + hom[4] * y + hom[5]) / den;
      const oi = (y * outW + x) * 4;
      if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) {
        out[oi] = out[oi + 1] = out[oi + 2] = 255; out[oi + 3] = 255; continue;
      }
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      for (let ch = 0; ch < 3; ch++) {
        const p00 = data[(y0 * w + x0) * 4 + ch], p10 = data[(y0 * w + x0 + 1) * 4 + ch];
        const p01 = data[((y0 + 1) * w + x0) * 4 + ch], p11 = data[((y0 + 1) * w + x0 + 1) * 4 + ch];
        out[oi + ch] = p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy)
          + p01 * (1 - fx) * fy + p11 * fx * fy;
      }
      out[oi + 3] = 255;
    }
    return { data: out, width: outW, height: outH };
  }

  return {
    detectReceiptCorners, warpQuadPixels, convexHull, approxQuad, validateQuad,
    orderCorners, polygonArea, otsuThreshold, isConvexQuad,
    _internals: { boxBlur, sobelMagnitude, morph, largestComponentBoundary, scoreQuad, rdp },
  };
});
