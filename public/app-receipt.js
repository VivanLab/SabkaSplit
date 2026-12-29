'use strict';
// ---------- RECEIPT CROP (auto-detect corners, drag adjust, perspective warp) ----------
async function warpReceiptCrop(file, corners) {
  // Sirf crop quad wala canvas banta hai; yahi preview/compress/upload hota
  // hai. Quad ke bahar ki table is canvas me aa hi nahi sakti, aur warp
  // fail ho to poori photo fallback nahi bhejti.
  await loadAutoCrop();
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url;
    });
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = img.naturalWidth; srcCanvas.height = img.naturalHeight;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0);
    const srcData = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const warped = window.TKAutoCrop.warpQuadPixels(
      srcData.data, srcCanvas.width, srcCanvas.height, corners);
    if (!warped) throw new Error('crop failed');
    const out = document.createElement('canvas');
    out.width = warped.width; out.height = warped.height;
    out.getContext('2d').putImageData(
      new ImageData(warped.data, warped.width, warped.height), 0, 0);
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function openReceiptCrop(file, onDone, onCancel, opts = {}) {
  // safeUpload (photo attach): Auto me detected quad hi crop hota hai;
  // poori photo sirf user ke Full photo tap par. Margin bahut halka hai
  // taaki table sides upload me na aayen.
  const safeUpload = !!opts.safeUpload;
  document.getElementById('receipt-crop')?.remove();
  const url = URL.createObjectURL(file);
  let mode = 'auto';
  const INSET = [{x:.05,y:.03},{x:.95,y:.03},{x:.95,y:.97},{x:.05,y:.97}];
  let corners = INSET.map((c) => ({ ...c }));
  let detected = null;      // auto-detect ka result (cache)
  let userTouched = false;  // user ne drag/Full kiya to detection override na kare
  const div = document.createElement('div');
  div.className = 'cropwrap'; div.id = 'receipt-crop';
  div.innerHTML = `<div class="crop-panel crop-panel-polish" role="dialog" aria-label="Crop receipt">
    <div class="crop-head">
      <button class="round" id="crop-x" aria-label="Cancel crop">✕</button>
      <div class="crop-toggle" role="group" aria-label="Crop mode">
        <button id="crop-auto" class="on">Auto</button><button id="crop-full">Full photo</button>
      </div><span style="width:38px"></span>
    </div>
    <p class="crop-hint" id="crop-hint">Finding the receipt…</p>
    <div class="crop-stage-wrap">
      <div class="crop-stage" id="crop-stage">
        <img id="crop-img" alt="Receipt photo">
        <svg id="crop-svg" preserveAspectRatio="none"><polygon id="crop-poly"></polygon></svg>
        ${corners.map((_, i) => `<button class="crop-handle" data-corner="${i}" aria-label="Receipt corner ${i+1}"></button>`).join('')}
      </div>
    </div>
    <div class="crop-actions">
      <button class="btn crop-go" id="crop-go">Crop receipt</button>
      <button class="btn secondary crop-cancel" id="crop-cancel">Cancel</button>
    </div>
  </div>`;
  document.body.appendChild(div);
  const img = div.querySelector('#crop-img');
  const stage = div.querySelector('#crop-stage');
  const close = () => { URL.revokeObjectURL(url); div.remove(); };
  const paint = () => {
    div.querySelector('#crop-poly').setAttribute('points', corners.map((c) => `${c.x*100},${c.y*100}`).join(' '));
    div.querySelector('#crop-svg').setAttribute('viewBox', '0 0 100 100');
    div.querySelectorAll('.crop-handle').forEach((h, i) => {
      h.style.left = (corners[i].x * 100) + '%'; h.style.top = (corners[i].y * 100) + '%';
    });
    div.querySelector('#crop-auto').classList.toggle('on', mode === 'auto');
    div.querySelector('#crop-full').classList.toggle('on', mode === 'full');
  };
  const hint = div.querySelector('#crop-hint');
  // Auto-detect: photo ko ~400px par downscale karke kinare dhundho
  // (public/autocrop.js). Mile to kone bill par chipak jate hain; na mile
  // to purana inset hi rehta hai — kabhi worse nahi. User drag kar chuka
  // ho to der se aaya result uske kone nahi badalta.
  // Detected kono ko kendra se halka bahar dhakelo (margin) taaki
  // bill ka kinara/text crop me na kate.
  const withMargin = (pts) => {
    if (!safeUpload) return pts.map((c) => ({ ...c }));
    const cx = pts.reduce((s, c) => s + c.x, 0) / 4;
    const cy = pts.reduce((s, c) => s + c.y, 0) / 4;
    return pts.map((c) => ({
      x: Math.max(0, Math.min(1, cx + (c.x - cx) * 1.005)),
      y: Math.max(0, Math.min(1, cy + (c.y - cy) * 1.005)),
    }));
  };
  const runAuto = async () => {
    if (detected) {
      corners = withMargin(detected);
      hint.textContent = 'Receipt detected — drag the corners to adjust';
      paint(); return;
    }
    try {
      await loadAutoCrop();
      const scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
      const cw = Math.max(40, Math.round(img.naturalWidth * scale));
      const ch = Math.max(40, Math.round(img.naturalHeight * scale));
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const cx2 = cv.getContext('2d', { willReadFrequently: true });
      cx2.drawImage(img, 0, 0, cw, ch);
      const found = window.TKAutoCrop.detectReceiptCorners(
        cx2.getImageData(0, 0, cw, ch).data, cw, ch);
      // Detector ka apna threshold paar karne wala moderate-confidence
      // quad bhi Auto me lagega; Full sirf user khud chune to.
      if (found) detected = found.corners;
    } catch { /* detector na chale to inset/full fallback */ }
    if (userTouched || mode !== 'auto' || !div.isConnected) return;
    if (detected) {
      corners = withMargin(detected);
      hint.textContent = 'Receipt detected — drag the corners to adjust';
      paint();
    } else {
      corners = INSET.map((c) => ({ ...c }));
      hint.textContent = 'Drag the corners to fit the receipt';
      paint();
    }
  };
  img.onload = () => {
    stage.style.setProperty('--crop-ar', String(img.naturalWidth / img.naturalHeight));
    paint();
    runAuto();
  };
  img.src = url;
  div.querySelector('#crop-auto').onclick = () => { mode = 'auto'; userTouched = false; paint(); runAuto(); };
  div.querySelector('#crop-full').onclick = () => { mode = 'full'; userTouched = true; corners = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]; hint.textContent = 'Full photo — no crop'; paint(); };
  const cancel = () => { close(); if (onCancel) onCancel(); };
  div.querySelector('#crop-x').onclick = cancel;
  div.querySelector('#crop-cancel').onclick = cancel;
  div.querySelectorAll('.crop-handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault(); handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = stage.getBoundingClientRect();
        const i = Number(handle.dataset.corner);
        corners[i] = {
          x: Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)),
          y: Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)),
        };
        mode = 'auto'; userTouched = true; paint();
      };
      const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  });
  div.querySelector('#crop-go').onclick = async () => {
    const btn = div.querySelector('#crop-go');
    btn.disabled = true; btn.textContent = 'Cropping…';
    try {
      const cropped = mode === 'full'
        ? await warpReceiptCrop(file, [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}])
        : await warpReceiptCrop(file, corners);
      close(); onDone(cropped);
    } catch { btn.disabled = false; btn.textContent = 'Crop receipt'; toast('Could not crop this photo — try Full photo'); }
  };
  paint();
}

