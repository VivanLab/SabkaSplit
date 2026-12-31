'use strict';
// Settlement objection UI (ss-v1.12.68 local): immediate Settled cards,
// top objection banner, detail/objection/corrected-payment sheets.
// Money state always comes from the server; this file only renders it and
// sends explicit user actions. Objection notes are escaped before display.
const OBJECTION_REASON_OPTIONS = [
  ['payment_not_received', 'Payment not received'],
  ['wrong_amount', 'Wrong amount'],
  ['wrong_person', 'Wrong person'],
  ['other', 'Other'],
];
const objectionReasonLabel = (reason) =>
  OBJECTION_REASON_OPTIONS.find(([key]) => key === reason)?.[1] || 'Other';
const settlementClientUuid = () => (window.crypto?.randomUUID
  ? window.crypto.randomUUID()
  : `settlement-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const settlementDetailForList = (id) => (state.allDetails || []).find((d) => d.list.id === id)
  || state.listCache?.[id] || (state.list?.list.id === id ? state.list : null);
const activeSettlementObjections = (d) =>
  (d?.settlements || []).filter((s) => s.status === 'disputed'
    && (s.active_objections || []).length);
const settlementMemberName = (members, id) =>
  id === state.me?.id ? 'You' : (members?.find((m) => m.id === id)?.name || 'Deleted user');
const settlementMarkedByText = (members, s) => s.imported
  ? `Imported by ${settlementMemberName(members, s.marked_by_id)}`
  : s.marked_by_id
    ? `Marked by ${settlementMemberName(members, s.marked_by_id)}`
    : 'Marked by unknown member';

function objectionBannerHtml(d) {
  const disputed = activeSettlementObjections(d);
  if (!disputed.length) return '';
  const objectionCount = disputed.reduce(
    (sum, s) => sum + (s.active_objections || []).length, 0);
  const total = disputed.reduce((sum, s) => sum + s.amount_paise, 0);
  const first = disputed[0];
  const firstObjection = first.active_objections[0];
  const objector = settlementMemberName(d.members, firstObjection.objector_id);
  return `<button type="button" class="objection-banner" data-settlement-detail="${d.list.id}|${first.id}"
      aria-label="View ${objectionCount} active settlement objection${objectionCount === 1 ? '' : 's'}">
    <span class="objection-banner-icon" aria-hidden="true">!</span>
    <span class="objection-banner-main">
      <b>${objectionCount} objection${objectionCount === 1 ? '' : 's'} raised · ${rs(total)} reopened</b>
      <span>${esc(objector)}: ${esc(objectionReasonLabel(firstObjection.reason))} · ${esc(settlementMemberName(d.members, first.from_id))} → ${esc(settlementMemberName(d.members, first.to_id))}</span>
      <span>The disputed amount is due again until the objection is resolved. Tap to view.</span>
    </span>
    <span class="objection-banner-chevron" aria-hidden="true">›</span>
  </button>`;
}

function settlementStatusPill(s) {
  const cls = s.status === 'confirmed' ? 'settled'
    : s.status === 'disputed' ? 'disputed'
      : s.status === 'cancelled' || s.status === 'rejected' ? 'cancelled' : 'wait';
  const label = s.status_label || (s.status === 'confirmed' ? 'Settled'
    : s.status === 'disputed' ? 'Objection raised' : s.status);
  return `<span class="settlement-pill ${cls}">${s.status === 'confirmed' ? '✓ ' : s.status === 'disputed' ? '! ' : ''}${esc(label)}</span>`;
}

function settledSettlementCard(d, s, { showList = false, otherOnly = false } = {}) {
  const mine = s.to_id === state.me.id ? 'pos' : s.from_id === state.me.id ? 'neg' : '';
  const word = s.to_id === state.me.id ? 'you receive'
    : s.from_id === state.me.id ? 'you paid' : 'between them';
  const active = s.active_objections || [];
  const firstObjection = active[0];
  const detailKey = `${d.list.id}|${s.id}`;
  const canObject = s.status === 'confirmed' && s.marked_by_id !== state.me.id && !s.my_objection;
  const actionLabel = s.status === 'disputed' || s.my_objection
    ? 'View objection'
    : canObject ? 'Raise objection' : 'View';
  const metaBits = [
    showList ? `List: ${d.list.name}` : '',
    settlementMarkedByText(d.members, s),
    s.created_at ? fmtDateTime(s.created_at) : '',
  ].filter(Boolean);
  return `<div class="card bal-card payment-full-card settled-settlement-card ${s.status === 'disputed' ? 'disputed' : ''}">
    <div class="bal-flow bal-flow-compact">
      <div class="bal-people">${balPerson(d, s.from_id)}<span class="bal-arrow">→</span>${balPerson(d, s.to_id)}</div>
      <div class="bal-amt-wrap">${balAmount(s.amount_paise, mine)}<span class="bal-word">${word}</span></div>
    </div>
    <div class="pay-meta">${metaBits.map((x) => `<span>${esc(x)}</span>`).join('<span aria-hidden="true">·</span>')}</div>
    ${firstObjection ? `<p class="settlement-objection-line"><b>${esc(settlementMemberName(d.members, firstObjection.objector_id))}</b> objected: ${esc(objectionReasonLabel(firstObjection.reason))}${active.length > 1 ? ` · ${active.length} active objections` : ''}. Amount reopened in balances.</p>` : ''}
    <div class="bal-actions settlement-card-actions">
      ${settlementStatusPill(s)}
      <span class="bal-btns">
        <button type="button" class="btn ${canObject && s.status === 'confirmed' ? 'secondary' : 'ghost'} bal-btn" data-settlement-detail="${detailKey}">${actionLabel}</button>
        ${otherOnly ? '' : `<button type="button" class="btn ghost bal-btn" data-copy-amount="${s.amount_paise}">Copy amount</button>`}
      </span>
    </div>
  </div>`;
}

async function refreshAfterSettlement(listId, returnTab = null) {
  if (returnTab === 'payments') {
    await refreshAllLists();
    state.tab = 'payments';
  } else if (returnTab === 'activity') {
    await Promise.all([refreshAllLists(), loadActivity().catch(() => null)]);
    state.tab = 'activity';
  } else {
    await openList(listId);
    state.listTab = 'balance';
  }
  render();
}

async function markSettlementWithWarnings({
  d, fromId, toId, amountPaise, returnTab = null, button = null,
  replacesSettlementId = null, clientUuid = settlementClientUuid(),
} = {}) {
  if (!requireOnline('Marking a payment')) return false;
  const fromName = settlementMemberName(d.members, fromId);
  const toName = settlementMemberName(d.members, toId);
  const corrected = Boolean(replacesSettlementId);
  const warning1 = await confirmDialog({
    title: corrected ? 'Mark corrected payment as settled?' : 'Mark this payment as settled?',
    body: `You are marking ${rs(amountPaise)} from ${fromName} to ${toName} in ${d.list.name} as settled. Only continue if this payment has actually happened.`,
    confirmLabel: 'Yes, payment happened',
    cancelLabel: 'Cancel',
  });
  if (!warning1) return false;
  const warning2 = await confirmDialog({
    title: 'Final confirmation',
    body: `Mark ${rs(amountPaise)} from ${fromName} to ${toName} (${d.list.name}) as settled now? Balances will update immediately. Another member can raise an objection if it is wrong.${corrected ? ' The disputed payment will be cancelled and only this corrected payment will count.' : ''}`,
    confirmLabel: corrected ? 'Mark corrected payment' : 'Mark settled',
    cancelLabel: 'Cancel',
  });
  if (!warning2) return false;
  const oldText = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Marking…'; }
  try {
    await api(`/api/lists/${d.list.id}/settlements`, {
      method: 'POST',
      body: {
        from_id: fromId, to_id: toId, amount_paise: amountPaise,
        client_uuid: clientUuid,
        ...(replacesSettlementId ? { replaces_settlement_id: replacesSettlementId } : {}),
      },
    });
    closeSheet();
    await refreshAfterSettlement(d.list.id, returnTab);
    toast(corrected ? 'Corrected payment settled ✓' : 'Settled ✓');
    return true;
  } catch (e) {
    if (button) { button.disabled = false; button.textContent = oldText; }
    toast(e.message);
    return false;
  }
}

function openMarkSettledSheet(fromId, toId, remainingPaise, { returnTab = null } = {}) {
  const d = state.list;
  if (!d) return;
  let amountPaise = remainingPaise;
  let clientUuid = settlementClientUuid();
  const renderSheet = () => {
    sheet(`
      <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Mark settled</div><span></span></div>
      <p class="sub">${esc(d.list.name)} · Any list member can mark this payment settled. Balances update immediately, and another member can raise an objection if it is wrong.</p>
      <section class="settlement-detail-summary">
        <div class="bal-people">${balPerson(d, fromId)}<span class="bal-arrow">→</span>${balPerson(d, toId)}</div>
        <strong>${rs(amountPaise)}</strong>
        <span>Marked by You · Remaining suggested payment ${rs(remainingPaise)}</span>
      </section>
      <label for="mark-settled-amount">Amount paid</label>
      <input id="mark-settled-amount" type="number" inputmode="decimal" min="1" step="0.01"
        max="${(remainingPaise / 100).toFixed(2)}" value="${(amountPaise / 100).toFixed(2)}">
      <small class="upi-part-help">For a part payment, enter the smaller amount actually paid. The remaining amount will stay due.</small>
      <div class="settlement-sheet-error" id="mark-settled-error" role="alert" hidden></div>
      <button type="button" class="btn settlement-sheet-primary" id="mark-settled-submit">Mark ${rs(amountPaise)} settled</button>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const input = document.getElementById('mark-settled-amount');
    input.onchange = () => {
      const value = Math.round(Number(input.value) * 100);
      const error = document.getElementById('mark-settled-error');
      if (!Number.isInteger(value) || value <= 0 || value > remainingPaise) {
        error.textContent = `Enter an amount up to ${rs(remainingPaise)}.`;
        error.hidden = false;
        return;
      }
      amountPaise = value;
      clientUuid = settlementClientUuid();
      renderSheet();
    };
    document.getElementById('mark-settled-submit').onclick = (event) =>
      markSettlementWithWarnings({
        d, fromId, toId, amountPaise, returnTab,
        button: event.currentTarget, clientUuid,
      });
  };
  renderSheet();
}

