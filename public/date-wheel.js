'use strict';
/* Competitor jaisa date selection: bottom sheet, Month | Day | Year
   scroll-snap wheels, selected row light band, Remove + Okay.
   Native iOS calendar (bada dark) ki jagah har date jagah yahi. */
(function () {
  var MONTHS = ['January','February','March','April','May','June','July',
    'August','September','October','November','December'];
  var MON3 = MONTHS.map(function (m) { return m.slice(0, 3); });
  var DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var ITEM = 40; // px, CSS .dw-item height se match

  function daysInMonth(year, month) { // month 1-12, leap sahi
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }
  function clampDate(y, m, d) {
    m = Math.min(12, Math.max(1, m | 0));
    d = Math.min(daysInMonth(y, m), Math.max(1, d | 0));
    return { y: y, m: m, d: d };
  }
  function parseIso(s) {
    var p = String(s || '').split('-').map(Number);
    if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return null;
    var c = clampDate(p[0], p[1], p[2]);
    return (c.y === p[0] && c.m === p[1] && c.d === p[2]) ? c : null;
  }
  function toIso(c) {
    return c.y + '-' + String(c.m).padStart(2, '0') + '-' + String(c.d).padStart(2, '0');
  }
  function todayParts() {
    var n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
  }
  // "Tue, 01 Dec 26" — competitor top-right format.
  function formatLabel(c) {
    var dow = DOW[new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay()];
    return dow + ', ' + String(c.d).padStart(2, '0') + ' ' + MON3[c.m - 1] +
      ' ' + String(c.y).slice(-2);
  }
  // Start <= End: jo bound badla, dusra usi par aa jata hai.
  function normalizeRange(from, to, changed) {
    if (from <= to) return { from: from, to: to, moved: '' };
    return changed === 'from'
      ? { from: from, to: from, moved: 'End date moved to the start date' }
      : { from: to, to: to, moved: 'Start date moved to the end date' };
  }

  function openDateWheelPicker(opts) {
    opts = opts || {};
    document.getElementById('date-wheel')?.remove();
    var cur = parseIso(opts.value) || todayParts();
    var minYear = Math.min(2000, cur.y), maxYear = Math.max(2035, cur.y);
    var years = [];
    for (var y = minYear; y <= maxYear; y++) years.push(y);

    var wrap = document.createElement('div');
    wrap.className = 'sheet date-wheel-sheet'; wrap.id = 'date-wheel';
    wrap.innerHTML =
      '<div class="panel date-wheel-panel" role="dialog" aria-modal="true" aria-label="' +
        (opts.label || 'Select date') + '">' +
      '<div class="dw-head"><span class="dw-head-ic" aria-hidden="true">▦</span>' +
        '<span class="dw-title">' + (opts.label || 'Select date') + '</span>' +
        '<span class="dw-selected" id="dw-selected"></span>' +
        '<button type="button" class="dw-x" id="dw-x" aria-label="Close">✕</button></div>' +
      '<div class="dw-wheels"><div class="dw-band" aria-hidden="true"></div>' +
        '<div class="dw-col" id="dw-month" tabindex="0" role="listbox" aria-label="Month"></div>' +
        '<div class="dw-col dw-col-day" id="dw-day" tabindex="0" role="listbox" aria-label="Day"></div>' +
        '<div class="dw-col dw-col-year" id="dw-year" tabindex="0" role="listbox" aria-label="Year"></div>' +
      '</div>' +
      '<div class="dw-btns">' +
        '<button type="button" class="dw-remove" id="dw-remove">' +
          (opts.removeLabel || 'Remove') + '</button>' +
        '<button type="button" class="dw-okay" id="dw-okay">Okay</button>' +
      '</div></div>';
    document.body.appendChild(wrap);

    var cols = {
      month: wrap.querySelector('#dw-month'),
      day: wrap.querySelector('#dw-day'),
      year: wrap.querySelector('#dw-year'),
    };
    var selectedEl = wrap.querySelector('#dw-selected');
    var done = false;

    function itemsHtml(values, selectedIdx) {
      return values.map(function (v, i) {
        return '<div class="dw-item' + (i === selectedIdx ? ' on' : '') +
          '" role="option" aria-selected="' + (i === selectedIdx) +
          '" data-i="' + i + '">' + v + '</div>';
      }).join('');
    }
    function paintFade(col) {
      var idx = Math.round(col.scrollTop / ITEM);
      col.querySelectorAll('.dw-item').forEach(function (el, i) {
        var dist = Math.abs(i - idx);
        el.style.opacity = dist === 0 ? '1' : dist === 1 ? '.55' : dist === 2 ? '.3' : '.14';
        el.classList.toggle('on', i === idx);
        el.setAttribute('aria-selected', i === idx ? 'true' : 'false');
      });
    }
    function scrollToIdx(col, idx, smooth) {
      col.scrollTo({ top: idx * ITEM, behavior: smooth ? 'smooth' : 'auto' });
      paintFade(col);
    }
    function renderDays() {
      var n = daysInMonth(cur.y, cur.m);
      var days = [];
      for (var d = 1; d <= n; d++) days.push(d);
      cols.day.innerHTML = itemsHtml(days, cur.d - 1);
      bindItems(cols.day, 'day');
      scrollToIdx(cols.day, cur.d - 1, false);
    }
    function refreshLabel() { selectedEl.textContent = formatLabel(cur); }
    function setPart(part, idx) {
      if (part === 'month') cur = clampDate(cur.y, idx + 1, cur.d);
      else if (part === 'year') cur = clampDate(years[idx], cur.m, cur.d);
      else cur = clampDate(cur.y, cur.m, idx + 1);
      if (part !== 'day') renderDays(); // month/year badla: din clamp + rebuild
      refreshLabel();
    }
    function bindItems(col, part) {
      col.querySelectorAll('.dw-item').forEach(function (el) {
        el.onclick = function () {
          var idx = Number(el.dataset.i);
          scrollToIdx(col, idx, true);
          setPart(part, idx);
        };
      });
    }
    function bindCol(col, part, count) {
      var settle = null, raf = 0;
      col.addEventListener('scroll', function () {
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; paintFade(col); });
        clearTimeout(settle);
        settle = setTimeout(function () {
          var idx = Math.min(count() - 1, Math.max(0, Math.round(col.scrollTop / ITEM)));
          if (Math.abs(col.scrollTop - idx * ITEM) > 1) scrollToIdx(col, idx, true);
          setPart(part, idx);
        }, 90);
      }, { passive: true });
      col.addEventListener('keydown', function (e) {
        var idx = Math.round(col.scrollTop / ITEM), next = null;
        if (e.key === 'ArrowDown') next = idx + 1;
        else if (e.key === 'ArrowUp') next = idx - 1;
        else if (e.key === 'PageDown') next = idx + 5;
        else if (e.key === 'PageUp') next = idx - 5;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = count() - 1;
        if (next === null) return;
        e.preventDefault();
        next = Math.min(count() - 1, Math.max(0, next));
        scrollToIdx(col, next, true);
        setPart(part, next);
      });
    }

    cols.month.innerHTML = itemsHtml(MONTHS, cur.m - 1);
    cols.year.innerHTML = itemsHtml(years, years.indexOf(cur.y));
    bindItems(cols.month, 'month');
    bindItems(cols.year, 'year');
    bindCol(cols.month, 'month', function () { return 12; });
    bindCol(cols.day, 'day', function () { return daysInMonth(cur.y, cur.m); });
    bindCol(cols.year, 'year', function () { return years.length; });
    renderDays();
    scrollToIdx(cols.month, cur.m - 1, false);
    scrollToIdx(cols.year, years.indexOf(cur.y), false);
    refreshLabel();

    function close() {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    document.addEventListener('keydown', onKey, true);
    wrap.onclick = function (e) { if (e.target === wrap) close(); }; // outside = cancel
    wrap.querySelector('#dw-x').onclick = close;
    wrap.querySelector('#dw-okay').onclick = function () {
      var iso = toIso(cur);
      close();
      if (opts.onApply) opts.onApply(iso);
    };
    wrap.querySelector('#dw-remove').onclick = function () {
      close();
      if (opts.onRemove) opts.onRemove();
    };
    cols.month.focus({ preventScroll: true });
  }

  window.TKDateWheel = {
    open: openDateWheelPicker, daysInMonth: daysInMonth, clampDate: clampDate,
    parseIso: parseIso, toIso: toIso, formatLabel: formatLabel,
    normalizeRange: normalizeRange, ITEM: ITEM,
  };
  // Baaki files seedha openDateWheelPicker(...) bula sakti hain.
  window.openDateWheelPicker = openDateWheelPicker;
})();
