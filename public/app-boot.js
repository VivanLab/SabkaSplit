'use strict';
// ---------- ENTRY SHEET (locked Splitser one-screen layout) ----------
// X · New expense · big ✓ | Expense|Income|Transfer | Description+cat icon+camera
// ₹ amount + INR | Paid by + date | Split: Shares dropdown + people + Split equally
// member rows: name, shares box, ₹ box — sab ek screen par, kuch chhupa nahi.
function openEntrySheet(existing = null, scanFile = null, opts = {}) {
  // Duplicate: purani entry ka data, par nayi unsaved entry (date aaj ki).
  const editing = !!existing && !opts.duplicate;
  const d = state.list;
  const members = d.members;
  const draft = existing ? {
    type: existing.type, description: existing.description,
    amount: existing.amount_paise / 100, category: existing.category,
    payer_id: existing.payer_id, entry_date: opts.duplicate ? today() : existing.entry_date,
    split_type: existing.split_type,
    rows: members.map((m) => {
      const s = existing.splits.find((x) => x.member_id === m.id);
      return { member_id: m.id, included: !!s, shares: s?.shares ?? 1, exact: s ? s.amount_paise / 100 : 0, percent: s?.shares ?? 0 };
    }),
  } : {
    type: 'expense', description: opts.prefill?.description || '',
    amount: opts.prefill?.amount || '', category: 'other',
    payer_id: state.me.id, entry_date: today(), split_type: 'shares',
    rows: members.map((m) => ({ member_id: m.id, included: true, shares: 1, exact: 0, percent: 0 })),
  };
  let categoryTouched = !!existing || Boolean(opts.prefill?.description);
  let categorySelected = !!existing; // auto-suggest bhi selected mana jata hai
  let saveClientUuid = null; // ek sheet = ek id, retry/double-tap duplicate nahi
  const scan = { state: 'idle', progress: 0, message: '', cancel: null, candidates: [] };
  let receiptSplit = null; // itemised scan state (v1.10)
  let receiptEdit = false;
  let receiptExpanded = -1;
  let calcTarget = null; // jis amount field par calculator toolbar khula hai
  // Receipt photo (v1.12): compressed small on phone, preview + remove.
  // state: null | {data_url,mime,byte_size,width,height} | 'existing' | 'removed'
  let entryPhoto = existing?.photo_data_url
    ? { data_url: existing.photo_data_url, mime: existing.photo_mime || 'image/jpeg', byte_size: existing.photo_bytes || 0 }
    : (editing && existing?.has_photo ? 'existing' : null);
  let photoBusy = false;
  async function attachPhoto(file, opts = {}) {
    if (!file || photoBusy) return;
    photoBusy = true;
    if (document.getElementById('photo-row')) draw();
    try {
      // Upload se pehle scan wala auto-crop (safeUpload): kone drag,
      // Full photo sirf user tap kare to. Cancel par
      // purani photo/entry bilkul nahi badalti. Scan flow pehle hi
      // crop kar chuka hota hai (alreadyCropped) — dobara crop nahi.
      let source = file;
      if (!opts.alreadyCropped) {
        source = await new Promise((resolve) => {
          openReceiptCrop(file, resolve, () => resolve(null), { safeUpload: true });
        });
        if (!source) return; // cancel — kuch nahi badla
      }
      entryPhoto = await window.TKPhoto.compressReceiptPhoto(source);
      toast('Photo attached ✓');
    } catch (e) { toast(e.message || 'Could not attach this photo'); }
    finally {
      photoBusy = false;
      // Split-receipt screen khuli ho to use mat badlo; entry par wapas
      // aane par preview dikhega.
      if (document.getElementById('photo-row')) draw();
    }
  }

  function computePreview() {
    const amountPaise = calcPaise(draft.amount);
    const included = draft.rows.filter((r) => r.included);
    const out = new Map(members.map((m) => [m.id, 0]));
    if (!amountPaise || !included.length) return { amountPaise, out, error: null };
    try {
      let parts;
      if (draft.split_type === 'equal') parts = included.map((r) => ({ member_id: r.member_id, weight: 1 }));
      else if (draft.split_type === 'shares') parts = included.map((r) => ({ member_id: r.member_id, weight: Number(r.shares) || 0 }));
      else if (draft.split_type === 'percent') parts = included.map((r) => ({ member_id: r.member_id, weight: Number(r.percent) || 0 }));
      else parts = included.map((r) => ({ member_id: r.member_id, exact: calcPaise(r.exact) }));
      if (draft.split_type === 'exact') {
        const sum = parts.reduce((s, p) => s + p.exact, 0);
        for (const p of parts) out.set(p.member_id, p.exact);
        return { amountPaise, out, error: sum === amountPaise ? null : `Exact shares add up to ${rs(sum)}; the total must be ${rs(amountPaise)}` };
      }
      if (draft.split_type === 'percent') {
        const total = parts.reduce((s, p) => s + p.weight, 0);
        if (Math.abs(total - 100) > 0.01) return { amountPaise, out, error: `Percents add up to ${total}, must be 100` };
      }
      const active = parts.filter((p) => p.weight > 0);
      if (!active.length) return { amountPaise, out, error: 'Give at least one member a share' };
      const totalW = active.reduce((s, p) => s + p.weight, 0);
      const rows = active.map((p, i) => {
        const raw = amountPaise * p.weight / totalW;
        return { id: p.member_id, amt: Math.floor(raw), frac: raw - Math.floor(raw), i };
      });
      let leftover = amountPaise - rows.reduce((s, r) => s + r.amt, 0);
      [...rows].sort((a, b) => b.frac - a.frac || a.i - b.i).forEach((r) => { if (leftover > 0) { r.amt++; leftover--; } });
      for (const r of rows) out.set(r.id, r.amt);
      return { amountPaise, out, error: null };
    } catch (e) { return { amountPaise, out, error: e.message }; }
  }

  const initials = nameInitials;
  const includedCount = () => draft.rows.filter((r) => r.included
    && (draft.split_type !== 'shares' || Number(r.shares) > 0)).length;

  // ----- Calculator toolbar (Splitser jaisa: + − × ÷ = , Done upar) -----
  // Amount field me "150+155+160" likho, = dabao ya ✓ save karo — hisaab
  // hokar 465.00 ban jata hai. Expression kabhi save nahi hota.
  function calcHintText(input) {
    if (!input || !window.TKCalc || !window.TKCalc.isExpression(input.value)) return '';
    const r = window.TKCalc.evaluateExpression(input.value);
    return r.ok ? `= ${rs(r.paise)}` : '';
  }
  function updateCalcHint() {
    const hint = document.getElementById('calc-hint');
    const preview = document.getElementById('calc-preview');
    const text = calcTarget && calcTarget.id === 'f-amount' ? calcHintText(calcTarget) : '';
    if (hint) { hint.textContent = text; hint.hidden = !text; }
    if (preview) preview.textContent = calcTarget ? calcHintText(calcTarget) : '';
  }
  function positionCalcBar() {
    const bar = document.getElementById('calc-bar');
    if (!bar || bar.hidden) return;
    // Keyboard ke theek upar chipkao (iOS/Android dono par visualViewport).
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    bar.style.bottom = kb + 'px';
  }
  function showCalcBar(input) {
    calcTarget = input;
    const bar = document.getElementById('calc-bar');
    if (bar) bar.hidden = false;
    document.querySelector('#sheet .panel')?.classList.add('calc-open');
    positionCalcBar();
    updateCalcHint();
  }
  function hideCalcBar() {
    calcTarget = null;
    const bar = document.getElementById('calc-bar');
    if (bar) bar.hidden = true;
    document.querySelector('#sheet .panel')?.classList.remove('calc-open');
    updateCalcHint();
  }
  // Field ki value draft me bhejo (input event wala hi rasta).
  function syncCalcField(input) {
    input.dispatchEvent(new Event('input', { bubbles: true }));
    updateCalcHint();
  }
  // Expression ka hisaab karke field me final amount bharo.
  // Galat hisaab (÷0, negative…) par toast, field waisa hi rehta hai.
  function evaluateCalcField(input, { quiet = false } = {}) {
    if (!input || !window.TKCalc || !window.TKCalc.isExpression(input.value)) return true;
    const r = window.TKCalc.evaluateExpression(input.value);
    if (!r.ok) {
      if (!quiet) toast(r.message);
      return false;
    }
    input.value = (r.paise / 100).toFixed(2);
    syncCalcField(input);
    return true;
  }
  function pressCalcOp(op) {
    const input = calcTarget;
    if (!input) return;
    if (op === '=') { evaluateCalcField(input); input.focus(); return; }
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    let before = input.value.slice(0, start);
    let after = input.value.slice(end);
    if (/^[+\-−×÷*/]/.test(after)) after = after.slice(1); // cursor ke aage wala operator bhi badlo
    if (!before.trim() && op !== '−') return; // khali field par + × ÷ ka matlab nahi
    // Aakhiri operator badal do, do operator saath nahi (150+ phir × = 150×).
    if (/[+\-−×÷*/]\s*$/.test(before)) before = before.replace(/[+\-−×÷*/]\s*$/, '');
    input.value = before + op + after;
    const caret = before.length + op.length;
    input.focus();
    try { input.setSelectionRange(caret, caret); } catch {}
    syncCalcField(input);
  }
  function bindCalcBar() {
    const bar = document.getElementById('calc-bar');
    if (!bar) return;
    // pointerdown par preventDefault: button dabane se field ka focus/keyboard
    // na chute (iOS par blur hote hi keyboard band ho jata hai).
    bar.querySelectorAll('.calc-op').forEach((b) => {
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.onclick = () => pressCalcOp(b.dataset.op);
    });
    const done = document.getElementById('calc-done');
    done.addEventListener('pointerdown', (e) => e.preventDefault());
    done.onclick = () => {
      if (calcTarget && !evaluateCalcField(calcTarget)) return; // galat hisaab: yahi ruko, theek karo
      const input = calcTarget;
      hideCalcBar();
      input?.blur();
    };
    document.querySelectorAll('[data-calc]').forEach((input) => {
      input.addEventListener('focus', () => showCalcBar(input));
      input.addEventListener('blur', () => {
        // Blur par pending hisaab pakka kar do (galat ho to expression
        // rehta hai, save par saaf error milega).
        evaluateCalcField(input, { quiet: true });
        // Dusre amount field par gaye to toolbar wahi khulega; warna band.
        setTimeout(() => { if (calcTarget === input) hideCalcBar(); }, 120);
      });
    });
    if (window.visualViewport && !bindCalcBar._vv) {
      bindCalcBar._vv = true;
      window.visualViewport.addEventListener('resize', positionCalcBar);
      window.visualViewport.addEventListener('scroll', positionCalcBar);
    }
  }

  function draw() {
    calcTarget = null; // nayi sheet HTML me toolbar band hi khulta hai
    const { out, error } = computePreview();
    const payer = members.find((m) => m.id === draft.payer_id);
    sheet(`
    <div class="sheethead entry-head">
      <button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">${editing ? 'Edit entry' : 'New ' + draft.type}</div>
      <button class="save-pill" id="sheet-save" aria-label="Save entry">Save</button>
    </div>
    <div class="scanstatus ${scan.state !== 'idle' ? 'show' : ''} ${scan.state === 'error' ? 'error' : ''}" id="scan-status">
      ${scan.state === 'scanning'
        ? `<span class="scan-progress-head"><span class="scan-progress-dot" aria-hidden="true"></span><span id="scan-text">${esc(scan.message || 'Reading bill…')}</span></span>
           <div class="bar scan-progress"><i id="scan-bar" style="width:${scan.progress}%"></i><span class="scan-line" aria-hidden="true"></span></div>
           <button class="btn ghost scan-cancel-btn" id="scan-cancel">Cancel scan</button>`
        : esc(scan.message) + (scan.state === 'done' && scan.candidates.length > 1
          ? `<div class="candrow"><span>Other totals?</span>${scan.candidates
              .filter((c) => Math.abs(c.amount_paise - calcPaise(draft.amount)) > 100)
              .slice(0, 3)
              .map((c) => `<button type="button" class="candchip" data-cand="${c.amount_paise}">₹${(c.amount_paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}?</button>`).join('')}</div>`
          : '')}
    </div>
    <div class="segment">
      ${['expense', 'income', 'transfer'].map((t) =>
        `<button data-type="${t}" class="${draft.type === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
    </div>
    <div class="fieldrow descrow">
      <div class="descwrap">
        <input id="f-desc" placeholder="Description" value="${esc(draft.description)}" autocomplete="off">
        <span class="caticon" id="cat-icon" title="${CAT_LABEL[draft.category]}">${CAT_ICON[draft.category]}</span>
      </div>
    </div>
    <div class="fieldrow">
      <input id="f-amount" data-calc inputmode="decimal" autocomplete="off" placeholder="₹ 0.00" value="${draft.amount === '' ? '' : draft.amount}">
      <button class="iconbtn text" id="f-inr">INR</button>
    </div>
    <div class="calchint" id="calc-hint" hidden></div>
    <div class="photorow" id="photo-row">
      ${photoBusy ? '<span class="muted">Compressing photo…</span>'
        : entryPhoto && entryPhoto !== 'removed' ? `
          <img class="photothumb" src="${entryPhoto === 'existing' ? `/api/lists/${d.list.id}/entries/${existing.id}/photo` : entryPhoto.data_url}" alt="Receipt photo">
          <span class="grow muted">Receipt photo</span>
          <button type="button" class="btn ghost" id="f-photo-change">Change</button>
          <button type="button" class="btn ghost danger-text" id="f-photo-remove">Remove</button>
          <button type="button" class="btn secondary" id="f-scan-bill">📷 Scan Bill</button>`
        : '<button type="button" class="btn secondary" id="f-photo-add">🧾 Upload Bill</button><button type="button" class="btn secondary" id="f-scan-bill">📷 Scan Bill</button>'}
    </div>
    <label>${draft.type === 'income' ? 'Received by' : 'Paid by'}</label>
    <div class="fieldrow payerrow">
      <div class="payerwrap">
        <span class="avatar payeravatar" id="payer-avatar">${esc(initials(payer?.name || ''))}</span>
        <select id="f-payer">
          ${members.map((m) => `<option value="${m.id}" ${m.id === draft.payer_id ? 'selected' : ''}>${m.id === state.me.id ? 'You' : esc(m.name)}</option>`).join('')}
        </select>
      </div>
      <button type="button" id="f-date-btn" class="date-wheel-btn" aria-label="Entry date" aria-haspopup="dialog">▦ ${window.TKDateWheel.formatLabel(window.TKDateWheel.parseIso(draft.entry_date))}</button>
    </div>
    <label>Category</label>
    <select id="f-category" aria-label="Category">
      <option value="" ${categorySelected ? '' : 'selected'}>Select category</option>
      ${Object.keys(CAT_LABEL).map((k) => `<option value="${k}" ${categorySelected && k === draft.category ? 'selected' : ''}>${CAT_ICON[k]} ${CAT_LABEL[k]}</option>`).join('')}
    </select>
    <label id="split-label">Split (${includedCount()})</label>
    <div class="splithead">
      <select id="f-split-type">
        ${[['shares', 'Shares'], ['equal', 'Equal'], ['exact', 'Exact ₹'], ['percent', 'Percent %']]
          .map(([k, label]) => `<option value="${k}" ${k === draft.split_type ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <button class="iconbtn" id="f-people" title="Who is included">👥</button>
      <button class="iconbtn text" id="f-equal">${draft.split_type === 'shares' ? 'Clear' : 'Split equally'}</button>
    </div>
    <div id="member-rows">
      ${draft.rows.map((r, i) => {
        const m = members.find((x) => x.id === r.member_id);
        const leftVal = draft.split_type === 'percent' ? r.percent : r.shares;
        const off = !r.included || (draft.split_type === 'shares' && !(Number(r.shares) > 0));
        const leftBox = draft.split_type === 'shares'
          ? `<div class="stepper">
              <button type="button" class="stepbtn" data-step="-1" data-row="${i}" aria-label="One share less for ${esc(m.name)}">−</button>
              <input data-row="${i}" data-field="left" inputmode="decimal" value="${Number(r.shares) || 0}x" aria-label="shares for ${esc(m.name)}">
              <button type="button" class="stepbtn" data-step="1" data-row="${i}" aria-label="One share more for ${esc(m.name)}">+</button>
            </div>`
          : `<input data-row="${i}" data-field="left" inputmode="decimal" ${r.included ? '' : 'disabled'}
              value="${draft.split_type === 'equal' ? 1 : leftVal}" aria-label="shares">`;
        return `<div class="memberrow ${draft.split_type === 'shares' ? 'shares' : ''} ${off ? 'off' : ''}" data-member-row="${i}">
          <div class="mname">${esc(m.name)}${m.id === state.me.id ? ' (you)' : ''}</div>
          ${leftBox}
          <div class="amtbox"><span>₹</span><input data-row="${i}" data-field="exact" data-calc inputmode="decimal" autocomplete="off" ${off ? 'disabled' : ''}
            value="${(out.get(r.member_id) / 100).toFixed(2)}" aria-label="rupees"></div>
        </div>`;
      }).join('')}
    </div>
    <p class="muted" id="split-status">${error ? '⚠️ ' + esc(error)
      : (calcPaise(draft.amount) > 0
        ? `Shares are shown above · total ${rs(calcPaise(draft.amount))} ✓`
        : 'Enter an amount and it splits automatically')}</p>
    ${editing ? '<button class="btn danger" id="f-delete" style="width:100%">Delete this entry</button>' : ''}
    <div class="calcbar" id="calc-bar" hidden>
      <div class="calcbar-top"><span class="calcbar-preview" id="calc-preview"></span>
        <button type="button" class="calc-done" id="calc-done">Done</button></div>
      <div class="calcbar-ops">
        ${['+', '−', '×', '÷', '='].map((op) =>
          `<button type="button" class="calc-op" data-op="${op}" aria-label="${op === '=' ? 'Equals' : 'Operator ' + op}">${op}</button>`).join('')}
      </div>
    </div>
    `);
    bind();
  }

  function bind() {
    document.getElementById('sheet-x').onclick = closeSheet;
    $app.ownerDocument.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { draft.type = b.dataset.type; draw(); });
    const desc = document.getElementById('f-desc');
    desc.oninput = () => {
      draft.description = desc.value;
      if (!categoryTouched) {
        draft.category = suggestCategory(desc.value);
        categorySelected = draft.category !== 'other';
        document.getElementById('cat-icon').textContent = CAT_ICON[draft.category];
        document.getElementById('f-category').value = categorySelected ? draft.category : '';
      }
    };
    const scanBill = document.getElementById('f-scan-bill');
    if (scanBill) scanBill.onclick = () => chooseScanSource(runScan);
    const photoAdd = document.getElementById('f-photo-add');
    if (photoAdd) photoAdd.onclick = () => chooseScanSource(attachPhoto, 'Upload Bill');
    const photoChange = document.getElementById('f-photo-change');
    if (photoChange) photoChange.onclick = () => chooseScanSource(attachPhoto, 'Upload Bill');
    const photoRemove = document.getElementById('f-photo-remove');
    if (photoRemove) photoRemove.onclick = () => { entryPhoto = editing ? 'removed' : null; draw(); };
    const scanCancel = document.getElementById('scan-cancel');
    if (scanCancel) scanCancel.onclick = () => { if (scan.cancel) scan.cancel(); };
    document.querySelectorAll('[data-cand]').forEach((b) => {
      b.onclick = () => {
        draft.amount = (Number(b.dataset.cand) / 100).toFixed(2);
        scan.message = `Total ${rs(Number(b.dataset.cand))} selected — please check, then tap Save.`;
        draw();
      };
    });
    document.getElementById('f-inr').onclick = () => toast('Only INR (₹) for now');
    document.getElementById('f-amount').oninput = (e) => { draft.amount = e.target.value; refreshRows(); updateCalcHint(); };
    bindCalcBar();
    document.getElementById('f-payer').onchange = (e) => {
      draft.payer_id = e.target.value;
      const p = members.find((m) => m.id === draft.payer_id);
      const av = document.getElementById('payer-avatar');
      if (av) av.textContent = initials(p?.name || '');
    };
    document.getElementById('f-date-btn').onclick = () => openDateWheelPicker({
      label: 'Entry Date', value: draft.entry_date, removeLabel: 'Today',
      onApply: (iso) => { draft.entry_date = iso; draw(); },
      onRemove: () => { draft.entry_date = today(); draw(); } });
    document.getElementById('f-category').onchange = (e) => {
      if (!e.target.value) { categorySelected = false; return; }
      draft.category = e.target.value; categoryTouched = true; categorySelected = true;
      document.getElementById('cat-icon').textContent = CAT_ICON[draft.category];
    };
    document.getElementById('f-split-type').onchange = (e) => { draft.split_type = e.target.value; draw(); };
    document.getElementById('f-equal').onclick = () => {
      // Clear (Shares mode) / Split equally: back to 1x each, everyone in.
      draft.split_type = 'shares';
      draft.rows.forEach((r) => { r.included = true; r.shares = 1; r.exact = 0; });
      draw();
    };
    document.querySelectorAll('[data-step]').forEach((b) => {
      b.onclick = () => {
        const row = draft.rows[Number(b.dataset.row)];
        const current = row.included ? (Number(row.shares) || 0) : 0;
        const next = Math.max(0, current + Number(b.dataset.step));
        row.shares = next;
        row.included = next > 0;
        refreshStepper(Number(b.dataset.row));
      };
    });
    document.getElementById('f-people').onclick = () => toast('Tap a member name to include or exclude them');
    document.querySelectorAll('.memberrow .mname').forEach((el, i) => {
      el.style.cursor = 'pointer';
      el.title = 'Tap to include or exclude';
      el.onclick = () => {
        const r = draft.rows[i];
        if (r.included && draft.split_type === 'shares' && !(Number(r.shares) > 0)) { r.shares = 1; }
        else r.included = !r.included;
        if (r.included && draft.split_type === 'shares' && !(Number(r.shares) > 0)) r.shares = 1;
        draw();
      };
    });
    document.querySelectorAll('[data-row]').forEach((input) => {
      input.oninput = () => {
        const row = draft.rows[Number(input.dataset.row)];
        if (input.dataset.field === 'left') {
          if (draft.split_type === 'percent') row.percent = input.value;
          else {
            row.shares = String(input.value).replace(/x$/i, '');
            if (draft.split_type === 'equal') draft.split_type = 'shares';
            if (draft.split_type === 'shares') row.included = Number(row.shares) > 0;
          }
          refreshRows(input);
          syncRowState(Number(input.dataset.row));
        } else {
          row.exact = input.value;
          if (draft.split_type !== 'exact') {
            // ₹ box badla = exact split; baaki rows ke current ₹ exact ban jate hain
            const { out } = computePreview();
            draft.rows.forEach((r) => { if (r !== row) r.exact = (out.get(r.member_id) / 100).toFixed(2); });
            draft.split_type = 'exact';
            document.getElementById('f-split-type').value = 'exact';
          }
          refreshRows(input);
          updateCalcHint();
        }
      };
    });
    document.getElementById('sheet-save').onclick = save;
    const del = document.getElementById('f-delete');
    if (del) del.onclick = async () => {
      if (!await confirmDialog({ title: 'Delete this entry?',
        body: 'It will stay in History.', confirmLabel: 'Delete', danger: true })) return;
      if (existing.pending) {
        await queueDelete(existing.client_uuid);
        closeSheet(); render();
        toast('Offline entry removed');
        return;
      }
      if (!requireOnline('Deleting a synced entry')) return;
      try {
        await api(`/api/lists/${d.list.id}/entries/${existing.id}`, { method: 'DELETE' });
        closeSheet();
        await openList(d.list.id); render();
        toast('Entry deleted');
      } catch (e) { toast(e.message); }
    };
  }

  function syncRowState(i) {
    const row = draft.rows[i];
    const el = document.querySelector(`[data-member-row="${i}"]`);
    if (!el) return;
    const off = !row.included || (draft.split_type === 'shares' && !(Number(row.shares) > 0));
    el.classList.toggle('off', off);
    const exact = el.querySelector('[data-field="exact"]');
    if (exact) exact.disabled = off;
    const label = document.getElementById('split-label');
    if (label) label.textContent = `Split (${includedCount()})`;
  }

  function refreshStepper(i) {
    const row = draft.rows[i];
    const input = document.querySelector(`input[data-row="${i}"][data-field="left"]`);
    if (input) input.value = `${Number(row.shares) || 0}x`;
    syncRowState(i);
    refreshRows();
  }

  function refreshRows(exceptInput = null) {
    const { out, error } = computePreview();
    document.querySelectorAll('[data-row]').forEach((input) => {
      if (input === exceptInput) return;
      const row = draft.rows[Number(input.dataset.row)];
      if (input.dataset.field === 'exact') input.value = (out.get(row.member_id) / 100).toFixed(2);
    });
    const status = document.getElementById('split-status');
    if (status) status.textContent = error ? '⚠️ ' + error
      : (calcPaise(draft.amount) > 0 ? `Total ${rs(calcPaise(draft.amount))} ✓` : 'Enter an amount and it splits automatically');
  }


  // ---------- SPLIT RECEIPT (itemised scan, v1.10) ----------
  function receiptCompute() {
    if (!receiptSplit || !window.TKReceipt) return null;
    return window.TKReceipt.computeItemSplit({
      items: receiptSplit.items, charges: receiptSplit.charges,
      total_paise: receiptSplit.total_paise,
      member_ids: members.map((m) => m.id), payer_id: receiptSplit.payer_id,
    });
  }
  function openSplitReceipt(parsed) {
    receiptSplit = {
      merchant: parsed.description || 'Bill expense',
      date: parsed.date || draft.entry_date || today(),
      category: parsed.category && parsed.category !== 'other' ? parsed.category : 'khana',
      payer_id: draft.payer_id || state.me.id,
      total_paise: parsed.amount_paise,
      subtotal_paise: parsed.subtotal_paise ?? null,
      items: parsed.items.map((i) => ({ ...i, selected: i.selected !== false, assigned_member_ids: members.map((m) => m.id) })),
      charges: (parsed.charges || []).map((c) => ({ ...c })),
      candidates: parsed.candidates || [],
    };
    receiptEdit = false; receiptExpanded = -1;
    drawSplitReceipt();
  }
  function receiptWarnHtml() {
    const c = receiptCompute();
    if (!c || c.mismatch_paise === 0) return '';
    const rounding = Math.abs(c.mismatch_paise) <= 100;
    return `<div class="receipt-warn" id="receipt-warn">ⓘ <b>Check the items.</b> ${rounding
      ? `Items + charges = ${rs(c.computed_total_paise)}, receipt total = ${rs(c.total_paise)} — ${rsSigned(c.mismatch_paise)} rounding difference.`
      : `They don't add up to the total on the receipt. Items + charges = ${rs(c.computed_total_paise)}, receipt total = ${rs(c.total_paise)} (difference ${rsSigned(c.mismatch_paise)}). Tap any amount to fix it.`}</div>`;
  }
  function receiptTotalsHtml() {
    const c = receiptCompute();
    if (!c) return '';
    const selectedCount = receiptSplit.items.filter((i) => i.selected).length;
    const mismatch = c.mismatch_paise;
    return `
      ${receiptWarnHtml()}
      <div class="receipt-subtotal"><span>Subtotal${receiptSplit.subtotal_paise && receiptSplit.subtotal_paise !== c.items_total_paise ? ` (receipt ${rs(receiptSplit.subtotal_paise)})` : ''}</span><b>${rs(c.items_total_paise)}</b></div>
      <div class="receipt-preview" id="receipt-preview">
        ${c.member_totals.map((m) => {
          const member = members.find((x) => x.id === m.member_id);
          return `<span class="memberbal">${esc(member?.name || '')}${m.member_id === state.me.id ? ' (you)' : ''} <b>${rs(m.total_paise)}</b></span>`;
        }).join('')}
      </div>
      <p class="muted receipt-totals-note">${selectedCount}/${receiptSplit.items.length} items selected · taxes/tip split by items · unselected items are borne by the payer</p>`;
  }
  function drawSplitReceipt() {
    if (!receiptSplit) return draw();
    const c = receiptCompute();
    const selectedCount = receiptSplit.items.filter((i) => i.selected).length;
    sheet(`
    <div class="sheethead receipt-head">
      <button class="round" id="receipt-x" aria-label="Back to entry">✕</button>
      <div class="title">Split receipt</div>
      <button class="receipt-editbtn" id="receipt-edit" aria-label="${receiptEdit ? 'Done editing items' : 'Edit items'}">${receiptEdit ? '✓ Done' : '✎ Edit items'}</button>
    </div>
    <div class="receipt-merchant receipt-summary-card">
      <span class="receipt-summary-ic" aria-hidden="true">${CAT_ICON[receiptSplit.category] || '🧾'}</span>
      <div class="grow">
        <span class="receipt-summary-label">Merchant</span>
        ${receiptEdit
          ? `<input id="receipt-merchant" class="receipt-editable" value="${esc(receiptSplit.merchant)}" aria-label="Merchant" title="Tap to edit merchant">`
          : `<b class="receipt-merchant-name">${esc(receiptSplit.merchant)}</b>`}
        <div class="muted receipt-summary-meta">Paid by
          <select id="receipt-payer" aria-label="Paid by">
            ${members.map((m) => `<option value="${m.id}" ${m.id === receiptSplit.payer_id ? 'selected' : ''}>${m.id === state.me.id ? 'You' : esc(m.name)}</option>`).join('')}
          </select>
          <button type="button" id="receipt-date-btn" class="date-wheel-btn" aria-label="Receipt date" aria-haspopup="dialog">${window.TKDateWheel.formatLabel(window.TKDateWheel.parseIso(receiptSplit.date))}</button> · INR
        </div>
      </div>
      <span class="receipt-summary-total"><small>Receipt total</small><b class="receipt-total-head">${rs(receiptSplit.total_paise)}</b></span>
    </div>
    <div id="receipt-totals">${receiptTotalsHtml()}</div>
    <h3 class="receipt-h">Select items to split</h3>
    <p class="muted receipt-edit-hint"><span aria-hidden="true">✎</span> Tap any name, qty or ₹ amount to edit it.</p>
    <label class="receipt-selectall">
      <input type="checkbox" id="receipt-select-all" ${selectedCount === receiptSplit.items.length ? 'checked' : ''}>
      <span>Select all (${selectedCount}/${receiptSplit.items.length})</span>
    </label>
    <div class="receipt-items">
      ${receiptSplit.items.map((item, i) => `
      <div class="receipt-item receipt-item-card ${item.selected ? 'selected' : 'off'}">
        <div class="receipt-item-main">
          <input type="checkbox" data-receipt-select="${i}" ${item.selected ? 'checked' : ''} aria-label="Select ${esc(item.name)}">
          <input class="receipt-qty receipt-editable" data-receipt-field="qty" data-receipt-item="${i}" inputmode="decimal" value="${item.qty}" aria-label="Quantity" title="Tap to edit quantity">
          <input class="receipt-name receipt-editable" data-receipt-field="name" data-receipt-item="${i}" value="${esc(item.name)}" aria-label="Item name" title="Tap to edit item name">
          <span class="amtbox receipt-amt"><span>₹</span><input class="receipt-editable" data-receipt-field="amount" data-receipt-item="${i}" data-calc inputmode="decimal" autocomplete="off" value="${(item.amount_paise/100).toFixed(2)}" aria-label="Item amount" title="Tap to edit amount"></span>
          ${receiptEdit ? `<button class="iconbtn receipt-del" data-receipt-delete="${i}" aria-label="Delete item">🗑</button>` : ''}
        </div>
        ${receiptExpanded === i ? `
        <div class="receipt-assign">
          <span class="muted">Who shares this?</span>
          <div class="friendchips">
            ${members.map((m) => `<button class="friendchip receipt-assign-chip ${item.assigned_member_ids.includes(m.id) ? 'on' : ''}"
              data-receipt-assign="${i}" data-member="${m.id}" aria-pressed="${item.assigned_member_ids.includes(m.id)}">
              <span class="avatar">${esc(initials(m.name))}</span><span>${esc(m.name)}${m.id === state.me.id ? ' (you)' : ''}</span>${item.assigned_member_ids.includes(m.id) ? '<span class="receipt-assign-tick" aria-hidden="true">✓</span>' : ''}
            </button>`).join('')}
          </div>
        </div>` : ''}
        ${receiptExpanded !== i ? `<button class="receipt-shared muted" data-receipt-expand="${i}">Shared by ${item.assigned_member_ids.length === members.length ? 'everyone' : item.assigned_member_ids.map((id) => esc(members.find((m)=>m.id===id)?.name || '')).join(', ') || 'no one'} · tap to change</button>` : ''}
      </div>`).join('')}
    </div>
    <button class="btn secondary" id="receipt-add-item" style="width:100%;margin:8px 0">+ Add item</button>
    <div class="receipt-charges">
      ${receiptSplit.charges.map((charge, i) => `
      <div class="receipt-charge receipt-charge-card">
        <div class="grow"><b>${receiptEdit ? `<input data-receipt-charge-label="${i}" value="${esc(charge.label)}" aria-label="Charge label">` : esc(charge.label)}</b>
          <div class="muted">Split by items</div></div>
        <span class="amtbox receipt-amt"><span>₹</span><input data-receipt-charge="${i}" data-calc inputmode="decimal" autocomplete="off"
          value="${(charge.amount_paise/100).toFixed(2)}" aria-label="${esc(charge.label)} amount"></span>
        ${receiptEdit ? `<button class="iconbtn receipt-del" data-receipt-charge-delete="${i}" aria-label="Delete charge">🗑</button>` : ''}
      </div>`).join('')}
    </div>
    <div class="receipt-actions">
      <button class="btn secondary" id="receipt-add-tip">+ Tip, VAT …</button>
      <button class="btn" id="receipt-continue">Continue</button>
    </div>
    <div id="receipt-warn-bottom">${receiptWarnHtml()}</div>
    <div class="receipt-footer receipt-footer-card">
      <span>Total</span>
      <span class="amtbox receipt-amt"><span>₹</span><input id="receipt-total" data-calc inputmode="decimal" autocomplete="off"
        value="${(receiptSplit.total_paise/100).toFixed(2)}" aria-label="Receipt total"></span>
    </div>
    <p class="muted">Photo stayed on your phone, not uploaded. Continue fills the entry with exact item shares — check, then tap Save.</p>
    `);
    bindSplitReceipt();
  }
  function refreshReceiptTotals() {
    const el = document.getElementById('receipt-totals');
    if (el) el.innerHTML = receiptTotalsHtml();
    const head = document.querySelector('.receipt-total-head');
    if (head) head.textContent = rs(receiptSplit.total_paise);
    const bottom = document.getElementById('receipt-total');
    if (bottom && document.activeElement !== bottom) bottom.value = (receiptSplit.total_paise / 100).toFixed(2);
    const warnBottom = document.getElementById('receipt-warn-bottom');
    if (warnBottom) warnBottom.innerHTML = receiptWarnHtml();
  }
  function bindSplitReceipt() {
    document.getElementById('receipt-x').onclick = () => { receiptSplit = null; draw(); };
    document.getElementById('receipt-edit').onclick = () => { receiptEdit = !receiptEdit; drawSplitReceipt(); };
    document.getElementById('receipt-payer').onchange = (e) => { receiptSplit.payer_id = e.target.value; refreshReceiptTotals(); };
    document.getElementById('receipt-date-btn').onclick = () => openDateWheelPicker({
      label: 'Receipt Date', value: receiptSplit.date, removeLabel: 'Today',
      onApply: (iso) => { receiptSplit.date = iso; drawSplitReceipt(); },
      onRemove: () => { receiptSplit.date = today(); drawSplitReceipt(); } });
    const merchant = document.getElementById('receipt-merchant');
    if (merchant) merchant.oninput = () => { receiptSplit.merchant = merchant.value; };
    const selectAll = document.getElementById('receipt-select-all');
    selectAll.indeterminate = receiptSplit.items.some((i) => i.selected) && receiptSplit.items.some((i) => !i.selected);
    selectAll.onchange = () => { receiptSplit.items.forEach((i) => { i.selected = selectAll.checked; }); drawSplitReceipt(); };
    document.querySelectorAll('[data-receipt-select]').forEach((box) => {
      box.onchange = () => { receiptSplit.items[Number(box.dataset.receiptSelect)].selected = box.checked; drawSplitReceipt(); };
    });
    document.querySelectorAll('[data-receipt-expand]').forEach((btn) => {
      btn.onclick = () => { const i = Number(btn.dataset.receiptExpand); receiptExpanded = receiptExpanded === i ? -1 : i; drawSplitReceipt(); };
    });
    document.querySelectorAll('[data-receipt-assign]').forEach((btn) => {
      btn.onclick = () => {
        const item = receiptSplit.items[Number(btn.dataset.receiptAssign)];
        const id = btn.dataset.member;
        item.assigned_member_ids = item.assigned_member_ids.includes(id)
          ? item.assigned_member_ids.filter((x) => x !== id)
          : [...item.assigned_member_ids, id];
        if (!item.assigned_member_ids.length) item.assigned_member_ids = members.map((m) => m.id);
        drawSplitReceipt();
      };
    });
    document.querySelectorAll('[data-receipt-field]').forEach((input) => {
      input.oninput = () => {
        const item = receiptSplit.items[Number(input.dataset.receiptItem)];
        if (input.dataset.receiptField === 'name') item.name = input.value;
        if (input.dataset.receiptField === 'qty') item.qty = Math.max(0, Number(input.value) || 0);
        if (input.dataset.receiptField === 'amount') item.amount_paise = calcPaise(input.value);
        refreshReceiptTotals();
      };
    });
    document.querySelectorAll('[data-receipt-delete]').forEach((btn) => {
      btn.onclick = () => { receiptSplit.items.splice(Number(btn.dataset.receiptDelete), 1); drawSplitReceipt(); };
    });
    const addItem = document.getElementById('receipt-add-item');
    if (addItem) addItem.onclick = () => {
      receiptSplit.items.push({ name: 'New item', qty: 1, rate_paise: 0, amount_paise: 0, selected: true, assigned_member_ids: members.map((m) => m.id) });
      drawSplitReceipt();
      setTimeout(() => document.querySelector('[data-receipt-field="name"][data-receipt-item="' + (receiptSplit.items.length - 1) + '"]')?.select(), 60);
    };
    document.querySelectorAll('[data-receipt-charge]').forEach((input) => {
      input.oninput = () => {
        const charge = receiptSplit.charges[Number(input.dataset.receiptCharge)];
        const value = calcPaise(input.value);
        charge.amount_paise = charge.kind === 'discount' ? -Math.abs(value) : value;
        refreshReceiptTotals();
      };
    });
    document.querySelectorAll('[data-receipt-charge-label]').forEach((input) => {
      input.oninput = () => { receiptSplit.charges[Number(input.dataset.receiptChargeLabel)].label = input.value; };
    });
    document.querySelectorAll('[data-receipt-charge-delete]').forEach((btn) => {
      btn.onclick = () => { receiptSplit.charges.splice(Number(btn.dataset.receiptChargeDelete), 1); drawSplitReceipt(); };
    });
    document.getElementById('receipt-add-tip').onclick = () => {
      receiptSplit.charges.push({ kind: 'tip', label: 'Tip', amount_paise: 0 });
      receiptEdit = true; drawSplitReceipt();
      setTimeout(() => document.querySelector('[data-receipt-charge="' + (receiptSplit.charges.length - 1) + '"]')?.focus(), 60);
    };
    document.getElementById('receipt-total').oninput = (e) => { receiptSplit.total_paise = calcPaise(e.target.value); refreshReceiptTotals(); };
    document.getElementById('receipt-continue').onclick = () => {
      if (!receiptSplit.items.some((i) => i.selected)) return toast('Select at least one item');
      if (!receiptSplit.total_paise || receiptSplit.total_paise <= 0) return toast('Enter the receipt total');
      const computed = receiptCompute();
      if (computed.member_totals.some((m) => m.total_paise < 0)) return toast('A member share is negative — check discount/items');
      draft.type = 'expense';
      draft.description = receiptSplit.merchant.trim() || 'Bill expense';
      draft.amount = (receiptSplit.total_paise / 100).toFixed(2);
      draft.category = receiptSplit.category || 'khana';
      categoryTouched = true; categorySelected = true;
      draft.payer_id = receiptSplit.payer_id;
      draft.entry_date = receiptSplit.date || today();
      draft.split_type = 'exact';
      draft.rows = members.map((m) => {
        const total = computed.member_totals.find((x) => x.member_id === m.id)?.total_paise || 0;
        return { member_id: m.id, included: total !== 0, shares: 1, exact: (total / 100).toFixed(2), percent: 0 };
      });
      scan.state = 'done';
      scan.candidates = receiptSplit.candidates || [];
      scan.message = `Items split ready — total ${rs(receiptSplit.total_paise)}. Check exact shares, then tap Save.`;
      receiptSplit = null;
      draw();
    };
    bindCalcBar();
  }

  async function runScan(file) {
    if (!isOnline() && !window.Tesseract) {
      scan.state = 'error';
      scan.message = 'Scanner needs internet the first time. Enter it manually — it will sync later.';
      draw();
      return;
    }
    // Crop step first (drag corners / Full photo), then OCR the warped receipt.
    const cropped = await new Promise((resolve) => {
      openReceiptCrop(file, resolve, () => resolve(null));
    });
    if (!cropped) { draw(); return; }
    attachPhoto(cropped, { alreadyCropped: true }); // scan crop ho chuka, dobara nahi
    scan.state = 'scanning'; scan.progress = 2; scan.message = 'Scanning your receipt…';
    draw();
    try {
      const parsed = await scanReceiptFile(cropped, (pct, text) => {
        scan.progress = pct; scan.message = text;
        const bar = document.getElementById('scan-bar');
        const label = document.getElementById('scan-text');
        if (bar) bar.style.width = pct + '%';
        if (label) label.textContent = text;
      }, (cancelFn) => { scan.cancel = cancelFn; });
      if (!parsed.ok) {
        scan.state = 'error';
        scan.message = 'Could not find the total on this bill. Try a clearer photo, or enter it manually.';
        draw();
        return;
      }
      if (parsed.items && parsed.items.length >= 2) {
        scan.state = 'done';
        openSplitReceipt(parsed);
        return;
      }
      // Fallback: total-only scan flow when items could not be read.
      draft.type = 'expense';
      draft.amount = (parsed.amount_paise / 100).toFixed(2);
      draft.description = parsed.description || 'Bill expense';
      if (parsed.date) draft.entry_date = parsed.date;
      if (parsed.category && parsed.category !== 'other') {
        draft.category = parsed.category;
        categoryTouched = true; categorySelected = true;
      }
      scan.state = 'done';
      scan.candidates = parsed.candidates || [];
      scan.message = `Total ${rs(parsed.amount_paise)} detected — please check`
        + (parsed.description ? ` · ${parsed.description}` : '')
        + (parsed.date ? ` · ${fmtDate(parsed.date)}` : '')
        + '. Compressed photo will save with the entry. Tap ✓ to save.';
      draw();
    } catch (err) {
      scan.state = 'error';
      scan.message = SCAN_ERRORS[err?.code] || SCAN_ERRORS.ocr;
      draw();
    } finally {
      scan.cancel = null;
    }
  }

  let saving = false;
  function setSavingUI(on) {
    const b = document.getElementById('sheet-save');
    if (!b) return;
    b.disabled = on;
    b.classList.toggle('saving', on);
    b.textContent = on ? 'Saving…' : 'Save';
    b.setAttribute('aria-label', on ? 'Saving entry' : 'Save entry');
  }
  // Category na chuni ho to Save par picker khulta hai; chun-te hi save.
  function openCategoryPicker() {
    document.getElementById('category-picker')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'category-picker';
    wrap.className = 'category-picker';
    wrap.innerHTML = `<div class="category-picker-panel" role="dialog" aria-modal="true" aria-label="Select category">
      <div class="category-picker-head"><b>Select category</b>
        <button type="button" class="round" id="category-picker-x" aria-label="Close category picker">✕</button></div>
      <div class="category-grid">
        ${Object.keys(CAT_LABEL).map((k) => `<button type="button" class="category-choice" data-category-choice="${k}">
          <span>${CAT_ICON[k]}</span><span>${CAT_LABEL[k]}</span></button>`).join('')}
      </div></div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('#category-picker-x').onclick = close;
    wrap.querySelectorAll('[data-category-choice]').forEach((btn) => {
      btn.onclick = () => {
        draft.category = btn.dataset.categoryChoice;
        categoryTouched = true; categorySelected = true;
        const select = document.getElementById('f-category');
        if (select) select.value = draft.category;
        const icon = document.getElementById('cat-icon');
        if (icon) icon.textContent = CAT_ICON[draft.category];
        close();
        save();
      };
    });
  }
  async function save() {
    if (saving) return;
    saving = true; setSavingUI(true); // pehle tap par hi band — double tap duplicate nahi
    const stop = (msg) => { saving = false; setSavingUI(false); if (msg) toast(msg); };
    // Pending hisaab pehle pakka karo — expression kabhi save nahi hota,
    // offline queue me bhi sirf final amount jata hai.
    for (const input of document.querySelectorAll('[data-calc]')) {
      if (!evaluateCalcField(input)) { stop(); input.focus(); return; }
    }
    const amountPaise = calcPaise(draft.amount);
    if (!draft.description.trim()) return stop('Enter a description');
    if (!amountPaise) return stop('Enter an amount');
    const { error } = computePreview();
    if (error) return stop(error);
    if (!categorySelected) { stop(); openCategoryPicker(); return; }
    const parts = draft.rows.filter((r) => r.included).map((r) => ({
      member_id: r.member_id,
      shares: Number(r.shares) || 0,
      percent: Number(r.percent) || 0,
      exact_paise: calcPaise(r.exact),
    }));
    const payload = {
      type: draft.type, description: draft.description.trim(), amount_paise: amountPaise,
      category: draft.category, payer_id: draft.payer_id, entry_date: draft.entry_date,
      split_type: draft.split_type, parts,
      ...(entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed'
        ? { photo: window.TKPhoto.photoPayload(entryPhoto) }
        : entryPhoto === 'removed' ? { photo: null } : {}),
    };
    const { out } = computePreview();
    const optimistic = (clientUuid) => ({
      id: 'pending-' + clientUuid, client_uuid: clientUuid, pending: true,
      list_id: d.list.id, type: payload.type, description: payload.description,
      amount_paise: amountPaise, category: payload.category, payer_id: payload.payer_id,
      entry_date: payload.entry_date, split_type: payload.split_type,
      has_photo: Boolean(entryPhoto && entryPhoto !== 'removed'),
      photo_data_url: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.data_url : null,
      photo_mime: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.mime : null,
      photo_bytes: entryPhoto && entryPhoto !== 'existing' && entryPhoto !== 'removed' ? entryPhoto.byte_size : null,
      splits: draft.rows.filter((r) => r.included).map((r) => ({
        member_id: r.member_id, amount_paise: out.get(r.member_id) || 0,
        shares: payload.split_type === 'shares' ? Number(r.shares) || 0
          : payload.split_type === 'percent' ? Number(r.percent) || 0 : null,
      })),
    });
    const queueIt = async (clientUuid) => {
      await queuePut({
        client_uuid: clientUuid, list_id: d.list.id, list_name: d.list.name,
        payload, entry: optimistic(clientUuid),
        created_at: Date.now(), retries: 0, status: 'waiting', last_error: '',
      });
      closeSheet(); render(); saveSnapshot();
      toast(isOnline() ? 'Entry added ✓' : 'Saved on this phone ⏳ — will sync when internet returns');
    };
    if (payload.photo) toast('Saving photo…');
    try {
      if (editing && existing?.pending) {
        // Abhi sync nahi hui entry badalna = queue hi badal do.
        const item = state.pending.find((x) => x.client_uuid === existing.client_uuid);
        if (item) {
          item.payload = payload; item.entry = optimistic(existing.client_uuid);
          item.status = 'waiting'; item.last_error = '';
          await queuePut(item);
        }
        closeSheet(); render();
        toast('Updated on this phone ⏳ — will sync when internet returns');
        if (isOnline()) syncPending();
        return;
      }
      if (editing) {
        if (!requireOnline('Editing a synced entry')) return;
        await api(`/api/lists/${d.list.id}/entries/${existing.id}`, { method: 'PATCH', body: payload, timeoutMs: payload.photo ? 60000 : 20000, retries: payload.photo ? 1 : 0 });
        closeSheet();
        await openList(d.list.id); render();
        toast('Entry updated ✓');
        return;
      }
      // Fast save: pehle phone queue me optimistic entry, sheet turant band,
      // sync peeche. Wahi client_uuid server dedupe karta hai.
      saveClientUuid = saveClientUuid || newClientUuid();
      await queueIt(saveClientUuid);
      if (isOnline()) syncPending();
      return;
    } catch (e) { toast(e.message); }
    finally {
      saving = false;
      setSavingUI(false);
    }
  }

  draw();
  if (scanFile) runScan(scanFile);
  else setTimeout(() => document.getElementById('f-desc')?.focus(), 60);
}

// theme + boot
try {
  const saved = localStorage.getItem('tk-theme');
  if (saved) document.documentElement.dataset.theme = saved;
} catch {}
boot();
