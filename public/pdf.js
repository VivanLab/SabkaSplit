// SabkaSplit PDF report — hand-rolled, dependency-free PDF writer.
// Lazy-loaded only when the user taps "PDF report", so the app shell stays
// light. Runs fully on-device; no list data leaves the phone to make it.
// Standard Helvetica has no rupee glyph, so amounts print as "Rs. 1,120"
// (clean and extractable) instead of a broken box.
(function (global) {
  'use strict';

  var PAGE_W = 595.28, PAGE_H = 841.89, M = 42; // A4, points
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
      var str = fit(s, size, opts.maxW || 10000, opts.bold);
      var tx = x;
      if (opts.align === 'right') tx = x - textWidth(str, size, opts.bold);
      else if (opts.align === 'center') tx = x - textWidth(str, size, opts.bold) / 2;
      ops.push('BT /' + (opts.bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + col(opts.color || INK)
        + ' rg ' + tx.toFixed(1) + ' ' + (PAGE_H - yTop).toFixed(1) + ' Td (' + escPdf(str) + ') Tj ET');
      return str;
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
        text(M, y, clean(data.list && data.list.name) || 'List', 19, { bold: true, maxW: PAGE_W - 2 * M });
        y += 18;
        text(M, y, members.length + (members.length === 1 ? ' person' : ' people') + ': '
          + members.map(function (m) { return clean(m.name); }).join(', '),
          10, { color: MUTED, maxW: PAGE_W - 2 * M });
        y += 16;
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
      text(x + 10, y + 40, c[1], 14, { bold: true, color: c[2], maxW: cardW - 18 });
    });
    y += 62;
    text(M, y, balWord(myNet, 'me') + '  -  ' + entries.length
      + (entries.length === 1 ? ' entry' : ' entries') + ' in this report',
      10, { color: balColor(myNet), bold: myNet !== 0 });
    y += 8;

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
      var labelW = 132, amountW = 118;
      var trackX = M + labelW, trackW = PAGE_W - 2 * M - labelW - amountW;
      catRows.forEach(function (row, i) {
        ensure(22);
        var pct = Math.round(row.value / totalSpent * 100);
        text(M + 2, y + 3, row.label, 9.5, { maxW: labelW - 8 });
        rect(trackX, y - 6, trackW, 9, SOFT);
        rect(trackX, y - 6, Math.max(3, trackW * row.value / totalSpent), 9,
          chartColors[i % chartColors.length]);
        text(PAGE_W - M, y + 3, money(row.value) + '  ' + pct + '%', 9.5,
          { bold: true, align: 'right', maxW: amountW });
        y += 19;
      });
      y += 2;
    }

    heading('Member balances');
    balances.slice().sort(function (a, b) { return b.net_paise - a.net_paise; }).forEach(function (b) {
      ensure(20);
      text(M + 2, y, nameOf(b.member_id) + (b.member_id === me.id ? ' (you)' : ''), 10.5,
        { maxW: 300 });
      text(PAGE_W - M, y, balWord(b.net_paise, b.member_id === me.id ? 'me' : 'other'), 10.5,
        { bold: true, color: balColor(b.net_paise), align: 'right' });
      y += 8; line(M, y, PAGE_W - M); y += 13;
    });

    heading('Who pays whom');
    if (!payments.length) {
      ensure(18);
      text(M + 2, y, 'All settled - nobody owes anything.', 10.5, { color: MUTED });
      y += 16;
    } else {
      payments.forEach(function (p) {
        ensure(20);
        var mine = p.from_id === me.id ? RED : p.to_id === me.id ? GREEN : INK;
        var note = p.from_id === me.id ? '  (you pay)' : p.to_id === me.id ? '  (you receive)' : '';
        text(M + 2, y, nameOf(p.from_id) + ' -> ' + nameOf(p.to_id) + note, 10.5, { maxW: 340 });
        text(PAGE_W - M, y, money(p.amount_paise), 10.5,
          { bold: true, color: mine, align: 'right' });
        y += 8; line(M, y, PAGE_W - M); y += 13;
      });
    }

    heading('Entries');
    // Columns (x offsets from left margin), total width = PAGE_W - 2M = 511.
    var cols = [
      { x: 0, w: 58, label: 'Date' },
      { x: 62, w: 132, label: 'Description' },
      { x: 198, w: 62, label: 'Category' },
      { x: 264, w: 78, label: 'Paid by' },
      { x: 346, w: 60, label: 'Amount', right: true },
      { x: 410, w: 44, label: 'Your share', right: true },
      { x: 458, w: 53, label: 'Lent/borr.', right: true },
    ];
    function entriesHeader() {
      ensure(24);
      rect(M, y - 11, PAGE_W - 2 * M, 18, SOFT);
      cols.forEach(function (c) {
        text(M + c.x + (c.right ? c.w : 2), y + 2, c.label, 8,
          { bold: true, color: BRAND_DARK, align: c.right ? 'right' : 'left', maxW: c.w });
      });
      y += 20;
    }
    entriesHeader();
    if (!entries.length) {
      text(M + 2, y, 'No entries yet.', 10.5, { color: MUTED });
      y += 16;
    }
    entries.forEach(function (e, idx) {
      if (y + 18 > PAGE_H - 48) { newPage(false); heading('Entries (continued)'); entriesHeader(); }
      var myShare = ((e.splits || []).find(function (s) { return s.member_id === me.id; }) || {}).amount_paise || 0;
      var mine = e.payer_id === me.id
        ? (e.type === 'income' ? -(e.amount_paise - myShare) : e.amount_paise - myShare)
        : (e.type === 'income' ? myShare : -myShare);
      if (idx % 2 === 1) rect(M, y - 11, PAGE_W - 2 * M, 17, CREAM);
      var desc = clean(e.description) + (e.type !== 'expense' ? ' (' + e.type + ')' : '');
      var vals = [
        fmtDate(e.entry_date), desc, catLabel(e.category),
        e.payer_id === me.id ? 'You' : nameOf(e.payer_id),
        money(e.amount_paise), money(myShare),
        mine === 0 ? '-' : (mine > 0 ? '+' : '-') + money(mine),
      ];
      cols.forEach(function (c, i) {
        text(M + c.x + (c.right ? c.w : 2), y + 2, vals[i], 8.7, {
          align: c.right ? 'right' : 'left', maxW: c.w - 3,
          bold: i === 4 || i === 6,
          color: i === 6 ? balColor(mine) : INK,
        });
      });
      y += 17;
    });

    ensure(44);
    y += 4; line(M, y, PAGE_W - M); y += 16;
    text(M + 2, y, 'Total spent (expenses)', 10.5, { bold: true });
    text(PAGE_W - M, y, money(totalSpent), 11, { bold: true, align: 'right' });
    y += 22;
    text(M, y, 'Made with SabkaSplit - Split bills, not friendships. Free expense splitting, settle by UPI. '
      + 'Amounts in Rs. (INR).', 8.5, { color: MUTED, maxW: PAGE_W - 2 * M });
    pages.push(ops.join('\n'));

    // Assemble PDF objects with page numbers in a second pass footer.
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
    var title = 'SabkaSplit - ' + (clean(data.list && data.list.name) || 'List') + ' report';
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

  function pdfFilename(listName, date) {
    var d = (date && typeof date.getTime === 'function' && !isNaN(date.getTime())) ? date : new Date();
    var stamp = d.toISOString().slice(0, 10);
    var safe = clean(listName).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'List';
    return 'SabkaSplit-' + safe + '-' + stamp + '.pdf';
  }

  var api = { buildListPdfBytes: buildListPdfBytes, pdfFilename: pdfFilename, _clean: clean };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TKPDF = api;
})(typeof window !== 'undefined' ? window : globalThis);