// ---------- SCAN RECEIPT (on-device OCR, photo never uploaded) ----------
// Tesseract.js is lazy-loaded from CDN only when the user taps Scan, so the
// app shell stays light. OCR runs in the browser; only the parsed text
// fields fill the entry form. The user always reviews and taps ✓ to save.
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let tesseractPromise = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TESSERACT_CDN;
      script.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('load')));
      script.onerror = () => { tesseractPromise = null; reject(new Error('load')); };
      document.head.appendChild(script);
    });
  }
  return tesseractPromise;
}

// Prepare a bill photo for OCR. Two things matter on real bills:
// 1) Size: upscale small photos / downscale huge ones to ~2200px wide —
//    at 1600px the total line of a long thermal bill turns to mush.
// 2) Flat-field shadow removal: divide by a heavily blurred copy of the
//    image. A hand/phone shadow across the bill bottom (which garbled
//    "Sub Total / Gross Amount" into noise) mostly disappears.
// cropBottom=true prepares only the lower half (totals zone) for pass 2.
async function prepareBillImage(file, { variant = 'flat', cropBottom = false } = {}) {
  const isCanvas = typeof HTMLCanvasElement !== 'undefined' && file instanceof HTMLCanvasElement;
  const url = isCanvas ? null : URL.createObjectURL(file);
  try {
    const img = isCanvas ? file : await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const srcW = isCanvas ? img.width : img.naturalWidth;
    const srcFullH = isCanvas ? img.height : img.naturalHeight;
    const srcY = cropBottom ? Math.floor(srcFullH * 0.48) : 0;
    const srcH = srcFullH - srcY;
    // Gray at near-original width reads thermal totals best in testing;
    // flat/threshold variants go a little larger. Huge phone photos are
    // downscaled, small ones gently upscaled.
    const targetW = variant === 'gray' ? 1400 : 1800;
    const scale = Math.max(0.5, Math.min(1.2, targetW / srcW));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(srcW * scale);
    canvas.height = Math.round(srcH * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.filter = 'grayscale(1)';
    ctx.drawImage(img, 0, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height);
    ctx.filter = 'none';
    if (variant === 'gray') return canvas;
    // Blurred background via tiny downscale + smooth upscale.
    const small = document.createElement('canvas');
    small.width = Math.max(8, canvas.width >> 5);
    small.height = Math.max(8, canvas.height >> 5);
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = canvas.width; bgCanvas.height = canvas.height;
    const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });
    bgCtx.imageSmoothingEnabled = true;
    bgCtx.drawImage(small, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bg = bgCtx.getImageData(0, 0, canvas.width, canvas.height).data;
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      let v = Math.max(0, Math.min(255, (px[i] / Math.max(bg[i], 1)) * 225));
      if (variant === 'thresh') v = v > 175 ? 255 : 0;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

// Runs OCR; onProgress(percent, statusText). Returns parsed receipt fields.
// Pass 1: whole bill. If the total does not reconcile with subtotal+tax
// (shadow-garbled totals), pass 2 reads the bottom totals zone enlarged
// and the better-reconciled parse wins.
// Throws {code:'cancelled'|'timeout'|'load'|'ocr'} — caller shows the message.
async function scanReceiptFile(file, onProgress, registerCancel) {
  let worker = null;
  let cancelled = false;
  registerCancel(() => { cancelled = true; if (worker) worker.terminate().catch(() => {}); });
  onProgress(2, 'Loading scanner…');
  const [Tesseract] = await Promise.all([
    loadTesseract().catch(() => { throw { code: 'load' }; }),
    loadReceipt().catch(() => { throw { code: 'load' }; }),
  ]);
  if (cancelled) throw { code: 'cancelled' };
  onProgress(8, 'Reading bill…');
  worker = await Tesseract.createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress(Math.min(92, 15 + Math.round(m.progress * 25)), 'Reading bill…');
      else if (m.status && m.status.includes('loading')) onProgress(10, 'Loading scanner…');
    },
  }).catch(() => { throw { code: 'load' }; });
  const recognize = async (image) => {
    const result = await Promise.race([
      worker.recognize(image),
      new Promise((_, reject) => setTimeout(() => reject({ code: 'timeout' }), 90000)),
    ]);
    if (cancelled) throw { code: 'cancelled' };
    return result?.data?.text || '';
  };
  try {
    // PSM 6 keeps receipt lines intact (default PSM 3 splits columns and
    // loses the totals column on long thermal bills).
    try { await worker.setParameters({ tessedit_pageseg_mode: '6' }); } catch {}
    // Multi-variant voting: same bill read 2-3 ways; arithmetic +
    // consensus decide. Stop early only on a reconciled, named parse.
    const variants = [
      { variant: 'gray', label: 'Reading bill…' },
      { variant: 'flat', label: 'Checking total…' },
      { variant: 'thresh', cropBottom: true, label: 'Checking total…' },
    ];
    const parses = [];
    for (let i = 0; i < variants.length; i++) {
      if (cancelled) throw { code: 'cancelled' };
      onProgress(15 + i * 28, variants[i].label);
      const image = await prepareBillImage(file, variants[i]).catch(() => (i === 0 ? file : null));
      if (!image) continue;
      const parsed = window.TKReceipt.parseReceiptText(await recognize(image));
      parses.push(parsed);
      if (parsed.reconciled && parsed.confidence === 'high' && parsed.description
        && parsed.items && parsed.items.length >= 2
        && Math.abs((parsed.computed_total_paise || 0) - parsed.amount_paise) <= 200) break;
      if (i === 1) {
        const combined = window.TKReceipt.combineReceiptParses(parses);
        if (combined.reconciled && combined.consensus >= 2 && combined.items && combined.items.length >= 2) break;
      }
    }
    if (!parses.length) throw { code: 'ocr' };
    return window.TKReceipt.combineReceiptParses(parses);
  } catch (err) {
    if (cancelled) throw { code: 'cancelled' };
    throw err && err.code ? err : { code: 'ocr' };
  } finally {
    if (worker) worker.terminate().catch(() => {});
  }
}

const SCAN_ERRORS = {
  load: 'Scanner could not load — check your internet and try again, or enter it manually.',
  timeout: 'Scanning took too long. Try a clearer, closer photo, or enter it manually.',
  ocr: 'Could not read this photo. Try a clearer photo in good light, or enter it manually.',
  cancelled: 'Scan cancelled.',
};

