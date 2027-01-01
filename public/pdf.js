// SabkaSplit statement PDFs — reference detailed-statement layout, own branding.
// Lazy-loaded only on "PDF report" / "Download report". Runs on-device.
// Embedded subset Noto font (fetched with this script) gives the rupee sign
// and Hindi notes; without it, Helvetica + "Rs." fallback still works.
(function (global) {
  'use strict';
  var PAGE_W = 595.92, PAGE_H = 841.92, M = 26.5, TABLE_W = PAGE_W - 2 * M;
  var BLUE = [0, 0.29, 0.56], INK = [0.08, 0.09, 0.10], MUTED = [0.42, 0.45, 0.48];
  var GREEN = [0.02, 0.51, 0.24], RED = [0.89, 0.02, 0.07], ORANGE = [0.93, 0.35, 0.05];
  var BORDER = [0.78, 0.79, 0.80], HEAD_BG = [0.96, 0.96, 0.96], GROUP_BG = [0.94, 0.94, 0.94];
  var IN_BG = [0.90, 0.95, 0.92], OUT_BG = [0.98, 0.92, 0.92], GRAND_BG = [0.93, 0.95, 0.97];
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-').replace(/…/g, '...')
      .replace(/−/g, '-').replace(/\s+/g, ' ').trim();
  }
  function escPdf(s) {
    return clean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  }
  function amountText(paise, rupee) {
    var abs = Math.abs(Number(paise || 0)) / 100;
    return (rupee ? '₹' : 'Rs. ') + abs.toLocaleString('en-IN', {
      minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function signedText(paise, rupee) {
    return (Number(paise || 0) < 0 ? '-' : '') + amountText(paise, rupee);
  }
  function parseDate(d) {
    var m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? { y: +m[1], mo: +m[2], day: +m[3] } : null;
  }
  function fmtDate(d) {
    var p = parseDate(d); if (!p) return clean(d);
    return String(p.day).padStart(2, '0') + ' ' + MONTHS[p.mo - 1] + ' ' + p.y;
  }
  function fmtDay(d) {
    var p = parseDate(d); if (!p) return clean(d);
    return String(p.day).padStart(2, '0') + ' ' + MONTHS[p.mo - 1];
  }
  function fmtShortYear(d) {
    var p = parseDate(d); if (!p) return clean(d);
    return String(p.day).padStart(2, '0') + ' ' + MONTHS[p.mo - 1] + " '" + String(p.y).slice(2);
  }
  function addDays(d, n) {
    var p = parseDate(d); if (!p) return d;
    var dt = new Date(Date.UTC(p.y, p.mo - 1, p.day + n));
    return dt.toISOString().slice(0, 10);
  }
  function dateRange(from, to) {
    var out = [], d = from, guard = 0;
    while (d && to && d <= to && guard++ < 20000) { out.push(d); d = addDays(d, 1); }
    return out.length ? out : [from || to].filter(Boolean);
  }
  function fmtTime(ts) {
    var dt = new Date(Number(ts || 0));
    if (isNaN(dt) || !ts) return '12:00AM';
    var h = dt.getHours(), ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return String(h).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0') + ap;
  }

  // ---- Embedded TrueType subset: cmap + hmtx parsing for glyph ids/widths.
  function parseFont(bytes) {
    if (!bytes || !bytes.length) return null;
    try {
      var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      var u16 = function (o) { return dv.getUint16(o); };
      var u32 = function (o) { return dv.getUint32(o); };
      var tables = {}, n = u16(4);
      for (var i = 0; i < n; i++) {
        var o = 12 + i * 16;
        tables[String.fromCharCode(b[o], b[o+1], b[o+2], b[o+3])] =
          { off: u32(o + 8), len: u32(o + 12) };
      }
      var units = u16(tables.head.off + 18);
      var numGlyphs = u16(tables.maxp.off + 4);
      var hMetrics = u16(tables.hhea.off + 34);
      var widths = [];
      for (var g = 0; g < numGlyphs; g++) {
        var idx = Math.min(g, hMetrics - 1);
        widths.push(u16(tables.hmtx.off + idx * 4) * 1000 / units);
      }
      var cmapOff = tables.cmap.off, subCount = u16(cmapOff + 2), sub = null;
      for (var s = 0; s < subCount; s++) {
        var so = cmapOff + u32(cmapOff + 4 + s * 8 + 4);
        var fmt = u16(so);
        if (fmt === 12 || fmt === 4) { sub = { off: so, fmt: fmt }; if (fmt === 12) break; }
      }
      if (!sub) return null;
      var glyphOf = {};
      if (sub.fmt === 12) {
        var groups = u32(sub.off + 12);
        for (var gi = 0; gi < groups; gi++) {
          var go = sub.off + 16 + gi * 12;
          var start = u32(go), end = u32(go + 4), first = u32(go + 8);
          for (var cp = start; cp <= end; cp++) glyphOf[cp] = first + (cp - start);
        }
      } else {
        var segCount = u16(sub.off + 6) / 2;
        var endOff = sub.off + 14, startOff = endOff + segCount * 2 + 2;
        var deltaOff = startOff + segCount * 2, rangeOff = deltaOff + segCount * 2;
        for (var si = 0; si < segCount; si++) {
          var e = u16(endOff + si * 2), st = u16(startOff + si * 2);
          var delta = dv.getInt16(deltaOff + si * 2), ro = u16(rangeOff + si * 2);
          for (var c = st; c <= e && c !== 0xFFFF; c++) {
            var gid = 0;
            if (ro === 0) gid = (c + delta) & 0xFFFF;
            else {
              var giOff = rangeOff + si * 2 + ro + (c - st) * 2;
              gid = u16(giOff);
              if (gid) gid = (gid + delta) & 0xFFFF;
            }
            if (gid) glyphOf[c] = gid;
          }
        }
      }
      return { bytes: b, units: units, widths: widths, glyphOf: glyphOf,
        bbox: [dv.getInt16(tables.head.off + 36), dv.getInt16(tables.head.off + 38),
          dv.getInt16(tables.head.off + 40), dv.getInt16(tables.head.off + 42)]
          .map(function (v) { return Math.round(v * 1000 / units); }) };
    } catch (e) { return null; }
  }
  // Devanagari pre-base matra (ि) visually sits before its cluster.
  function displayCodePoints(s) {
    var cps = Array.from(clean(s)).map(function (ch) { return ch.codePointAt(0); });
    for (var i = 0; i < cps.length; i++) {
      if (cps[i] !== 0x093F) continue;
      var j = i - 1;
      while (j >= 1 && cps[j - 1] === 0x094D) j -= 2;
      if (j >= 0 && j < i) { cps.splice(i, 1); cps.splice(j, 0, 0x093F); }
    }
    return cps;
  }

  function makeDoc(fontBytes, brandRight, footerLeft, title) {
    var font = parseFont(fontBytes);
    var pages = [], ops = [], y = 0;
    function col(c) { return c.map(function (v) { return v.toFixed(3); }).join(' '); }
    function rect(x, yTop, w, h, fill, stroke) {
      ops.push(col(fill) + ' rg ' + (stroke ? col(stroke) + ' RG 0.7 w ' : '')
        + x.toFixed(1) + ' ' + (PAGE_H - yTop - h).toFixed(1) + ' '
        + w.toFixed(1) + ' ' + h.toFixed(1) + ' re ' + (stroke ? 'B' : 'f'));
    }
    function hline(x1, yTop, x2, color, w) {
      ops.push(col(color || BORDER) + ' RG ' + (w || 0.7) + ' w '
        + x1.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' m '
        + x2.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' l S');
    }
    function vline(x, yTop, yBottom, color, w) {
      ops.push(col(color || BORDER) + ' RG ' + (w || 0.7) + ' w '
        + x.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' m '
        + x.toFixed(1) + ' ' + (PAGE_H - yBottom).toFixed(1) + ' l S');
    }
    function textWidth(s, size, bold) {
      var str = clean(s), w = 0;
      if (font) {
        displayCodePoints(str).forEach(function (cp) {
          var gid = font.glyphOf[cp] || 0;
          w += (font.widths[gid] || 500) / 1000;
        });
      } else {
        str = str.replace(/₹/g, 'Rs. ');
        for (var i = 0; i < str.length; i++) {
          var c = str[i];
          if ('ilj.,:;|! '.indexOf(c) >= 0) w += 0.28;
          else if ('mwMW@'.indexOf(c) >= 0) w += 0.86;
          else if (c >= '0' && c <= '9') w += 0.556;
          else if (c >= 'A' && c <= 'Z') w += 0.68;
          else w += 0.52;
        }
      }
      return w * size * (bold ? 1.02 : 1);
    }
    function fittedSize(s, preferred, maxW, bold, minimum) {
      var size = preferred;
      while (size > (minimum || 6) && textWidth(s, size, bold) > maxW) size -= 0.25;
      return size;
    }
    function wrap(s, size, maxW, bold) {
      var words = clean(s).split(' ').filter(Boolean);
      // "Rs. 3,220.33" ek token: amount kabhi do line me na toote.
      for (var wi = words.length - 2; wi >= 0; wi--) {
        if (/^(Rs\.|₹|-Rs\.|\+Rs\.)$/.test(words[wi])) {
          words.splice(wi, 2, words[wi] + ' ' + words[wi + 1]);
        }
      }
      if (!words.length) return [''];
      var lines = [], line = '';
      words.forEach(function (word) {
        var cand = line ? line + ' ' + word : word;
        if (textWidth(cand, size, bold) <= maxW) { line = cand; return; }
        if (line) lines.push(line);
        while (textWidth(word, size, bold) > maxW && Array.from(word).length > 1) {
          var chars = Array.from(word), cut = chars.length - 1;
          while (cut > 1 && textWidth(chars.slice(0, cut).join(''), size, bold) > maxW) cut--;
          lines.push(chars.slice(0, cut).join(''));
          word = chars.slice(cut).join('');
        }
        line = word;
      });
      if (line) lines.push(line);
      return lines;
    }
    function text(x, yTop, s, size, opts) {
      opts = opts || {};
      var str = clean(s);
      if (!font) str = str.replace(/₹/g, 'Rs. ');
      var tx = x;
      if (opts.align === 'right') tx = x - textWidth(str, size, opts.bold);
      else if (opts.align === 'center') tx = x - textWidth(str, size, opts.bold) / 2;
      var color = col(opts.color || INK);
      if (font) {
        var hex = displayCodePoints(str).map(function (cp) {
          return (font.glyphOf[cp] || 0).toString(16).padStart(4, '0');
        }).join('');
        ops.push('BT /F1 ' + size + ' Tf ' + color + ' rg '
          + (opts.bold ? '2 Tr 0.35 w ' + color + ' RG ' : '0 Tr ')
          + tx.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1)
          + ' Td <' + hex + '> Tj ET');
      } else {
        ops.push('BT /' + (opts.bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + color + ' rg '
          + tx.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1)
          + ' Td (' + escPdf(str) + ') Tj ET');
      }
    }
    function headerFooter(name) {
      rect(0, 0, PAGE_W, 48, BLUE);
      // White circle + orange rupee: SabkaSplit mark, no copied logo.
      var cx = M + 15, cy = PAGE_H - 24, r = 15, k = 8.28;
      ops.push('1 1 1 rg ' + (cx - r) + ' ' + cy + ' m '
        + (cx - r) + ' ' + (cy + k) + ' ' + (cx - k) + ' ' + (cy + r) + ' ' + cx + ' ' + (cy + r) + ' c '
        + (cx + k) + ' ' + (cy + r) + ' ' + (cx + r) + ' ' + (cy + k) + ' ' + (cx + r) + ' ' + cy + ' c '
        + (cx + r) + ' ' + (cy - k) + ' ' + (cx + k) + ' ' + (cy - r) + ' ' + cx + ' ' + (cy - r) + ' c '
        + (cx - k) + ' ' + (cy - r) + ' ' + (cx - r) + ' ' + (cy - k) + ' ' + (cx - r) + ' ' + cy + ' c f');
      text(M + 15, 30, '₹', 15, { bold: true, color: ORANGE, align: 'center' });
      var nameSize = fittedSize(name, 13, 300, false, 8);
      text(M + 40, 30, name, nameSize, { color: [1, 1, 1] });
      text(PAGE_W - M, 31, brandRight, 15, { bold: true, color: [1, 1, 1], align: 'right' });
      rect(0, PAGE_H - 34, PAGE_W, 34, BLUE);
      text(M, PAGE_H - 13, footerLeft, 9.5, { color: [1, 1, 1] });
      text(PAGE_W - M, PAGE_H - 13, 'Split bills, not friendships', 9,
        { color: [0.82, 0.90, 1], align: 'right' });
    }
    function newPage(name) {
      if (ops.length) pages.push(ops.join('\n'));
      ops = [];
      headerFooter(name);
      y = 48;
    }
    var BOTTOM = PAGE_H - 52;
    function ensure(space, name, tableHeader) {
      if (y + space <= BOTTOM) return false;
      newPage(name);
      y = 64;
      if (tableHeader) tableHeader();
      return true;
    }
    // Table: columns [{w,label,align,bg}], rows of cells
    // cell: {lines:[{text,size,bold,color}], align, bg}
    function drawTableHeader(cols) {
      var h = 34, x = M;
      cols.forEach(function (c) {
        rect(x, y, c.w, h, HEAD_BG, BORDER);
        var size = fittedSize(c.label, 10.5, c.w - 14, true, 7);
        text(c.align === 'right' ? x + c.w - 8 : x + 8, y + 22, c.label, size,
          { bold: true, align: c.align === 'right' ? 'right' : 'left' });
        x += c.w;
      });
      y += h;
    }
    function cellLines(cell, colW) {
      var out = [];
      (cell.lines || []).forEach(function (l) {
        // Sirf amount wali line: todne ke bajaye font shrink, ek line.
        if (/^[-+]?(Rs\.|₹) [\d,]+\.\d{2}( Cr| Dr)?$/.test(clean(l.text))) {
          out.push({ text: clean(l.text),
            size: fittedSize(l.text, l.size || 10.5, colW - 14, l.bold, 5.5),
            bold: l.bold, color: l.color });
          return;
        }
        wrap(l.text, l.size || 10.5, colW - 16, l.bold).forEach(function (w) {
          out.push({ text: w, size: l.size || 10.5, bold: l.bold, color: l.color });
        });
      });
      return out.length ? out : [{ text: '', size: 10.5 }];
    }
    function drawRow(cols, cells, name, tableHeader, minH) {
      var prepared = cols.map(function (c, i) { return cellLines(cells[i] || {}, c.w); });
      var maxLines = Math.max.apply(null, prepared.map(function (l) { return l.length; }));
      var offset = 0;
      while (offset < maxLines) {
        var avail = BOTTOM - y;
        var fitLines = Math.max(1, Math.floor((avail - 14) / 15));
        if (avail < 40) { ensure(10000, name, tableHeader); continue; }
        var take = Math.min(maxLines - offset, fitLines);
        var h = Math.max(minH || 48, take * 15 + 16);
        if (h > avail && offset === 0 && maxLines <= fitLines) {
          ensure(10000, name, tableHeader); continue;
        }
        var x = M;
        cols.forEach(function (c, i) {
          var cell = cells[i] || {};
          rect(x, y, c.w, h, cell.bg || c.bg || [1, 1, 1], BORDER);
          prepared[i].slice(offset, offset + take).forEach(function (l, li) {
            var align = cell.align || c.align;
            text(align === 'right' ? x + c.w - 8 : x + 8, y + 21 + li * 15, l.text,
              fittedSize(l.text, l.size, c.w - 14, l.bold, 6),
              { bold: l.bold, color: l.color, align: align === 'right' ? 'right' : 'left' });
          });
          x += c.w;
        });
        y += h;
        offset += take;
        if (offset < maxLines) ensure(10000, name, tableHeader);
      }
    }
    function finish(generatedAt) {
      var gen = generatedAt && typeof generatedAt.getTime === 'function'
        ? generatedAt : new Date();
      var genText = 'Report Generated : ' + fmtTime(gen.getTime()) + ' | '
        + String(gen.getDate()).padStart(2, '0') + ' ' + MONTHS[gen.getMonth()]
        + " '" + String(gen.getFullYear()).slice(2);
      ensure(30, '', null);
      y += 16;
      text(M, y, genText, 9.5, { color: MUTED });
      pages.push(ops.join('\n'));
      return assemble(pages, title, font, col, MUTED);
    }
    return { text: text, rect: rect, hline: hline, wrap: wrap, textWidth: textWidth,
      fittedSize: fittedSize, newPage: newPage, ensure: ensure,
      drawTableHeader: drawTableHeader, drawRow: drawRow, finish: finish,
      get y() { return y; }, set y(v) { y = v; },
      money: function (p) { return amountText(p, !!font); },
      signed: function (p) { return signedText(p, !!font); } };
  }

  function assemble(pages, title, font, col, muted) {
    var objects = [];
    function add(body) { objects.push(body); return objects.length; }
    function bytesOf(s) {
      var b = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF;
      return b;
    }
    var fontIds;
    if (font) {
      var used = Object.keys(font.glyphOf).map(function (cp) {
        return { cp: +cp, gid: font.glyphOf[cp] };
      }).sort(function (a, b) { return a.gid - b.gid; });
      var widths = used.map(function (u) {
        return u.gid + ' [' + Math.round(font.widths[u.gid] || 500) + ']';
      }).join(' ');
      var cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'
        + '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'
        + '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n'
        + '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for (var ci = 0; ci < used.length; ci += 100) {
        var chunk = used.slice(ci, ci + 100);
        cmap += chunk.length + ' beginbfchar\n' + chunk.map(function (u) {
          return '<' + u.gid.toString(16).padStart(4, '0') + '> <'
            + u.cp.toString(16).padStart(4, '0') + '>';
        }).join('\n') + '\nendbfchar\n';
      }
      cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
      var fontFileId = objects.length + 1;
      var descriptorId = fontFileId + 1, cidFontId = descriptorId + 1;
      var toUnicodeId = cidFontId + 1, type0Id = toUnicodeId + 1;
      add({ stream: font.bytes, dict: '<< /Length ' + font.bytes.length
        + ' /Length1 ' + font.bytes.length + ' >>' });
      add('<< /Type /FontDescriptor /FontName /NotoSans /Flags 4 /FontBBox ['
        + font.bbox.join(' ') + '] /Ascent 1069 /Descent -293 /CapHeight 714'
        + ' /StemV 80 /FontFile2 ' + fontFileId + ' 0 R >>');
      add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoSans'
        + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>'
        + ' /FontDescriptor ' + descriptorId + ' 0 R /DW 500 /W [' + widths + '] >>');
      add({ stream: bytesOf(cmap), dict: '<< /Length ' + cmap.length + ' >>' });
      add('<< /Type /Font /Subtype /Type0 /BaseFont /NotoSans /Encoding /Identity-H'
        + ' /DescendantFonts [' + cidFontId + ' 0 R] /ToUnicode ' + toUnicodeId + ' 0 R >>');
      fontIds = { F1: type0Id, F2: type0Id };
    } else {
      fontIds = {
        F1: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
        F2: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
      };
    }
    var contentIds = pages.map(function (content, i) {
      var label = 'Page ' + (i + 1) + ' of ' + pages.length;
      var footer;
      if (font) {
        var hex = displayCodePoints(label).map(function (cp) {
          return (font.glyphOf[cp] || 0).toString(16).padStart(4, '0');
        }).join('');
        footer = 'BT /F1 8 Tf ' + col(muted) + ' rg '
          + (PAGE_W - M - label.length * 4.4).toFixed(1) + ' 42 Td <' + hex + '> Tj ET';
      } else {
        footer = 'BT /F1 8 Tf ' + col(muted) + ' rg '
          + (PAGE_W - M - label.length * 4.4).toFixed(1) + ' 42 Td (' + label + ') Tj ET';
      }
      var stream = content + '\n' + footer;
      return add({ stream: bytesOf(stream), dict: '<< /Length ' + stream.length + ' >>' });
    });
    var pagesId = objects.length + pages.length + 1;
    var pageIds = pages.map(function (_, i) {
      return add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 '
        + PAGE_W + ' ' + PAGE_H + '] /Resources << /Font << /F1 ' + fontIds.F1
        + ' 0 R /F2 ' + fontIds.F2 + ' 0 R >> >> /Contents ' + contentIds[i] + ' 0 R >>');
    });
    add('<< /Type /Pages /Kids [' + pageIds.map(function (id) { return id + ' 0 R'; }).join(' ')
      + '] /Count ' + pages.length + ' >>');
    var infoId = add('<< /Title (' + escPdf(title) + ') /Creator (SabkaSplit) >>');
    var catalogId = add('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');

    var chunks = [], length = 0, offsets = [0];
    function push(b) { chunks.push(b); length += b.length; }
    push(bytesOf('%PDF-1.4\n'));
    objects.forEach(function (body, i) {
      offsets.push(length);
      push(bytesOf((i + 1) + ' 0 obj\n'));
      if (typeof body === 'string') push(bytesOf(body));
      else {
        push(bytesOf(body.dict + '\nstream\n'));
        push(body.stream);
        push(bytesOf('\nendstream'));
      }
      push(bytesOf('\nendobj\n'));
    });
    var xref = length;
    var tail = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    for (var i = 1; i <= objects.length; i++) {
      tail += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    tail += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId
      + ' 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    push(bytesOf(tail));
    var out = new Uint8Array(length), pos = 0;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }

  function summaryBox(doc, cols, operators) {
    // cols: [{label, amount, color, lines:[{text,color}]}] 3 columns, - and =
    var x0 = M, w = TABLE_W, colX = [x0 + 28, x0 + 170, x0 + 314];
    var maxLines = Math.max.apply(null, cols.map(function (c) { return c.lines.length; }));
    var h = 96 + Math.max(0, maxLines - 2) * 16;
    doc.rect(x0, doc.y, w, h, [1, 1, 1], BORDER);
    cols.forEach(function (c, i) {
      doc.text(colX[i], doc.y + 28, c.label, 11, {});
      var amtSize = doc.fittedSize(c.amount, 13, i === 2 ? 190 : 128, true, 7);
      doc.text(colX[i], doc.y + 52, c.amount, amtSize, { bold: true, color: c.color });
      c.lines.forEach(function (l, li) {
        var size = doc.fittedSize(l.text, 10, i === 2 ? 222 : 132, false, 6.5);
        doc.text(colX[i], doc.y + 72 + li * 16, l.text, size, { color: l.color || INK });
      });
    });
    if (operators !== false) {
      doc.text(colX[1] - 28, doc.y + 28, '-', 12, {});
      doc.text(colX[2] - 28, doc.y + 28, '=', 12, {});
    }
    doc.y += h + 12;
  }
  function statementHead(doc, name, heading, from, to) {
    doc.newPage(name);
    doc.y = 88;
    doc.text(PAGE_W / 2, doc.y, heading, 17, { bold: true, align: 'center' });
    doc.y += 24;
    doc.text(PAGE_W / 2, doc.y,
      fmtDate(from) + ' - ' + fmtDate(to) + ' (Date Range)', 13, { align: 'center' });
    doc.y += 26;
  }

  // ---- Cashbook: exact reference columns/rows/info. Total Balance = cash
  // in hand (online alag summary me), Daily Balance absolute + colour.
  function buildCashbookPdfBytes(data) {
    var book = data.book || {}, report = data.report || {};
    var name = clean(book.name) || 'Cash book';
    var doc = makeDoc(data.fontBytes, 'SabkaSplit Cashbook',
      'SabkaSplit Cashbook', 'Cashbook Statement - ' + name);
    var entries = (report.entries || []).slice();
    var byDate = {};
    entries.forEach(function (e) {
      (byDate[e.entry_date] = byDate[e.entry_date] || []).push(e);
    });
    Object.values(byDate).forEach(function (list) {
      list.sort(function (a, b) { return (b.created_at || 0) - (a.created_at || 0); });
    });
    var dayInfo = {};
    (report.days || []).forEach(function (d) { dayInfo[d.date] = d; });
    var dates = dateRange(report.from, report.to);
    var openingCash = Number(report.opening_cash_paise
      ?? report.opening_balance_paise ?? 0);
    var closingCash = Number(report.cash_in_hand_paise
      ?? (openingCash + Number(report.cash_in_paise || 0)
        - Number(report.cash_out_paise || 0)));
    var net = Number(report.total_in_paise || 0) - Number(report.total_out_paise || 0);

    statementHead(doc, name, 'Cashbook Statement', report.from, report.to);
    summaryBox(doc, [
      { label: 'Total IN (+)', amount: doc.money(report.total_in_paise), color: GREEN,
        lines: [{ text: 'Cash : ' + doc.money(report.cash_in_paise) },
          { text: 'Online : ' + doc.money(report.online_in_paise) }] },
      { label: 'Total OUT (-)', amount: doc.money(report.total_out_paise), color: RED,
        lines: [{ text: 'Cash : ' + doc.money(report.cash_out_paise) },
          { text: 'Online : ' + doc.money(report.online_out_paise) }] },
      { label: 'Net Balance',
        amount: doc.money(net) + (net < 0 ? ' Dr' : ' Cr'),
        color: net < 0 ? RED : GREEN,
        lines: [
          { text: 'Total balance on ' + fmtShortYear(addDays(report.from, -1))
            + ': ' + doc.signed(openingCash), color: GREEN },
          { text: 'Total balance on ' + fmtShortYear(report.to)
            + ': ' + doc.signed(closingCash), color: GREEN }] },
    ]);
    var cols = [
      { w: 96, label: 'Date' },
      { w: 110, label: 'Total IN', align: 'right', bg: IN_BG },
      { w: 110, label: 'Total OUT', align: 'right', bg: OUT_BG },
      { w: 110, label: 'Daily Balance', align: 'right' },
      { w: 117, label: 'Total Balance', align: 'right' },
    ];
    var header = function () { doc.drawTableHeader(cols); };
    header();
    var runningCash = openingCash;
    dates.forEach(function (date) {
      var dayEntries = byDate[date] || [];
      var info = dayInfo[date] || {};
      var tin = info.total_in_paise ?? dayEntries.filter(function (e) { return e.type === 'in'; })
        .reduce(function (s, e) { return s + e.amount_paise; }, 0);
      var tout = info.total_out_paise ?? dayEntries.filter(function (e) { return e.type === 'out'; })
        .reduce(function (s, e) { return s + e.amount_paise; }, 0);
      var cashNet = (info.cash_in_paise ?? dayEntries.filter(function (e) {
          return e.type === 'in' && e.mode !== 'online'; })
          .reduce(function (s, e) { return s + e.amount_paise; }, 0))
        - (info.cash_out_paise ?? dayEntries.filter(function (e) {
          return e.type === 'out' && e.mode !== 'online'; })
          .reduce(function (s, e) { return s + e.amount_paise; }, 0));
      runningCash += cashNet;
      var daily = tin - tout;
      doc.ensure(dayEntries.length ? 100 : 52, name, header);
      doc.drawRow(cols, [
        { bg: GROUP_BG, lines: [
          { text: fmtDay(date), size: 11 },
          { text: dayEntries.length + (dayEntries.length === 1 ? ' Entry' : ' Entries'),
            size: 8.5, color: MUTED }] },
        { bg: IN_BG, lines: [{ text: doc.money(tin), size: 11 }] },
        { bg: OUT_BG, lines: [{ text: doc.money(tout), size: 11 }] },
        { bg: GROUP_BG, lines: [{ text: doc.money(daily), size: 11,
          color: daily < 0 ? RED : daily > 0 ? GREEN : INK }] },
        { bg: GROUP_BG, lines: [{ text: doc.signed(runningCash), size: 11,
          color: runningCash < 0 ? RED : GREEN }] },
      ], name, header, 48);
      dayEntries.forEach(function (e) {
        var first = [{ text: fmtTime(e.created_at), size: 11 }];
        var note = clean(e.note) || (e.type === 'in' ? 'Cash in' : 'Cash out');
        first.push({ text: note, size: 8.5, color: MUTED });
        if (e.mode === 'online') {
          first.push({ text: 'ONLINE', size: 8, bold: true, color: BLUE });
        }
        doc.drawRow(cols, [
          { lines: first },
          { bg: IN_BG, lines: [{ text: e.type === 'in' ? doc.money(e.amount_paise) : '', size: 11 }] },
          { bg: OUT_BG, lines: [{ text: e.type === 'out' ? doc.money(e.amount_paise) : '', size: 11 }] },
          { lines: [{ text: '' }] },
          { lines: [{ text: '' }] },
        ], name, header, 48);
      });
    });
    doc.ensure(46, name, header);
    doc.drawRow(cols, [
      { bg: GRAND_BG, lines: [{ text: 'Grand Total', size: 11 }] },
      { bg: GRAND_BG, lines: [{ text: doc.money(report.total_in_paise), size: 11 }] },
      { bg: GRAND_BG, lines: [{ text: doc.money(report.total_out_paise), size: 11 }] },
      { bg: GRAND_BG, lines: [{ text: '' }] },
      { bg: GRAND_BG, lines: [{ text: doc.signed(closingCash).replace(/₹|Rs\. /, ''), size: 11 }] },
    ], name, header, 38);
    return doc.finish(data.generatedAt);
  }

  // ---- Split: same statement pattern, split fields clearly.
  function buildListPdfBytes(data) {
    var list = data.list || {}, name = clean(list.name) || 'List';
    var members = data.members || [], me = data.me || {};
    var nameOf = function (id) {
      var m = members.find(function (x) { return x.id === id; });
      return m ? clean(m.name) : '?';
    };
    var entries = (data.entries || []).slice().sort(function (a, b) {
      return String(a.entry_date).localeCompare(String(b.entry_date))
        || (b.created_at || 0) - (a.created_at || 0);
    });
    var settlements = (data.settlements || []).slice().sort(function (a, b) {
      return (a.created_at || 0) - (b.created_at || 0);
    });
    var datesAll = entries.map(function (e) { return e.entry_date; })
      .concat(settlements.map(function (s) {
        return new Date(s.created_at || Date.now()).toISOString().slice(0, 10);
      })).filter(Boolean).sort();
    var from = datesAll[0] || new Date().toISOString().slice(0, 10);
    var to = datesAll[datesAll.length - 1] || from;
    var sumType = function (t) {
      return entries.filter(function (e) { return e.type === t; })
        .reduce(function (s, e) { return s + e.amount_paise; }, 0);
    };
    var totalExpense = sumType('expense');
    var settled = settlements.filter(function (s) { return s.status === 'confirmed'; })
      .reduce(function (s, x) { return s + x.amount_paise; }, 0);
    var disputed = settlements.filter(function (s) { return s.status === 'disputed'; })
      .reduce(function (s, x) { return s + x.amount_paise; }, 0);
    var balances = (data.balances || []).slice()
      .sort(function (a, b) { return b.net_paise - a.net_paise; });
    var outstanding = balances.filter(function (b) { return b.net_paise > 0; })
      .reduce(function (s, b) { return s + b.net_paise; }, 0);
    var doc = makeDoc(data.fontBytes, 'SabkaSplit Split',
      'SabkaSplit Split', 'Split Statement - ' + name);
    statementHead(doc, name, 'Split Statement', from, to);
    summaryBox(doc, [
      { label: 'Total Expense', amount: doc.money(totalExpense), color: GREEN,
        lines: [{ text: 'Expense : ' + doc.money(totalExpense) },
          { text: 'Income : ' + doc.money(sumType('income')) },
          { text: 'Transfer : ' + doc.money(sumType('transfer')) }] },
      { label: 'Settled', amount: doc.money(settled), color: RED,
        lines: [{ text: 'Settled : ' + doc.money(settled) },
          { text: 'Objection : ' + doc.money(disputed) },
          { text: entries.length + (entries.length === 1 ? ' Entry' : ' Entries')
            + ' · ' + members.length + (members.length === 1 ? ' Member' : ' Members') }] },
      { label: 'Outstanding', amount: doc.money(outstanding),
        color: outstanding ? RED : GREEN,
        lines: balances.length ? balances.map(function (b) {
          return { text: nameOf(b.member_id) + (b.member_id === me.id ? ' (you)' : '')
            + ': ' + doc.signed(b.net_paise),
            color: b.net_paise < 0 ? RED : b.net_paise > 0 ? GREEN : INK };
        }) : [{ text: 'All settled', color: GREEN }] },
    ], false);
    var cols = [
      { w: 82, label: 'Date' },
      { w: 150, label: 'Description' },
      { w: 92, label: 'Paid by' },
      { w: 127, label: 'Split among' },
      { w: 92, label: 'Amount', align: 'right', bg: IN_BG },
    ];
    var header = function () { doc.drawTableHeader(cols); };
    header();
    var byDate = {};
    entries.forEach(function (e) { (byDate[e.entry_date] = byDate[e.entry_date] || []).push(e); });
    if (!entries.length) {
      doc.drawRow(cols, [
        { lines: [{ text: fmtDay(from), size: 11 },
          { text: '0 Entries', size: 8.5, color: MUTED }] },
        { lines: [{ text: 'No entries yet', size: 10.5, color: MUTED }] },
        { lines: [{ text: '' }] }, { lines: [{ text: '' }] },
        { bg: IN_BG, lines: [{ text: doc.money(0), size: 11 }] },
      ], name, header, 48);
    }
    (entries.length ? dateRange(from, to) : []).forEach(function (date) {
      var dayEntries = byDate[date] || [];
      if (!dayEntries.length && entries.length) {
        // Empty days sirf tab jab range chhoti ho; lambi range me sirf entry days.
        if ((new Date(to) - new Date(from)) / 86400000 > 366) return;
      }
      var dayTotal = dayEntries.filter(function (e) { return e.type === 'expense'; })
        .reduce(function (s, e) { return s + e.amount_paise; }, 0);
      doc.ensure(dayEntries.length ? 100 : 52, name, header);
      doc.drawRow(cols, [
        { bg: GROUP_BG, lines: [{ text: fmtDay(date), size: 11 },
          { text: dayEntries.length + (dayEntries.length === 1 ? ' Entry' : ' Entries'),
            size: 8.5, color: MUTED }] },
        { bg: GROUP_BG, lines: [{ text: 'Day total', size: 10.5, color: MUTED }] },
        { bg: GROUP_BG, lines: [{ text: '' }] },
        { bg: GROUP_BG, lines: [{ text: '' }] },
        { bg: IN_BG, lines: [{ text: doc.money(dayTotal), size: 11 }] },
      ], name, header, 48);
      dayEntries.forEach(function (e) {
        var cat = (data.categoryLabels || {})[e.category] || e.category || 'Other';
        var participants = (e.splits || []).map(function (s) {
          return nameOf(s.member_id) + ' ' + doc.money(s.amount_paise);
        }).join('; ');
        doc.drawRow(cols, [
          { lines: [{ text: fmtTime(e.created_at), size: 11 }] },
          { lines: [{ text: clean(e.description) || 'Entry', size: 10.5 },
            { text: 'Category: ' + cat + ' · Type: ' + e.type,
              size: 8.5, color: MUTED }] },
          { lines: [{ text: nameOf(e.payer_id), size: 10.5 }] },
          { lines: [{ text: participants || '-', size: 9.5 }] },
          { bg: IN_BG, lines: [{ text: doc.money(e.amount_paise), size: 11 }] },
        ], name, header, 48);
      });
    });
    doc.ensure(46, name, header);
    doc.drawRow(cols, [
      { bg: GRAND_BG, lines: [{ text: 'Grand Total', size: 11 }] },
      { bg: GRAND_BG, lines: [{ text: 'Total Expense', size: 10.5, color: MUTED }] },
      { bg: GRAND_BG, lines: [{ text: '' }] },
      { bg: GRAND_BG, lines: [{ text: '' }] },
      { bg: GRAND_BG, lines: [{ text: doc.money(totalExpense), size: 11 }] },
    ], name, header, 38);
    if (settlements.length) {
      doc.ensure(90, name, header);
      doc.y += 14;
      doc.text(M, doc.y, 'Settlements', 13, { bold: true });
      doc.y += 12;
      header();
      settlements.forEach(function (s) {
        var d = new Date(s.created_at || Date.now()).toISOString().slice(0, 10);
        doc.drawRow(cols, [
          { lines: [{ text: fmtDay(d), size: 11 },
            { text: fmtTime(s.created_at), size: 8.5, color: MUTED }] },
          { lines: [{ text: nameOf(s.from_id) + ' -> ' + nameOf(s.to_id), size: 10.5 },
            { text: 'Status: ' + s.status, size: 8.5, color: MUTED }] },
          { lines: [{ text: nameOf(s.from_id), size: 10.5 }] },
          { lines: [{ text: nameOf(s.to_id), size: 10.5 }] },
          { bg: OUT_BG, lines: [{ text: doc.money(s.amount_paise), size: 11 }] },
        ], name, header, 48);
      });
    }
    return doc.finish(data.generatedAt);
  }

  function stamp(d) {
    var p = parseDate(d);
    return p ? String(p.day).padStart(2, '0') + '.' + String(p.mo).padStart(2, '0')
      + '.' + p.y : '';
  }
  function cashbookPdfFilename(bookName, from, to) {
    if (from && to && typeof from === 'string') {
      return 'Cashbook-Detailed-' + stamp(from) + '-' + stamp(to) + '.pdf';
    }
    var d = (from && typeof from.getTime === 'function') ? from : new Date();
    var iso = d.toISOString().slice(0, 10);
    return 'Cashbook-Detailed-' + stamp(iso) + '-' + stamp(iso) + '.pdf';
  }
  function pdfFilename(listName, from, to) {
    if (from && to && typeof from === 'string') {
      return 'Split-Detailed-' + stamp(from) + '-' + stamp(to) + '.pdf';
    }
    var d = (from && typeof from.getTime === 'function') ? from : new Date();
    var iso = d.toISOString().slice(0, 10);
    return 'Split-Detailed-' + stamp(iso) + '-' + stamp(iso) + '.pdf';
  }
  var api = { buildListPdfBytes: buildListPdfBytes, pdfFilename: pdfFilename,
    buildCashbookPdfBytes: buildCashbookPdfBytes,
    cashbookPdfFilename: cashbookPdfFilename, _clean: clean };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TKPDF = api;
})(typeof window !== 'undefined' ? window : globalThis);
