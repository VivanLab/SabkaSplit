// SabkaSplit receipt photo compression (v1.12 local).
// Any-size gallery/camera photo -> max 30KB, highest readable quality.
// AVIF first; WebP, then JPEG fallback when the browser cannot encode AVIF.
// Re-encoding through canvas strips EXIF (incl. GPS) by construction.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TKPhoto = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  const MAX_BYTES = 30 * 1024; // 30720
  const FORMATS = ['image/avif', 'image/webp', 'image/jpeg'];
  // Longest edge steps: receipt text stays readable at 1200-1600px;
  // only shrink further when quality alone cannot fit 30KB.
  const EDGE_STEPS = [1600, 1400, 1200, 1000, 850, 700, 550, 420, 320, 240];

  // Magic-byte format detection. iPhone Safari may claim image/avif in
  // blob.type while actually returning JPEG/PNG bytes, so the label is
  // never trusted — only the bytes decide.
  function detectFormat(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const ascii = (a, z) => String.fromCharCode(...b.slice(a, z));
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
    if (ascii(4, 8) === 'ftyp') {
      const brands = [];
      for (let i = 8; i + 4 <= Math.min(b.length, 64); i += 4) brands.push(ascii(i, i + 4));
      if (brands.some((x) => ['avif', 'avis', 'mif1', 'mif2', 'msf1'].includes(x))) return 'image/avif';
    }
    return null;
  }

  function scaledSize(width, height, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
  }

  // Binary-search the highest quality whose encoded size fits maxBytes.
  // encode(quality) -> Promise<{size,...}|null>; null/mismatch = unsupported.
  async function bestQuality(encode, maxBytes = MAX_BYTES) {
    let lo = 0.3, hi = 0.95, best = null;
    // Probe max quality first: small receipts often fit untouched.
    const top = await encode(hi);
    if (!top) return null;
    if (top.size <= maxBytes) return { ...top, quality: hi };
    const floor = await encode(lo);
    if (!floor) return null;
    if (floor.size > maxBytes) return null; // caller shrinks dimensions
    best = { ...floor, quality: lo };
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      const out = await encode(mid);
      if (!out) return best;
      if (out.size <= maxBytes) { best = { ...out, quality: mid }; lo = mid; }
      else hi = mid;
    }
    return best;
  }

  // Pure search: for each format (AVIF->WebP->JPEG), for each dimension
  // step, binary-search quality. encode({format,width,height,quality})
  // returns {size, blob?, type?} or null when format unsupported.
  async function compressWithEncoder(source, rawEncode, maxBytes = MAX_BYTES) {
    const checkedEncode = async (args) => {
      const out = await rawEncode(args);
      if (!out) return null;
      const actual = out.bytes ? detectFormat(out.bytes)
        : out.head ? detectFormat(out.head) : out.type;
      // Claimed AVIF with JPEG/PNG bytes (iPhone Safari) = unsupported.
      if (actual !== args.format) return null;
      return { ...out, type: actual };
    };
    const encode = checkedEncode;
    for (const format of FORMATS) {
      for (const edge of EDGE_STEPS) {
        const { width, height } = scaledSize(source.width, source.height, edge);
        const found = await bestQuality(
          (quality) => encode({ format, width, height, quality }), maxBytes);
        if (found) return { ...found, mime: format, width, height };
        // Unsupported format is detected at the first dimension step:
        // bestQuality returns null either way, so probe support once.
        if (edge === EDGE_STEPS[0]) {
          const probe = await encode({ format, width, height, quality: 0.5 });
          if (!probe || (probe.type && probe.type !== format)) break; // next format
        }
      }
    }
    throw new Error('Photo could not be compressed enough');
  }

  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        // imageOrientation applies EXIF rotation, then canvas re-encode
        // drops the metadata itself.
        return await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch { /* fall through to <img> */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  function canvasBlob(canvas, format, quality) {
    return new Promise((resolve) => {
      try {
        canvas.toBlob(async (blob) => {
          if (!blob) return resolve(null);
          try {
            const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
            const actual = detectFormat(head);
            // Safari may label JPEG/PNG bytes as AVIF: magic bytes win.
            if (actual !== format) return resolve(null);
            resolve({ blob, size: blob.size, type: actual, head });
          } catch { resolve(null); }
        }, format, quality);
      } catch { resolve(null); }
    });
  }

  async function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  // Browser entry point. Returns {blob, data_url, mime, byte_size,
  // width, height, quality} with byte_size <= 30720 guaranteed.
  async function compressReceiptPhoto(file) {
    // Crop screen canvas deti hai (scan + photo upload dono); gallery/
    // camera File/Blob deta hai. Dono compress hote hain, canvas ka
    // koi mime type nahi hota isliye use alag pehchano.
    const isCanvas = !!file && typeof file.getContext === 'function'
      && Number(file.width) > 0 && Number(file.height) > 0;
    if (!isCanvas && (!file || !String(file.type || '').startsWith('image/'))) {
      throw new Error('Choose an image file');
    }
    const bitmap = isCanvas ? file : await decode(file);
    const srcW = bitmap.width || bitmap.naturalWidth;
    const srcH = bitmap.height || bitmap.naturalHeight;
    if (!srcW || !srcH) throw new Error('Could not read this photo');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const encode = async ({ format, width, height, quality }) => {
      canvas.width = width; canvas.height = height;
      ctx.fillStyle = '#fff'; // JPEG has no alpha; receipts are paper
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      return canvasBlob(canvas, format, quality);
    };
    try {
      const out = await compressWithEncoder({ width: srcW, height: srcH }, encode);
      const head = new Uint8Array(await out.blob.slice(0, 64).arrayBuffer());
      const actual = detectFormat(head);
      if (!actual || actual !== out.mime || out.blob.size > MAX_BYTES) {
        throw new Error('Could not attach this photo');
      }
      return {
        blob: out.blob,
        data_url: await blobToDataUrl(out.blob),
        mime: actual,
        byte_size: out.blob.size,
        width: out.width,
        height: out.height,
        quality: out.quality,
      };
    } finally {
      if (bitmap.close) bitmap.close();
    }
  }

  // Payload shape sent with entry create/update (and stored in the
  // offline queue): base64 of the already-compressed bytes only.
  function photoPayload(photo) {
    if (!photo) return null;
    const data = String(photo.data_url || '').split(',')[1] || '';
    // Self-heal old/mislabelled photos: decode the head and label the
    // payload with the format the bytes actually are.
    let mime = photo.mime;
    try {
      const bin = atob(data.slice(0, 96));
      const head = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      mime = detectFormat(head) || mime;
    } catch {}
    return {
      mime, data_base64: data,
      width: photo.width, height: photo.height,
    };
  }

  return { MAX_BYTES, FORMATS, EDGE_STEPS, detectFormat, scaledSize, bestQuality, compressWithEncoder, compressReceiptPhoto, photoPayload };
});