function openObjectionSheet(d, settlement, existing = null, { returnTab = null } = {}) {
  const selected = existing?.reason || 'payment_not_received';
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">${existing ? 'Edit objection' : 'Raise objection'}</div><span></span></div>
    <p class="sub">${esc(settlementMemberName(d.members, settlement.from_id))} → ${esc(settlementMemberName(d.members, settlement.to_id))} · <b>${rs(settlement.amount_paise)}</b> · ${esc(d.list.name)}</p>
    <p class="settlement-objection-warning">Raising an objection immediately reopens ${rs(settlement.amount_paise)} in balances until it is withdrawn, accepted or corrected.</p>
    <form id="objection-form">
      <fieldset class="objection-reasons">
        <legend>Reason</legend>
        ${OBJECTION_REASON_OPTIONS.map(([key, label]) => `
          <label class="objection-reason">
            <input type="radio" name="reason" value="${key}" ${key === selected ? 'checked' : ''}>
            <span>${label}</span>
          </label>`).join('')}
      </fieldset>
      <label for="objection-note">Note <span class="muted">(optional)</span></label>
      <textarea id="objection-note" maxlength="300" rows="3" placeholder="Add a short note for the other members">${esc(existing?.note || '')}</textarea>
      <small class="upi-part-help"><span id="objection-note-count">${(existing?.note || '').length}</span>/300 characters</small>
      <div class="settlement-sheet-error" id="objection-error" role="alert" hidden></div>
      <button type="submit" class="btn settlement-sheet-primary" id="objection-submit">${existing ? 'Save objection' : 'Raise objection'}</button>
    </form>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const note = document.getElementById('objection-note');
  note.oninput = () => {
    document.getElementById('objection-note-count').textContent = String(note.value.length);
  };
  document.getElementById('objection-form').onsubmit = async (event) => {
    event.preventDefault();
    if (!requireOnline('Raising an objection')) return;
    const button = document.getElementById('objection-submit');
    const error = document.getElementById('objection-error');
    const reason = event.currentTarget.querySelector('input[name="reason"]:checked')?.value;
    button.disabled = true;
    button.textContent = existing ? 'Saving…' : 'Raising…';
    error.hidden = true;
    try {
      const path = existing
        ? `/api/lists/${d.list.id}/settlements/${settlement.id}/objections/${existing.id}`
        : `/api/lists/${d.list.id}/settlements/${settlement.id}/objections`;
      await api(path, {
        method: existing ? 'PATCH' : 'POST',
        body: { reason, note: note.value.trim() },
      });
      closeSheet();
      await refreshAfterSettlement(d.list.id, returnTab);
      toast(existing ? 'Objection updated' : 'Objection raised · amount reopened');
    } catch (e) {
      button.disabled = false;
      button.textContent = existing ? 'Save objection' : 'Raise objection';
      error.textContent = e.message;
      error.hidden = false;
    }
  };
}

