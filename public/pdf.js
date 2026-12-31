// SabkaSplit PDF report — hand-rolled, dependency-free PDF writer.
// Lazy-loaded only when the user taps "PDF report", so the app shell stays
// light. Runs fully on-device; no list data leaves the phone to make it.
// Standard Helvetica has no rupee glyph, so amounts print as "Rs. 1,120"
// (clean and extractable) instead of a broken box.
(function (global) {
  'use strict';

  var PAGE_W = 595.28, PAGE_H = 841.89, M = 36; // A4, points
  var BRAND = [0.09, 0.41, 0.76], BRAND_DARK = [0.06, 0.30, 0.61]; // trust blue #1769C2 / #0F4C9C
  var INK = [0.06, 0.16, 0.26], MUTED = [0.32, 0.40, 0.48];
  var GREEN = [0.082, 0.502, 0.239], RED = [0.863, 0.149, 0.149], GREY = MUTED;
  var LINE = [0.85, 0.90, 0.95], SOFT = [0.90, 0.94, 0.99], CREAM = [0.965, 0.976, 0.992];

  // WinAnsi-safe text: keep printable Latin-1, map common punctuation,
  // drop emoji/other scripts rather than printing garbage.
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/₹/g, 'Rs. ')
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-').replace(/…/g, '...')
      .replace(/−/g, '-').replace(/·/g, '-').replace(/→/g, '->')
      .replace(/✓/g, '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
      .replace(/\s+/g, ' ').trim();
  }
  function escPdf(s) {
    return clean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  // Rough Helvetica width (avg ~0.52em) — enough for truncation/alignment.
  function textWidth(s, size, bold) {
    var w = 0;
    var str = clean(s);
    for (var i = 0; i < str.length; i++) {
      var c = str[i];
      if ('ilj.,:;|! '.indexOf(c) >= 0) w += 0.28;
      else if ('mwMW@'.indexOf(c) >= 0) w += 0.86;
      else if (c >= '0' && c <= '9') w += 0.556;
      else if (c >= 'A' && c <= 'Z') w += 0.68;
      else w += 0.52;
    }
    return w * size * (bold ? 1.04 : 1);
  }
  function fit(s, size, maxW, bold) {
    var str = clean(s);
    if (textWidth(str, size, bold) <= maxW) return str;
    while (str.length > 1 && textWidth(str + '...', size, bold) > maxW) str = str.slice(0, -1);
    return str.trim() + '...';
  }
  function money(paise) {
    var abs = Math.abs(paise) / 100;
    var s = abs.toLocaleString('en-IN', {
      minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2,
    });
    return 'Rs. ' + s;
  }
  function moneySigned(paise) { return (paise < 0 ? '-' : '') + money(paise); }
  function fmtDate(d) {
    var dt = new Date(d + 'T00:00:00');
    if (isNaN(dt)) return clean(d);
    return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // data: {list:{name}, me:{id,name}, members:[{id,name}],
  //        balances:[{member_id,net_paise}], payments:[{from_id,to_id,amount_paise}],
  //        settlements:[{from_id,to_id,amount_paise,status,marked_by_id,active_objections}],
  //        entries:[{entry_date,description,category,type,payer_id,amount_paise,splits:[{member_id,amount_paise}]}],
  //        summary:{total_spent_paise,spent_by_me_paise,my_net_paise,entry_count},
  //        categoryLabels:{key:label}, generatedAt: Date}
  function buildListPdfBytes(data) {
    var me = data.me || {};
    var members = data.members || [];
    var nameOf = function (id) {
      var m = members.find(function (x) { return x.id === id; });
      return m ? m.name : '?';
    };
    var entries = (data.entries || []).slice().sort(function (a, b) {
      return String(a.entry_date).localeCompare(String(b.entry_date));
    });
    // Totals recomputed from entries so the report always reconciles.
    var totalSpent = entries.filter(function (e) { return e.type === 'expense'; })
      .reduce(function (s, e) { return s + e.amount_paise; }, 0);
    var spentByMe = entries.filter(function (e) { return e.type === 'expense' && e.payer_id === me.id; })
      .reduce(function (s, e) { return s + e.amount_paise; }, 0);
    var balances = data.balances || [];
    var myNet = (balances.find(function (b) { return b.member_id === me.id; }) || {}).net_paise || 0;
    var payments = data.payments || [];
    var settlements = (data.settlements || []).filter(function (s) {
      return ['confirmed', 'disputed', 'cancelled'].includes(s.status);
    });
    var gen = data.generatedAt instanceof Date ? data.generatedAt : new Date();
    var genText = gen.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      + ', ' + gen.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    var catLabel = function (k) { return (data.categoryLabels || {})[k] || k || 'Other'; };

    var pages = [];
    var ops = [];
    var y = 0;
    function col(c) { return c.map(function (v) { return v.toFixed(3); }).join(' '); }
    function rect(x, yTop, w, h, fill) {
      ops.push(col(fill) + ' rg ' + x.toFixed(1) + ' ' + (PAGE_H - yTop - h).toFixed(1)
        + ' ' + w.toFixed(1) + ' ' + h.toFixed(1) + ' re f');
    }
    function line(x1, yTop, x2) {
      ops.push(col(LINE) + ' RG 0.7 w ' + x1.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1)
        + ' m ' + x2.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' l S');
    }
    function text(x, yTop, s, size, opts) {
      opts = opts || {};
      var str = opts.noFit ? clean(s) : fit(s, size, opts.maxW || 10000, opts.bold);
      var tx = x;
      if (opts.align === 'right') tx = x - textWidth(str, size, opts.bold);
      else if (opts.align === 'center') tx = x - textWidth(str, size, opts.bold) / 2;
      ops.push('BT /' + (opts.bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + col(opts.color || INK)
        + ' rg ' + tx.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' Td (' + escPdf(str) + ') Tj ET');
      return str;
    }
    function fittedSize(s, preferred, maxW, bold, minimum) {
      var size = preferred;
      while (size > (minimum || 6.5) && textWidth(s, size, bold) > maxW) size -= 0.25;
      return size;
    }
    function wrapLines(s, size, maxW, bold) {
      var words = clean(s).split(' ').filter(Boolean);
      if (!words.length) return [''];
      var lines = [], line = '';
      words.forEach(function (word) {
        var candidate = line ? line + ' ' + word : word;
        if (textWidth(candidate, size, bold) <= maxW) { line = candidate; return; }
        if (line) lines.push(line);
        while (textWidth(word, size, bold) > maxW && word.length > 1) {
          var cut = word.length - 1;
          while (cut > 1 && textWidth(word.slice(0, cut), size, bold) > maxW) cut--;
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        line = word;
      });
      if (line) lines.push(line);
      return lines;
    }
    function drawWrapped(x, yTop, s, size, maxW, opts) {
      opts = opts || {};
      var lines = wrapLines(s, size, maxW, opts.bold);
      lines.forEach(function (line, i) {
        text(x, yTop + i * (opts.lineHeight || size * 1.25), line, size,
          Object.assign({}, opts, { noFit: true }));
      });
      return lines.length;
    }
    function newPage(first) {
      if (ops.length) pages.push(ops.join('\n'));
      ops = [];
      if (first) {
        // Orange header band with logo mark + app name.
        rect(0, 0, PAGE_W, 86, BRAND);
        rect(M, 20, 44, 44, [1, 1, 1]);
        text(M + 22, 50, 'Rs', 19, { bold: true, color: BRAND_DARK, align: 'center' });
        text(M + 58, 40, 'SabkaSplit', 21, { bold: true, color: [1, 1, 1] });
        text(M + 58, 58, 'Split expenses, settle by UPI', 10.5, { color: [0.82, 0.94, 0.91] });
        text(PAGE_W - M, 40, 'Expense report', 12, { bold: true, color: [1, 1, 1], align: 'right' });
        text(PAGE_W - M, 58, genText, 9.5, { color: [0.82, 0.94, 0.91], align: 'right' });
        y = 116;
        y += (drawWrapped(M, y, clean(data.list && data.list.name) || 'List', 19,
          PAGE_W - 2 * M, { bold: true, lineHeight: 23 }) - 1) * 23 + 18;
        y += drawWrapped(M, y, members.length + (members.length === 1 ? ' person' : ' people') + ': '
          + members.map(function (m) { return clean(m.name); }).join(', '),
          10, PAGE_W - 2 * M, { color: MUTED, lineHeight: 13 }) * 13 + 3;
      } else {
        rect(0, 0, PAGE_W, 34, BRAND);
        text(M, 22, 'SabkaSplit - ' + (clean(data.list && data.list.name) || 'List'),
          11, { bold: true, color: [1, 1, 1], maxW: PAGE_W - 2 * M - 90 });
        text(PAGE_W - M, 22, genText, 8.5, { color: [0.82, 0.94, 0.91], align: 'right' });
        y = 58;
      }
    }
    function ensure(space) { if (y + space > PAGE_H - 48) newPage(false); }
    function heading(s) {
      ensure(34);
      y += 10;
      text(M, y, s, 12.5, { bold: true, color: BRAND_DARK });
      y += 6; line(M, y, PAGE_W - M); y += 16;
    }
    function balColor(net) { return net > 0 ? GREEN : net < 0 ? RED : GREY; }
    function balWord(net, who) {
      if (net === 0) return 'Settled';
      if (who === 'me') return net > 0 ? 'You are owed ' + money(net) : 'You owe ' + money(net);
      return net > 0 ? 'Gets ' + money(net) : 'Owes ' + money(net);
    }

    newPage(true);

    // Summary cards: total spent / spent by you / your balance.
    var cardW = (PAGE_W - 2 * M - 16) / 3;
    var cards = [
      ['Total spent', money(totalSpent), INK],
      ['Spent by you', money(spentByMe), INK],
      ['Your balance', myNet === 0 ? 'Settled' : moneySigned(myNet), balColor(myNet)],
    ];
    cards.forEach(function (c, i) {
      var x = M + i * (cardW + 8);
      rect(x, y, cardW, 52, i === 2 ? SOFT : CREAM);
      text(x + 10, y + 18, c[0].toUpperCase(), 7.5, { bold: true, color: MUTED });
      text(x + 10, y + 40, c[1], fittedSize(c[1], 14, cardW - 18, true, 7), { bold: true, color: c[2], noFit: true });
    });
    y += 62;
    y += drawWrapped(M, y, balWord(myNet, 'me') + '  -  ' + entries.length
      + (entries.length === 1 ? ' entry' : ' entries') + ' in this report',
      10, PAGE_W - 2 * M, { color: balColor(myNet), bold: myNet !== 0, lineHeight: 13 }) * 13 - 5;

    // Category mini chart (expenses only, top 5 + Other). Purely a visual
    // summary of the same entries below — totals above stay authoritative.
    var catTotals = {};
    entries.forEach(function (e) {
      if (e.type !== 'expense') return;
      var key = e.category || 'other';
      catTotals[key] = (catTotals[key] || 0) + e.amount_paise;
    });
    var catRows = Object.keys(catTotals).map(function (k) {
      return { key: k, label: catLabel(k), value: catTotals[k] };
    }).sort(function (a, b) { return b.value - a.value; });
    if (catRows.length > 5) {
      var otherValue = catRows.slice(5).reduce(function (s, r) { return s + r.value; }, 0);
      catRows = catRows.slice(0, 5).concat([{ key: '_other', label: 'Other categories', value: otherValue }]);
    }
    if (catRows.length && totalSpent > 0) {
      heading('Category summary');
      var chartColors = [BRAND, [0.93, 0.35, 0.05], GREEN, [0.58, 0.20, 0.92], RED, GREY];
      var labelW = 126, amountW = 132;
      var trackX = M + labelW, trackW = PAGE_W - 2 * M - labelW - amountW;
      catRows.forEach(function (row, i) {
        var labelLines = wrapLines(row.label, 9.5, labelW - 8).length;
        ensure(Math.max(22, labelLines * 12 + 8));
        var pct = Math.round(row.value / totalSpent * 100);
        drawWrapped(M + 2, y + 3, row.label, 9.5, labelW - 8, { lineHeight: 12 });
        rect(trackX, y - 6, trackW, 9, SOFT);
        rect(trackX, y - 6, Math.max(3, trackW * row.value / totalSpent), 9,
          chartColors[i % chartColors.length]);
        var catAmount = money(row.value) + '  ' + pct + '%';
        text(PAGE_W - M, y + 3, catAmount,
          fittedSize(catAmount, 9.5, amountW, true, 6.5),
          { bold: true, align: 'right', noFit: true });
        y += Math.max(19, labelLines * 12 + 7);
      });
      y += 2;
    }

    heading('Member balances');
    balances.slice().sort(function (a, b) { return b.net_paise - a.net_paise; }).forEach(function (b) {
      var balText = balWord(b.net_paise, b.member_id === me.id ? 'me' : 'other');
      var balSize = fittedSize(balText, 10.5, 190, true, 7);
      var nameW = PAGE_W - 2 * M - textWidth(balText, balSize, true) - 18;
      var nameLines = wrapLines(nameOf(b.member_id) + (b.member_id === me.id ? ' (you)' : ''), 10.5, nameW).length;
      ensure(nameLines * 13 + 12);
      drawWrapped(M + 2, y, nameOf(b.member_id) + (b.member_id === me.id ? ' (you)' : ''),
        10.5, nameW, { lineHeight: 13 });
      text(PAGE_W - M, y, balText, balSize,
        { bold: true, color: balColor(b.net_paise), align: 'right', noFit: true });
      y += nameLines * 13 - 5; line(M, y, PAGE_W - M); y += 13;
    });

    heading('Who pays whom');
    if (!payments.length) {
      ensure(18);
      text(M + 2, y, 'All settled - nobody owes anything.', 10.5, { color: MUTED });
      y += 16;
    } else {
      payments.forEach(function (p) {
        var mine = p.from_id === me.id ? RED : p.to_id === me.id ? GREEN : INK;
        var note = p.from_id === me.id ? '  (you pay)' : p.to_id === me.id ? '  (you receive)' : '';
        var payAmount = money(p.amount_paise);
        var paySize = fittedSize(payAmount, 10.5, 150, true, 7);
        var payNameW = PAGE_W - 2 * M - textWidth(payAmount, paySize, true) - 18;
        var payLines = wrapLines(nameOf(p.from_id) + ' -> ' + nameOf(p.to_id) + note, 10.5, payNameW).length;
        ensure(payLines * 13 + 12);
        drawWrapped(M + 2, y, nameOf(p.from_id) + ' -> ' + nameOf(p.to_id) + note,
          10.5, payNameW, { lineHeight: 13 });
        text(PAGE_W - M, y, payAmount, paySize,
          { bold: true, color: mine, align: 'right', noFit: true });
        y += payLines * 13 - 5; line(M, y, PAGE_W - M); y += 13;
      });
    }

    if (settlements.length) {
      heading('Settled payments and objections');
      settlements.slice(0, 30).forEach(function (s) {
        var status = s.status === 'confirmed' ? 'Settled'
          : s.status === 'disputed' ? 'Objection raised - amount reopened'
            : 'Cancelled / reopened';
        var objections = (s.active_objections || []).map(function (o) {
          return o.reason_label || o.reason;
        }).join('; ');
        var label = nameOf(s.from_id) + ' -> ' + nameOf(s.to_id) + ' - ' + status
          + (s.marked_by_id ? ' - marked by ' + nameOf(s.marked_by_id) : '')
          + (objections ? ' - ' + objections : '');
        var amt = money(s.amount_paise);
        var amtSize = fittedSize(amt, 10.5, 150, true, 7);
        var labelW = PAGE_W - 2 * M - textWidth(amt, amtSize, true) - 18;
        var lines = wrapLines(label, 10.5, labelW).length;
        ensure(lines * 13 + 12);
        drawWrapped(M + 2, y, label, 10.5, labelW, { lineHeight: 13 });
        text(PAGE_W - M, y, amt, amtSize,
          { bold: true, color: s.status === 'disputed' ? RED : INK, align: 'right', noFit: true });
        y += lines * 13 - 5; line(M, y, PAGE_W - M); y += 13;
      });
    }

    heading('Entries');
    // Columns (x offsets from left margin), total width = PAGE_W - 2M.
    // Money columns are deliberately wide; text columns wrap instead of
    // stealing width from amounts. Amounts also shrink, never ellipsis.
    var cols = [
      { x: 0, w: 50, label: 'Date' },
      { x: 53, w: 104, label: 'Description' },
      { x: 160, w: 58, label: 'Category' },
      { x: 221, w: 70, label: 'Paid by' },
      { x: 294, w: 72, label: 'Amount', right: true },
      { x: 369, w: 74, label: 'Your share', right: true },
      { x: 446, w: 77, label: 'Lent/borrowed', right: true },
    ];
    function entriesHeader() {
      ensure(24);
      rect(M, y - 11, PAGE_W - 2 * M, 18, SOFT);
      cols.forEach(function (c) {
        text(M + c.x + (c.right ? c.w : 2), y + 2, c.label,
          fittedSize(c.label, 8, c.w - 2, true, 6.5),
          { bold: true, color: BRAND_DARK, align: c.right ? 'right' : 'left', noFit: true });
      });
      y += 20;
    }
    entriesHeader();
    if (!entries.length) {
      text(M + 2, y, 'No entries yet.', 10.5, { color: MUTED });
      y += 16;
    }
    entries.forEach(function (e, idx) {
      var myShare = ((e.splits || []).find(function (s) { return s.member_id === me.id; }) || {}).amount_paise || 0;
      var mine = e.payer_id === me.id
        ? (e.type === 'income' ? -(e.amount_paise - myShare) : e.amount_paise - myShare)
        : (e.type === 'income' ? myShare : -myShare);
      var desc = clean(e.description) + (e.type !== 'expense' ? ' (' + e.type + ')' : '');
      var vals = [
        fmtDate(e.entry_date), desc, catLabel(e.category),
        e.payer_id === me.id ? 'You' : nameOf(e.payer_id),
        money(e.amount_paise), money(myShare),
        mine === 0 ? '-' : (mine > 0 ? '+' : '-') + money(mine),
      ];
      var wrapped = vals.slice(0, 4).map(function (v, i) {
        return wrapLines(v, 8.7, cols[i].w - 4);
      });
      var rowLines = Math.max.apply(null, wrapped.map(function (lines) { return lines.length; }));
      var rowH = Math.max(17, rowLines * 11 + 6);
      if (y + rowH > PAGE_H - 48) { newPage(false); heading('Entries (continued)'); entriesHeader(); }
      if (idx % 2 === 1) rect(M, y - 11, PAGE_W - 2 * M, rowH, CREAM);
      wrapped.forEach(function (lines, i) {
        lines.forEach(function (lineText, lineIdx) {
          text(M + cols[i].x + 2, y + 2 + lineIdx * 11, lineText, 8.7, { noFit: true });
        });
      });
      [4, 5, 6].forEach(function (i) {
        var c = cols[i];
        text(M + c.x + c.w, y + 2, vals[i],
          fittedSize(vals[i], 8.7, c.w - 3, i !== 5, 6.2), {
            align: 'right', noFit: true, bold: i === 4 || i === 6,
            color: i === 6 ? balColor(mine) : INK,
          });
      });
      y += rowH;
    });
    ensure(44);
    y += 4; line(M, y, PAGE_W - M); y += 16;
    text(M + 2, y, 'Total spent (expenses)', 10.5, { bold: true });
    text(PAGE_W - M, y, money(totalSpent), fittedSize(money(totalSpent), 11, 190, true, 7), { bold: true, align: 'right', noFit: true });
    y += 22;
    drawWrapped(M, y, 'Made with SabkaSplit - Split bills, not friendships. Free expense splitting, settle by UPI. '
      + 'Amounts in Rs. (INR).', 8.5, PAGE_W - 2 * M, { color: MUTED, lineHeight: 11 });
    pages.push(ops.join('\n'));

    return assemblePdf(pages, 'SabkaSplit - ' + (clean(data.list && data.list.name) || 'List') + ' report');
  }

  function assemblePdf(pages, title) {
    var col = function (c) { return c.map(function (v) { return v.toFixed(3); }).join(' '); };
    var objects = [];
    function addObj(body) { objects.push(body); return objects.length; }
    var fontReg = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    var fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    var pageIds = [];
    var contentIds = pages.map(function (content, i) {
      var footer = 'BT /F1 8 Tf ' + col(MUTED) + ' rg '
        + (PAGE_W / 2 - 30).toFixed(1) + ' 26 Td (Page ' + (i + 1) + ' of ' + pages.length + ') Tj ET';
      var stream = content + '\n' + footer;
      return addObj('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
    });
    var pagesId = objects.length + pages.length + 1;
    pages.forEach(function (_, i) {
      pageIds.push(addObj('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 '
        + PAGE_W + ' ' + PAGE_H + '] /Resources << /Font << /F1 ' + fontReg + ' 0 R /F2 '
        + fontBold + ' 0 R >> >> /Contents ' + contentIds[i] + ' 0 R >>'));
    });
    var kids = pageIds.map(function (id) { return id + ' 0 R'; }).join(' ');
    addObj('<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>');
    var infoId = addObj('<< /Title (' + escPdf(title) + ') /Creator (SabkaSplit) >>');
    var catalogId = addObj('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');
    var out = '%PDF-1.4\n';
    var offsets = [0];
    objects.forEach(function (body, i) {
      offsets.push(out.length);
      out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
    });
    var xref = out.length;
    out += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    for (var i = 1; i <= objects.length; i++) {
      out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    out += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId
      + ' 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    var bytes = new Uint8Array(out.length);
    for (var j = 0; j < out.length; j++) bytes[j] = out.charCodeAt(j) & 0xff;
    return bytes;
  }

  // Cashbook report: summary + day-by-day + entries. Amounts never cut:
  // money columns right-aligned, font shrinks for very large amounts.
  function buildCashbookPdfBytes(data) {
    var book = data.book || {}, report = data.report || {};
    var gen = data.generatedAt instanceof Date ? data.generatedAt : new Date();
    var genText = gen.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    var pages = [], ops = [], y = 0;
    var col = function (c) { return c.map(function (v) { return v.toFixed(3); }).join(' '); };
    function rect(x, yTop, w, h, fill) {
      ops.push(col(fill) + ' rg ' + x.toFixed(1) + ' ' + (PAGE_H - yTop - h).toFixed(1)
        + ' ' + w.toFixed(1) + ' ' + h.toFixed(1) + ' re f');
    }
    function line(x1, yTop, x2) {
      ops.push(col(LINE) + ' RG 0.7 w ' + x1.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1)
        + ' m ' + x2.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' l S');
    }
    function text(x, yTop, s, size, opts) {
      opts = opts || {};
      var str = opts.noFit ? clean(s) : fit(s, size, opts.maxW || 10000, opts.bold);
      var tx = x;
      if (opts.align === 'right') tx = x - textWidth(str, size, opts.bold);
      ops.push('BT /' + (opts.bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + col(opts.color || INK)
        + ' rg ' + tx.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' Td (' + escPdf(str) + ') Tj ET');
    }
    function moneySize(s, preferred, maxW) {
      var size = preferred;
      while (size > 6.2 && textWidth(s, size, true) > maxW) size -= 0.25;
      return size;
    }
    function wrap(s, size, maxW) {
      var words = clean(s).split(' ').filter(Boolean), lines = [], cur = '';
      words.forEach(function (w) {
        var cand = cur ? cur + ' ' + w : w;
        if (textWidth(cand, size) <= maxW) cur = cand;
        else { if (cur) lines.push(cur); cur = w; }
      });
      if (cur) lines.push(cur);
      return lines.length ? lines : [''];
    }
    function newPage(first) {
      if (ops.length) pages.push(ops.join('\n'));
      ops = [];
      if (first) {
        rect(0, 0, PAGE_W, 86, BRAND);
        rect(M, 20, 44, 44, [1, 1, 1]);
        text(M + 22 - textWidth('Rs', 19, true) / 2, 50, 'Rs', 19, { bold: true, color: BRAND_DARK, noFit: true });
        text(M + 58, 40, 'SabkaSplit Cashbook', 20, { bold: true, color: [1, 1, 1] });
        text(M + 58, 58, 'Split bills, not friendships. Daily cash, clear hisaab.', 10, { color: [0.82, 0.94, 0.91] });
        text(PAGE_W - M, 40, 'Cashbook report', 12, { bold: true, color: [1, 1, 1], align: 'right' });
        text(PAGE_W - M, 58, genText, 9.5, { color: [0.82, 0.94, 0.91], align: 'right' });
        y = 116;
        wrap(book.name || 'Cash book', 19, PAGE_W - 2 * M).forEach(function (l) {
          text(M, y, l, 19, { bold: true, noFit: true }); y += 23;
        });
        text(M, y, fmtDate(report.from) + ' - ' + fmtDate(report.to), 10.5, { color: MUTED });
        y += 22;
      } else {
        rect(0, 0, PAGE_W, 34, BRAND);
        text(M, 22, 'SabkaSplit Cashbook - ' + (book.name || 'Cash book'), 11,
          { bold: true, color: [1, 1, 1], maxW: PAGE_W - 2 * M - 90 });
        text(PAGE_W - M, 22, genText, 8.5, { color: [0.82, 0.94, 0.91], align: 'right' });
        y = 58;
      }
    }
    function ensure(space) { if (y + space > PAGE_H - 48) newPage(false); }
    function heading(s) {
      ensure(34); y += 10;
      text(M, y, s, 12.5, { bold: true, color: BRAND_DARK });
      y += 6; line(M, y, PAGE_W - M); y += 18;
    }
    newPage(true);
    var cards = [
      ['Total IN', money(report.total_in_paise || 0), GREEN],
      ['Total OUT', money(report.total_out_paise || 0), RED],
      ['Net balance', moneySigned(report.net_balance_paise || 0),
        (report.net_balance_paise || 0) >= 0 ? GREEN : RED],
    ];
    var cardW = (PAGE_W - 2 * M - 16) / 3;
    cards.forEach(function (c, i) {
      var x = M + i * (cardW + 8);
      rect(x, y - 12, cardW, 54, SOFT);
      text(x + 10, y + 4, c[0], 9.5, { color: MUTED, bold: true });
      text(x + 10, y + 26, c[1], moneySize(c[1], 14, cardW - 16), { bold: true, color: c[2], noFit: true });
    });
    y += 58;
    text(M, y, 'Opening ' + moneySigned(report.opening_balance_paise || 0)
      + '  -  Closing ' + moneySigned(report.closing_balance_paise || 0)
      + '  -  ' + (report.entry_count || 0) + ' entries', 10, { color: MUTED, maxW: PAGE_W - 2 * M });
    y += 10;
    heading('Day by day');
    text(M + 2, y, 'Date', 9, { bold: true, color: MUTED });
    text(M + 300, y, 'IN', 9, { bold: true, color: MUTED, align: 'right' });
    text(M + 400, y, 'OUT', 9, { bold: true, color: MUTED, align: 'right' });
    text(PAGE_W - M, y, 'Closing', 9, { bold: true, color: MUTED, align: 'right' });
    y += 8; line(M, y, PAGE_W - M); y += 16;
    (report.days || []).slice().reverse().forEach(function (d, idx) {
      ensure(24);
      if (idx % 2 === 1) rect(M, y - 11, PAGE_W - 2 * M, 20, CREAM);
      text(M + 2, y, fmtDate(d.date), 9.5, {});
      var inS = money(d.total_in_paise), outS = money(d.total_out_paise), closeS = moneySigned(d.running_balance_paise);
      text(M + 300, y, inS, moneySize(inS, 9.5, 96), { align: 'right', bold: true, color: GREEN, noFit: true });
      text(M + 400, y, outS, moneySize(outS, 9.5, 96), { align: 'right', bold: true, color: RED, noFit: true });
      text(PAGE_W - M, y, closeS, moneySize(closeS, 9.5, 110), { align: 'right', bold: true, noFit: true });
      y += 20;
    });
    heading('Entries');
    text(M + 2, y, 'Date', 9, { bold: true, color: MUTED });
    text(M + 92, y, 'Note', 9, { bold: true, color: MUTED });
    text(M + 330, y, 'Mode', 9, { bold: true, color: MUTED });
    text(M + 420, y, 'IN', 9, { bold: true, color: MUTED, align: 'right' });
    text(PAGE_W - M, y, 'OUT', 9, { bold: true, color: MUTED, align: 'right' });
    y += 8; line(M, y, PAGE_W - M); y += 16;
    (report.entries || []).slice().sort(function (a, b) {
      return String(a.entry_date).localeCompare(String(b.entry_date))
        || (a.created_at || 0) - (b.created_at || 0);
    }).forEach(function (e, idx) {
      var noteLines = wrap(e.note || (e.type === 'in' ? 'Cash in' : 'Cash out'), 9.5, 228);
      var rowH = Math.max(20, noteLines.length * 12 + 8);
      ensure(rowH + 4);
      if (idx % 2 === 1) rect(M, y - 11, PAGE_W - 2 * M, rowH, CREAM);
      text(M + 2, y, fmtDate(e.entry_date), 9, { maxW: 86 });
      noteLines.forEach(function (l, i) { text(M + 92, y + i * 12, l, 9.5, { noFit: true }); });
      text(M + 330, y, e.mode === 'online' ? 'Online' : 'Cash', 9.5, {});
      var amt = money(e.amount_paise);
      if (e.type === 'in') text(M + 420, y, amt, moneySize(amt, 9.5, 92), { align: 'right', bold: true, color: GREEN, noFit: true });
      else text(PAGE_W - M, y, amt, moneySize(amt, 9.5, 92), { align: 'right', bold: true, color: RED, noFit: true });
      y += rowH;
    });
    ensure(40); y += 6; line(M, y, PAGE_W - M); y += 18;
    text(M + 2, y, 'Net balance (IN - OUT)', 10.5, { bold: true });
    var netS = moneySigned(report.net_balance_paise || 0);
    text(PAGE_W - M, y, netS, moneySize(netS, 11, 190), { bold: true, align: 'right', noFit: true });
    y += 22;
    text(M, y, 'Made with SabkaSplit Cashbook. Split bills, not friendships. Amounts in Rs. (INR).',
      8.5, { color: MUTED, maxW: PAGE_W - 2 * M });
    pages.push(ops.join('\n'));
    return assemblePdf(pages, 'SabkaSplit Cashbook - ' + (clean(book.name) || 'Cash book') + ' report');
  }

  function cashbookPdfFilename(bookName, date) {
    var d = (date && typeof date.getTime === 'function' && !isNaN(date.getTime())) ? date : new Date();
    var safe = clean(bookName).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'Cashbook';
    return 'SabkaSplit-Cashbook-' + safe + '-' + d.toISOString().slice(0, 10) + '.pdf';
  }

  function pdfFilename(listName, date) {
    var d = (date && typeof date.getTime === 'function' && !isNaN(date.getTime())) ? date : new Date();
    var stamp = d.toISOString().slice(0, 10);
    var safe = clean(listName).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'List';
    return 'SabkaSplit-' + safe + '-' + stamp + '.pdf';
  }

  var api = { buildListPdfBytes: buildListPdfBytes, pdfFilename: pdfFilename, buildCashbookPdfBytes: buildCashbookPdfBytes, cashbookPdfFilename: cashbookPdfFilename, _clean: clean };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TKPDF = api;
})(typeof window !== 'undefined' ? window : globalThis);