function openCorrectedPaymentSheet(d, settlement, { returnTab = null } = {}) {
  let fromId = settlement.from_id;
  let toId = settlement.to_id;
  let amountPaise = settlement.amount_paise;
  let clientUuid = settlementClientUuid();
  const memberOptions = (selected) => d.members.map((m) =>
    `<option value="${esc(m.id)}" ${m.id === selected ? 'selected' : ''}>${esc(settlementMemberName(d.members, m.id))}</option>`).join('');
  const renderSheet = () => {
    sheet(`
      <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Mark corrected payment</div><span></span></div>
      <p class="sub">Use this only after the correct payment has actually happened. The disputed ${rs(settlement.amount_paise)} payment will be cancelled and only the corrected payment will count.</p>
      <label for="corrected-from">Paid by</label>
      <select id="corrected-from">${memberOptions(fromId)}</select>
      <label for="corrected-to">Received by</label>
      <select id="corrected-to">${memberOptions(toId)}</select>
      <label for="corrected-amount">Correct amount</label>
      <input id="corrected-amount" type="number" inputmode="decimal" min="1" step="0.01" value="${(amountPaise / 100).toFixed(2)}">
      <div class="settlement-sheet-error" id="corrected-error" role="alert" hidden></div>
      <button type="button" class="btn settlement-sheet-primary" id="corrected-submit">Mark corrected payment</button>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const changed = () => { clientUuid = settlementClientUuid(); };
    document.getElementById('corrected-from').onchange = (e) => { fromId = e.target.value; changed(); };
    document.getElementById('corrected-to').onchange = (e) => { toId = e.target.value; changed(); };
    document.getElementById('corrected-amount').onchange = (e) => {
      amountPaise = Math.round(Number(e.target.value) * 100);
      changed();
    };
    document.getElementById('corrected-submit').onclick = async (event) => {
      const error = document.getElementById('corrected-error');
      amountPaise = Math.round(Number(document.getElementById('corrected-amount').value) * 100);
      if (fromId === toId || !Number.isInteger(amountPaise) || amountPaise <= 0) {
        error.textContent = 'Choose two different members and enter a valid amount.';
        error.hidden = false;
        return;
      }
      error.hidden = true;
      await markSettlementWithWarnings({
        d, fromId, toId, amountPaise, returnTab,
        button: event.currentTarget,
        replacesSettlementId: settlement.id,
        clientUuid,
      });
    };
  };
  renderSheet();
}

async function openSettlementDetail(listId, settlementId, { returnTab = null } = {}) {
  if (!requireOnline('Opening this payment')) return;
  const cached = settlementDetailForList(listId);
  const d = cached || state.list;
  sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Settlement</div><span></span></div>
    <p class="sub">Loading payment details…</p>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  try {
    const data = await api(`/api/lists/${listId}/settlements/${settlementId}`);
    const s = data.settlement;
    const members = data.members || d?.members || [];
    const detail = { ...(d || {}), list: d?.list || { id: listId, name: 'List' }, members };
    const objections = s.objections || [];
    const active = objections.filter((o) => o.status === 'active');
    const past = objections.filter((o) => o.status !== 'active');
    const objectionHtml = (o) => `
      <article class="settlement-objection-item ${o.status === 'active' ? 'active' : ''}">
        <div><b>${esc(settlementMemberName(members, o.objector_id))}</b>
          <span>${esc(objectionReasonLabel(o.reason))}</span></div>
        ${o.note ? `<p>${esc(o.note)}</p>` : ''}
        <small>${esc(fmtDateTime(o.created_at))} · ${o.status === 'active' ? 'Active' : o.status === 'withdrawn' ? 'Withdrawn' : 'Resolved'}</small>
      </article>`;
    sheet(`
      <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Settlement</div><span></span></div>
      <section class="settlement-detail-summary">
        <div class="bal-people">${balPerson(detail, s.from_id)}<span class="bal-arrow">→</span>${balPerson(detail, s.to_id)}</div>
        <strong>${rs(s.amount_paise)}</strong>
        <span>${esc(detail.list.name)} · ${esc(settlementMarkedByText(members, s))}</span>
        <span>${esc(fmtDateTime(s.settled_at || s.created_at))}</span>
        ${settlementStatusPill(s)}
      </section>
      ${s.status === 'disputed' ? `<p class="settlement-objection-warning">This amount is reopened in balances until every active objection is withdrawn, or the objection is accepted/corrected.</p>` : ''}
      ${s.status === 'confirmed' && s.marked_by_id === state.me.id ? '<p class="muted">You marked this payment settled. Another list member can raise an objection if it is wrong.</p>' : ''}
      ${s.replaces_settlement_id ? '<p class="muted">This is a corrected payment linked to the cancelled disputed payment.</p>' : ''}
      ${active.length ? `<h3 class="settlement-detail-heading">Active objections (${active.length})</h3>${active.map(objectionHtml).join('')}` : ''}
      ${past.length ? `<h3 class="settlement-detail-heading">Objection history</h3>${past.map(objectionHtml).join('')}` : ''}
      ${(data.history || []).length ? `<h3 class="settlement-detail-heading">Audit history</h3>
        <div class="settlement-audit">${data.history.map((h) => `
          <div><span>${esc(h.summary)}</span><small>${esc(fmtDateTime(h.created_at))}</small></div>`).join('')}</div>` : ''}
      <div class="settlement-sheet-error" id="settlement-detail-error" role="alert" hidden></div>
      <div class="settlement-detail-actions">
        ${s.can_object ? '<button type="button" class="btn secondary" id="settlement-raise">Raise objection</button>' : ''}
        ${s.my_objection ? '<button type="button" class="btn secondary" id="settlement-edit-objection">Edit my objection</button><button type="button" class="btn ghost" id="settlement-withdraw">Withdraw my objection</button>' : ''}
        ${s.can_resolve ? '<button type="button" class="btn" id="settlement-corrected">Mark corrected payment</button><button type="button" class="btn danger" id="settlement-accept">Accept objection & reopen</button>' : ''}
      </div>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const showError = (message) => {
      const error = document.getElementById('settlement-detail-error');
      if (error) { error.textContent = message; error.hidden = false; }
      else toast(message);
    };
    document.getElementById('settlement-raise')?.addEventListener('click', () =>
      openObjectionSheet(detail, s, null, { returnTab }));
    document.getElementById('settlement-edit-objection')?.addEventListener('click', () =>
      openObjectionSheet(detail, s, s.my_objection, { returnTab }));
    document.getElementById('settlement-corrected')?.addEventListener('click', () =>
      openCorrectedPaymentSheet(detail, s, { returnTab }));
    document.getElementById('settlement-withdraw')?.addEventListener('click', async (event) => {
      const ok = await confirmDialog({
        title: 'Withdraw your objection?',
        body: active.length > 1
          ? 'Another objection is still active, so the amount will stay reopened.'
          : 'If no other objection is active, this payment will become Settled again and balances will re-settle.',
        confirmLabel: 'Withdraw objection',
        cancelLabel: 'Cancel',
      });
      if (!ok) return;
      const button = event.currentTarget;
      button.disabled = true; button.textContent = 'Withdrawing…';
      try {
        await api(`/api/lists/${listId}/settlements/${s.id}/objections/${s.my_objection.id}/withdraw`,
          { method: 'POST', body: {} });
        closeSheet();
        await refreshAfterSettlement(listId, returnTab);
        toast('Objection withdrawn');
      } catch (e) {
        button.disabled = false; button.textContent = 'Withdraw my objection';
        showError(e.message);
      }
    });
    document.getElementById('settlement-accept')?.addEventListener('click', async (event) => {
      const warning1 = await confirmDialog({
        title: 'Accept objection & reopen?',
        body: `The disputed ${rs(s.amount_paise)} payment from ${settlementMemberName(members, s.from_id)} to ${settlementMemberName(members, s.to_id)} will be cancelled. The amount will stay due. History will remain visible.`,
        confirmLabel: 'Continue',
        cancelLabel: 'Cancel',
        danger: true,
      });
      if (!warning1) return;
      const warning2 = await confirmDialog({
        title: 'Final confirmation',
        body: 'Accept the objection and reopen this amount? This cannot be silently undone; a correct payment can be marked afterwards.',
        confirmLabel: 'Accept & reopen',
        cancelLabel: 'Cancel',
        danger: true,
      });
      if (!warning2) return;
      const button = event.currentTarget;
      button.disabled = true; button.textContent = 'Reopening…';
      try {
        await api(`/api/lists/${listId}/settlements/${s.id}/accept-objection`,
          { method: 'POST', body: {} });
        closeSheet();
        await refreshAfterSettlement(listId, returnTab);
        toast('Objection accepted · amount reopened');
      } catch (e) {
        button.disabled = false; button.textContent = 'Accept objection & reopen';
        showError(e.message);
      }
    });
  } catch (e) {
    sheet(`<div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
        <div class="title">Settlement</div><span></span></div>
      <p class="settlement-sheet-error" role="alert">${esc(e.message)}</p>`);
    document.getElementById('sheet-x').onclick = closeSheet;
  }
}

function bindSettlementActions(root = document) {
  root.querySelectorAll('[data-settlement-detail]').forEach((button) => {
    button.onclick = () => {
      const [listId, settlementId] = String(button.dataset.settlementDetail || '').split('|');
      const returnTab = state.tab === 'payments' ? 'payments'
        : state.tab === 'activity' ? 'activity' : null;
      openSettlementDetail(listId, settlementId, { returnTab });
    };
  });
  root.querySelectorAll('[data-mark-settled]').forEach((button) => {
    button.onclick = () => {
      const parts = String(button.dataset.markSettled || '').split('|');
      const [listId, fromId, toId, amount] = parts.length === 4
        ? parts : [state.list?.list.id, ...parts];
      const detail = settlementDetailForList(listId);
      if (detail) state.list = detail;
      openMarkSettledSheet(fromId, toId, Number(amount), {
        returnTab: state.tab === 'payments' ? 'payments' : null,
      });
    };
  });
}
