'use strict';
// ---------- ENTRY DETAIL (v1.10.10, LOCAL ONLY) ----------
// Purani entry par click = saved sab kuch read-only, reference jaisa:
// category, title, bada amount, Paid by + date, participants avatar +
// naam + YOU badge + share + ₹. ⋯ menu me Edit / Duplicate / Delete.
const rsExact = (paise) => '₹' + (Math.abs(paise) / 100)
  .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDateTime = (ts) => new Date(ts).toLocaleString('en-IN',
  { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function openEntryDetail(entry) {
  const d = state.list;
  if (!d || !entry) return;
  const ED = window.TKEntryDetail;
  const payerName = entry.payer_id === state.me.id ? 'You' : memberName(entry.payer_id);
  const payerVerb = entry.type === 'income' ? 'Received by' : 'Paid by';
  const viewer = ED.viewerLabel(entry, state.me.id);
  const people = ED.participants(entry, d.members, state.me.id);
  const audit = ED.auditLines(entry).map((line) => {
    const who = line.actor_id
      ? (line.actor_id === state.me.id ? 'You' : memberName(line.actor_id)) : null;
    return line.kind === 'created'
      ? `Added${who ? ' by ' + esc(who) : ''} · ${fmtDateTime(line.at)}`
      : `Last edited · ${fmtDateTime(line.at)}`;
  });
  sheet(`
    <div class="sheethead">
      <button class="round" id="detail-x" aria-label="Close">✕</button>
      <div class="title">${ED.typeLabel(entry.type)} details</div>
      <button class="round" id="detail-menu-btn" aria-label="Entry options" aria-haspopup="menu">⋯</button>
    </div>
    <div class="detail-menu-wrap">
      <div class="detail-menu" id="detail-menu" role="menu" hidden>
        <button data-detail-action="edit" role="menuitem">✎ Edit</button>
        <button data-detail-action="duplicate" role="menuitem">⧉ Duplicate</button>
        <button data-detail-action="share-chat" role="menuitem">💬 Share in chat</button>
        <button data-detail-action="delete" class="danger-item" role="menuitem">🗑 Delete</button>
      </div>
    </div>
    <div class="detail-card detail-hero">
      <div class="detail-cat"><span class="detail-cat-icon">${CAT_ICON[entry.category] || '🧾'}</span>
        <span>${esc(CAT_LABEL[entry.category] || 'Other')}</span>
        <span class="muted">· ${ED.typeLabel(entry.type)} · ${esc(d.list.name)}</span>
        ${entry.pending ? '<span class="pendingbadge">⏳ Waiting to sync</span>' : ''}
      </div>
      <h2 class="detail-title">${esc(entry.description)}</h2>
      <div class="detail-amount">${rsExact(entry.amount_paise)}</div>
      <p class="detail-paid">${payerVerb} <b>${esc(payerName)}</b> on ${fmtDate(entry.entry_date)}</p>
      <div class="detail-viewer ${viewer.tone}">${viewer.label}${viewer.amount_paise ? ' ' + rsExact(viewer.amount_paise) : ''}</div>
      ${entry.has_photo || entry.photo_data_url ? `<button type="button" class="detail-photo" onclick="openPhotoViewer('${entry.photo_data_url || `/api/lists/${d.list.id}/entries/${entry.id}/photo`}')"><img src="${entry.photo_data_url || `/api/lists/${d.list.id}/entries/${entry.id}/photo`}" alt="Receipt photo" loading="lazy"><span class="detail-photo-cap">Receipt photo · tap to open</span></button>` : ''}
    </div>
    <div class="detail-split-head">
      <b>Participants (${people.length})</b>
      <span class="muted">${ED.splitTypeLabel(entry.split_type)}</span>
    </div>
    <div class="detail-people">
      ${people.map((p) => `
      <div class="detail-person">
        ${avatar(p.name)}
        <div class="grow">
          <div class="detail-person-name">${esc(p.name)}
            ${p.is_you ? '<span class="you-badge">YOU</span>' : ''}
            ${p.is_payer ? `<span class="payer-badge">${entry.type === 'income' ? 'RECEIVED' : 'PAID'}</span>` : ''}
          </div>
          <div class="muted">${esc(p.share_label)}</div>
        </div>
        <b class="detail-person-amt">${rsExact(p.amount_paise)}</b>
      </div>`).join('')}
    </div>
    ${audit.length ? `<p class="muted detail-audit">${audit.join('<br>')}</p>` : ''}
    ${entry.pending ? '<p class="muted detail-audit">Saved on this phone — it will sync when internet returns.</p>' : ''}
  `);
  document.getElementById('detail-x').onclick = closeSheet;
  const menu = document.getElementById('detail-menu');
  document.getElementById('detail-menu-btn').onclick = (e) => { menu.hidden = !menu.hidden; if (!menu.hidden) positionMenuPanel(menu, e.currentTarget); };
  menu.querySelectorAll('[data-detail-action]').forEach((btn) => {
    btn.onclick = async () => {
      const action = btn.dataset.detailAction;
      menu.hidden = true;
      if (action === 'edit') { openEntrySheet(entry); return; }
      if (action === 'share-chat') {
        if (entry.pending) { toast('Wait for this entry to sync first'); return; }
        await openChat(d.list.id);
        await sendChatCard({ kind: 'expense', entry_id: entry.id, list_id: d.list.id });
        return;
      }
      if (action === 'duplicate') {
        openEntrySheet(entry, null, { duplicate: true });
        toast('Duplicate ready — date is today, check and tap Save');
        return;
      }
      if (action === 'delete') {
        if (!await confirmDialog({ title: 'Delete this entry?',
          body: 'It will stay in History.', confirmLabel: 'Delete', danger: true })) return;
        if (entry.pending) {
          await queueDelete(entry.client_uuid);
          closeSheet(); render();
          toast('Offline entry removed');
          return;
        }
        if (!requireOnline('Deleting a synced entry')) return;
        try {
          await api(`/api/lists/${d.list.id}/entries/${entry.id}`, { method: 'DELETE' });
          closeSheet();
          await openList(d.list.id); render();
          toast('Entry deleted');
        } catch (e) { toast(e.message); }
      }
    };
  });
}

// Delete list — DO warning. Pehli me poora nuksan saaf, dusri me exact
// list name type karna padega tabhi laal button chalega. Browser popup nahi.
function openDeleteListWarnings() {
  const d = state.list;
  if (!d) return;
  const entryCount = d.summary?.entry_count ?? d.entries.length;
  const unsettled = (d.payments || []).reduce((sum, x) => sum + x.amount_paise, 0);
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Delete this list?</div><span></span></div>
    <p class="sub">You are about to delete <b>${esc(d.list.name)}</b>.</p>
    <div class="warnstats">
      <div><span>Entries</span><b>${entryCount}</b></div>
      <div><span>Members</span><b>${d.members.length}</b></div>
      <div><span>Still unsettled</span><b class="${unsettled ? 'neg' : 'zero'}">${unsettled ? rs(unsettled) : 'Nothing — all settled ✓'}</b></div>
    </div>
    <p class="sub">${unsettled ? `<b class="neg">${rs(unsettled)} is still unsettled in this list.</b> ` : ''}All entries, settlements and history will be deleted for everyone. All ${d.members.length} member(s) will lose access to this list. <b>This cannot be undone.</b></p>
    <div class="confirm-btns">
      <button class="btn secondary" id="delete-cancel">Cancel</button>
      <button class="btn danger-solid" id="delete-continue">Continue</button>
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('delete-cancel').onclick = closeSheet;
  document.getElementById('delete-continue').onclick = () => openDeleteListFinal(d);
}

function openDeleteListFinal(d) {
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="title">Last warning</div><span></span></div>
    <p class="sub">This will permanently delete <b>${esc(d.list.name)}</b> for everyone. There is no undo and no backup in the app.</p>
    <label>Type the list name to confirm: <b>${esc(d.list.name)}</b></label>
    <input id="delete-confirm-name" autocomplete="off" autocapitalize="off" spellcheck="false"
      placeholder="${esc(d.list.name)}">
    <div class="confirm-btns">
      <button class="btn secondary" id="delete-cancel">Cancel</button>
      <button class="btn danger-solid" id="delete-forever" disabled>Delete forever</button>
    </div>`);
  const input = document.getElementById('delete-confirm-name');
  const btn = document.getElementById('delete-forever');
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('delete-cancel').onclick = closeSheet;
  input.oninput = () => { btn.disabled = input.value.trim() !== d.list.name; };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !btn.disabled) btn.click(); };
  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      await api(`/api/lists/${d.list.id}`, { method: 'DELETE', body: { confirm_name: input.value.trim() } });
      closeSheet();
      state.lists = state.lists.filter((l) => l.id !== d.list.id);
      if (state.allDetails) state.allDetails = state.allDetails.filter((x) => x.list.id !== d.list.id);
      state.list = null; state.tab = 'lists'; state.menuOpen = false;
      saveSnapshot(); render();
      toast('List deleted');
      loadLists().then(render).catch(() => {});
    } catch (e) {
      toast(e.message);
      btn.disabled = input.value.trim() !== d.list.name;
      btn.textContent = 'Delete forever';
    }
  };
  setTimeout(() => input.focus(), 80);
}

// Leave list (non-owner): ek saaf confirm. Hisaab baki ho to server rokega.
async function openLeaveListConfirm() {
  const d = state.list;
  if (!d) return;
  const myNet = d.balances.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const balanceLine = myNet === 0
    ? 'Your balance in this list is settled.'
    : `Your balance is ${rs(myNet)} ${myNet > 0 ? 'to receive' : 'to pay'} — settle up first, then leave.`;
  if (!await confirmDialog({ title: `Leave "${d.list.name}"?`,
    body: `${balanceLine} You will lose access to this list and its entries. The list and other members stay as they are.`,
    confirmLabel: 'Leave list', danger: true })) return;
  try {
    await api(`/api/lists/${d.list.id}/leave`, { method: 'POST', body: {} });
    state.lists = state.lists.filter((l) => l.id !== d.list.id);
    if (state.allDetails) state.allDetails = state.allDetails.filter((x) => x.list.id !== d.list.id);
    state.list = null; state.tab = 'lists'; state.menuOpen = false;
    saveSnapshot(); render();
    toast(`You left "${d.list.name}"`);
    loadLists().then(render).catch(() => {});
  } catch (e) { toast(e.message); }
}

function qrSvg(text) {
  if (typeof window.qrcode !== 'function') {
    loadQr().then(() => {
      document.querySelectorAll('.qrbox[data-qr]').forEach((box) => { box.innerHTML = qrSvg(box.dataset.qr); });
    }).catch(() => {});
    return '<p class="muted">Making QR…</p>';
  }
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 8, scalable: true });
  } catch { return '<p class="muted">QR could not be made — copy and send the link instead.</p>'; }
}

async function openPdfReport() {
  const d = mergedListDetail(state.list);
  if (!d) return;
  // PDF seedha naye tab/viewer me khulega — share sheet nahi.
  // Popup blocker se bachne ke liye khaali tab tap ke saath hi (async kaam se
  // pehle) khol lo, PDF bante hi use usi tab me bhej do.
  const win = window.open('', '_blank');
  if (win) {
    try {
      win.document.write('<!doctype html><title>SabkaSplit PDF report</title>' +
        '<p style="font-family:system-ui;padding:24px">Making PDF report…</p>');
      win.document.close();
    } catch { /* kuch browser blob tab me likhne nahi dete — koi baat nahi */ }
  }
  toast('Making PDF report…');
  try {
    await loadPdf();
    const bytes = window.TKPDF.buildListPdfBytes({
      list: d.list, me: state.me, members: d.members, balances: d.balances,
      payments: d.payments, entries: d.entries, summary: d.summary,
      categoryLabels: CAT_LABEL, generatedAt: new Date(),
    });
    const filename = window.TKPDF.pdfFilename(d.list.name, new Date());
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    if (win && !win.closed) {
      win.location.href = url;
    } else {
      // Tab block ho gaya to link-click se naye tab me kholo; wo bhi na ho to
      // usi tab me kholo taaki PDF kam se kam dikhe to sahi.
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener';
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
    }
    // Viewer ko PDF padhne ka waqt do, phir blob URL saaf karo.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('PDF report opened ✓');
  } catch (e) {
    if (win && !win.closed) win.close();
    toast('PDF could not be made — check your internet and try again');
  }
}

// Invite link 72 ghante valid: expiry saaf dikhao, expire ho to copy/QR band.
function inviteExpiryInfo(expiresAt) {
  const exp = Number(expiresAt || 0);
  if (!exp || exp <= Date.now()) return { expired: true, label: 'This invite link has expired.' };
  const when = new Date(exp).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return { expired: false, label: `This link works for 72 hours, until ${when}.` };
}

function openInviteSheet() {
  const d = state.list;
  const link = `${location.origin}/join/${d.list.invite_token}`;
  const myNet = mergedListDetail(d).balances?.find((b) => b.member_id === state.me.id)?.net_paise || 0;
  const balanceText = myNet === 0 ? 'My balance in this list is settled.'
    : myNet > 0 ? `My balance in this list: I am owed ${rs(myNet)}.`
      : `My balance in this list: I owe ${rs(myNet)}.`;
  const expiry = inviteExpiryInfo(d.list.invite_expires_at);
  const shareText = `Join "${d.list.name}" on SabkaSplit. ${balanceText} Invite link (valid 72 hours): ${link}`;
  sheet(`
    <div class="sheethead"><button class="round" id="sheet-x">✕</button>
      <div class="title">Invite people</div><span></span></div>
    <div class="invite-hero">${listBadge(d.list, 'invite-list-badge')}
      <span class="invite-hero-main"><b>${esc(d.list.name)}</b>
      <small>Anyone with this link or QR can create an account and join this list. ${esc(expiry.label)}</small></span></div>
    <div class="qrbox invite-qr" data-qr="${esc(link)}">${qrSvg(link)}</div>
    <div class="invite-link-strip">
      <svg class="invite-link-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5.9"/><path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1L13 18.1"/></svg>
      <input readonly value="${esc(link)}" id="invite-link" aria-label="Invite link">
    </div>
    <div class="invite-actions">
      <button class="btn invite-copy-btn" id="copy-invite" ${expiry.expired ? 'disabled' : ''}>Copy link</button>
      ${expiry.expired
        ? '<button class="btn secondary invite-whatsapp-btn" disabled>WhatsApp</button>'
        : `<a class="btn secondary invite-whatsapp-btn" target="_blank" rel="noopener"
         href="https://wa.me/?text=${encodeURIComponent(shareText)}">WhatsApp</a>`}
    </div>
    <p class="muted invite-note">${expiry.expired && d.list.owner_id !== state.me.id
      ? 'Ask the list creator to make a new invite link.'
      : 'Share it only with your people.'}</p>
    ${d.list.owner_id === state.me.id ? `<button type="button" class="invite-rotate" id="rotate-invite">${expiry.expired ? 'Create a new link (valid 72 hours)' : 'Disable old link, make a new one'}</button>` : ''}
  `);
  document.getElementById('sheet-x').onclick = closeSheet;
  document.getElementById('copy-invite').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied'); }
    catch { document.getElementById('invite-link').select(); toast('Link selected — copy it'); }
  };
  const rot = document.getElementById('rotate-invite');
  if (rot) rot.onclick = async () => {
    if (!await confirmDialog({ title: 'Make a new invite link?',
      body: 'The old invite link will stop working.', confirmLabel: 'New link', danger: true })) return;
    try {
      const rotated = await api(`/api/lists/${d.list.id}/invite/rotate`, { method: 'POST', body: {} });
      state.list.list.invite_token = rotated.invite_token;
      state.list.list.invite_expires_at = rotated.invite_expires_at;
      openInviteSheet(); toast('New link created');
    } catch (e) { toast(e.message); }
  };
}

// UPI link with exact remaining amount prefilled (mirrors src/money.js).
function upiPayLink(upiId, name, amountPaise, note) {
  if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9.-]{1,}$/.test(String(upiId || '').trim())) return null;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) return null;
  const params = new URLSearchParams({
    pa: String(upiId).trim(), pn: String(name || '').trim() || 'SabkaSplit',
    am: (amountPaise / 100).toFixed(2), cu: 'INR',
    tn: String(note || 'SabkaSplit settlement').slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}

function openPaySheet(fromId, toId, remainingPaise, { returnTab = null } = {}) {
  const d = state.list;
  const to = d.members.find((m) => m.id === toId);
  let payPaise = remainingPaise;
  const renderSheet = () => {
    const upiLink = upiPayLink(to?.upi_id, to?.name, payPaise, `SabkaSplit: ${d.list.name} settlement`);
    const partOpen = payPaise !== remainingPaise;
    const receiverMobile = window.TKBalances.normalizeMobileNumber(to?.mobile_number);
    sheet(`
    <div class="settle-sheet">
    <div class="sheethead settle-sheet-head"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="settle-sheet-title"><div class="title">Settle up</div><small>${esc(d.list.name)}</small></div><span></span></div>
    <section class="upi-hero" aria-label="Payment summary">
      <span class="upi-hero-label">Remaining to pay</span>
      <div class="upi-hero-amt">${rs(remainingPaise)}</div>
      <div class="upi-hero-to">${avatar(to?.name || '?')}<span>Pay to <b>${esc(to?.name || '')}</b></span></div>
      <small>Payment goes directly to their bank by UPI. SabkaSplit never holds your money.</small>
    </section>
    ${upiLink ? `
      <section class="upi-qr-section" aria-label="UPI QR code">
        <div class="upi-qr-heading"><b>Scan with any UPI app</b><span>Exact amount prefilled</span></div>
        <div class="qrbox upi-qr-card" data-qr="${esc(upiLink)}">${qrSvg(upiLink)}</div>
        <div class="upi-id-row"><span><small>UPI ID</small><b>${esc(to.upi_id)}</b></span>
          <button type="button" class="btn ghost upi-copy-id" id="copy-pay-upi-id">Copy</button></div>
        <p class="upi-pin-line">
          <svg class="upi-lock-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
          <span>Please verify <b>${rs(payPaise)}</b> and the receiver’s name in your UPI app before entering your PIN.</span></p>
        <p class="upi-scan-instruction">Scan to Pay (100% Safe)</p>
        <p class="muted upi-after-note upi-safety-note">This amount goes directly from one UPI account to the other. SabkaSplit is not involved in the payment, which is why it is 100% safe.</p>
      </section>`
      : `<section class="upi-missing-card" aria-label="UPI ID missing">
         <div class="upi-missing-icon" aria-hidden="true">!</div>
         <div><b>${esc(to?.name || 'They')} has not added a UPI ID yet</b>
         <p>A QR code cannot be created until they add it in Account → Your profile.</p></div>
         <div class="upi-missing-actions">
           <button class="btn secondary" id="ask-upi-sheet">${receiverMobile ? 'Ask on WhatsApp' : 'Copy reminder'}</button>
           <button class="btn ghost" id="copy-amount">Copy amount ${rs(payPaise)}</button>
         </div>
       </section>`}
    <section class="upi-part">
      <button type="button" class="upi-part-toggle" id="pay-amount-toggle" aria-expanded="${partOpen}" aria-controls="pay-amount-wrap">
        <span class="upi-part-main"><b>Change amount for part payment</b><small>Pay less than the full remaining amount</small></span>
        <span class="upi-part-chevron" aria-hidden="true">${partOpen ? '▴' : '▾'}</span></button>
      <div id="pay-amount-wrap" ${partOpen ? '' : 'hidden'}>
        <label for="pay-amount">Amount to pay now</label>
        <input id="pay-amount" type="number" inputmode="decimal" min="1" step="0.01"
          max="${(remainingPaise / 100).toFixed(2)}" value="${(payPaise / 100).toFixed(2)}">
        <small class="upi-part-help">The QR code will update automatically.</small>
      </div>
    </section>
    <div class="upi-mark-head"><span>Already paid?</span></div>
    <button class="btn secondary upi-mark-paid" id="mark-paid">✓ I have paid ${rs(payPaise)} — mark as paid</button>
    <p class="muted upi-after-note">${esc(to?.name || 'The receiver')} will be asked to confirm receipt.
      Any remaining amount will stay here with a new QR code.</p>
    </div>`);
    document.getElementById('sheet-x').onclick = closeSheet;
    const partToggle = document.getElementById('pay-amount-toggle');
    const partWrap = document.getElementById('pay-amount-wrap');
    partToggle.onclick = () => {
      const open = partWrap.hidden;
      partWrap.hidden = !open;
      partToggle.setAttribute('aria-expanded', String(open));
      partToggle.querySelector('.upi-part-chevron').textContent = open ? '▴' : '▾';
      if (open) document.getElementById('pay-amount')?.focus();
    };
    const amt = document.getElementById('pay-amount');
    amt.onchange = () => {
      const v = Math.round(Number(amt.value) * 100);
      if (!Number.isInteger(v) || v <= 0) { toast('Enter a valid amount'); return; }
      if (v > remainingPaise) { toast(`Remaining is only ${rs(remainingPaise)}`); return; }
      payPaise = v; renderSheet();
    };
    const copyBtn = document.getElementById('copy-amount');
    if (copyBtn) copyBtn.onclick = async () => {
      try { await navigator.clipboard.writeText((payPaise / 100).toFixed(2)); toast('Amount copied'); }
      catch { toast('Amount: ' + rs(payPaise)); }
    };
    const copyUpiBtn = document.getElementById('copy-pay-upi-id');
    if (copyUpiBtn) copyUpiBtn.onclick = async () => {
      try { await navigator.clipboard.writeText(to.upi_id); toast('UPI ID copied'); }
      catch { toast('UPI ID: ' + to.upi_id); }
    };
    const askUpiBtn = document.getElementById('ask-upi-sheet');
    if (askUpiBtn) askUpiBtn.onclick = async () => {
      const text = `Hi ${displayFirstName(to?.name || 'there')}, please add your UPI ID in SabkaSplit (Account → Your profile) so I can pay you ${rs(payPaise)} for our list "${d.list.name}". Thank you!`;
      const wa = window.TKBalances.whatsappLink(to?.mobile_number, text);
      if (wa) {
        const opened = window.open(wa, '_blank', 'noopener');
        if (!opened) window.location.href = wa;
        return;
      }
      try { await navigator.clipboard.writeText(text); toast('Reminder copied — paste it to ' + displayFirstName(to?.name || 'them')); }
      catch { toast(text); }
    };
    document.getElementById('mark-paid').onclick = async (event) => {
      if (!requireOnline('Marking a payment')) return;
      const markBtn = event.currentTarget;
      if (markBtn.disabled) return;
      const receiverName = to?.name || 'the receiver';
      const warning1 = await confirmDialog({
        title: 'Mark this payment as paid?',
        body: `You are marking ${rs(payPaise)} paid to ${receiverName} in ${d.list.name}. Only continue if you have actually paid this amount.`,
        confirmLabel: 'Yes, I paid',
        cancelLabel: 'Cancel',
      });
      if (!warning1) return;
      const warning2 = await confirmDialog({
        title: 'Final confirmation',
        body: `Mark ${rs(payPaise)} to ${receiverName} (${d.list.name}) as paid? ${receiverName} will be asked to confirm receipt.`,
        confirmLabel: 'Mark paid',
        cancelLabel: 'Cancel',
      });
      if (!warning2) return;
      markBtn.disabled = true;
      try {
        await api(`/api/lists/${d.list.id}/settlements`, {
          method: 'POST', body: { from_id: fromId, to_id: toId, amount_paise: payPaise },
        });
        closeSheet();
        if (returnTab === 'payments') {
          await refreshAllLists();
          state.tab = 'payments';
          render();
        } else {
          await openList(d.list.id); state.listTab = 'balance'; render();
        }
        toast('Marked as paid. Waiting for their confirmation.');
      } catch (e) { markBtn.disabled = false; toast(e.message); }
    };
  };
  renderSheet();
}

// Receiver side: apna QR dikhao, payer scan karke exact amount deta hai.
// Mark-paid payer hi karega, phir receiver yahi Balances par confirm karega.
function openReceiveQrSheet(fromId, toId, amountPaise) {
  const d = state.list;
  const from = d.members.find((m) => m.id === fromId);
  const link = upiPayLink(state.me.upi_id, state.me.name, amountPaise,
    `SabkaSplit: ${d.list.name} settlement`);
  sheet(`
    <div class="settle-sheet">
    <div class="sheethead settle-sheet-head"><button class="round" id="sheet-x" aria-label="Close">✕</button>
      <div class="settle-sheet-title"><div class="title">Receive by UPI</div><small>${esc(d.list.name)}</small></div><span></span></div>
    <section class="upi-hero" aria-label="Amount to receive">
      <span class="upi-hero-label">Amount to receive</span>
      <div class="upi-hero-amt">${rs(amountPaise)}</div>
      <div class="upi-hero-to">${avatar(from?.name || '?')}<span>From <b>${esc(from?.name || 'them')}</b></span></div>
      <small>Ask them to scan this QR code. The exact amount is prefilled.</small>
    </section>
    ${link ? `<section class="upi-qr-section" aria-label="Your UPI QR code">
      <div class="upi-qr-heading"><b>Your UPI QR code</b><span>Exact amount prefilled</span></div>
      <div class="qrbox upi-qr-card" data-qr="${esc(link)}">${qrSvg(link)}</div>
      <div class="upi-id-row"><span><small>Your UPI ID</small><b>${esc(state.me.upi_id)}</b></span>
        <button type="button" class="btn ghost upi-copy-id" id="copy-upi-id">Copy</button></div>
      <p class="upi-scan-instruction">Scan to Pay (100% Safe)</p>
        <p class="muted upi-after-note upi-safety-note">This amount goes directly from one UPI account to the other. SabkaSplit is not involved in the payment, which is why it is 100% safe.</p>
      <p class="muted upi-after-note">After they pay and mark it as paid, please confirm receipt on the Settle up screen.</p>
      <div class="btnrow upi-receive-actions">
        <button class="btn secondary" id="copy-recv-amount">Copy amount</button>
      </div></section>`
      : `<section class="upi-missing-card" aria-label="UPI ID missing">
         <div class="upi-missing-icon" aria-hidden="true">!</div>
         <div><b>Your UPI ID is missing or invalid</b>
         <p>Add a valid UPI ID in Account → Your profile to create your QR code.</p></div>
         <div class="upi-missing-actions"><button class="btn" id="recv-add-upi">Add your UPI ID</button></div>
       </section>`}
    </div>`);
  document.getElementById('sheet-x').onclick = closeSheet;
  const copy = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast(text); }
  };
  document.getElementById('copy-upi-id')?.addEventListener('click', () =>
    copy(state.me.upi_id, 'UPI ID copied'));
  document.getElementById('copy-recv-amount')?.addEventListener('click', () =>
    copy((amountPaise / 100).toFixed(2), 'Amount copied: ' + rs(amountPaise)));
  document.getElementById('recv-add-upi')?.addEventListener('click', () => {
    closeSheet();
    state.tab = 'account'; state.accountView = 'profile'; state.profileEdit = true; render();
    document.querySelector('#account-form input[name="upi_id"]')?.focus();
  });
}

// Scan source choice — Android Chrome/TWA shows only gallery for a plain
// file input, so offer camera explicitly: capture=environment opens the
// camera; the gallery input has NO capture attribute. Same on iPhone.
function chooseScanSource(onFile, title = 'Scan bill') {
  document.getElementById('scan-source')?.remove();
  const div = document.createElement('div');
  div.className = 'sheet scansource'; div.id = 'scan-source';
  div.innerHTML = `<div class="panel scan-source-panel" role="dialog" aria-label="${title}">
    <div class="sheethead"><span></span><div class="title">${title}</div>
      <button class="round" id="scan-src-x" aria-label="Close">✕</button></div>
    <p class="scan-source-sub">${title === 'Upload Bill'
      ? 'Crop the bill first — only the cropped photo is compressed and saved with the entry.'
      : 'Crop the bill first — items and total are then read on your phone.'}</p>
    <div class="scan-source-actions">
      <button class="btn scan-source-btn" id="scan-src-camera"><span class="scan-source-ic" aria-hidden="true">📷</span><span>Take photo</span></button>
      <button class="btn secondary scan-source-btn" id="scan-src-gallery"><span class="scan-source-ic" aria-hidden="true">🖼</span><span>Choose from gallery</span></button>
    </div>
    <input type="file" id="scan-src-camera-file" accept="image/*" capture="environment" hidden>
    <input type="file" id="scan-src-gallery-file" accept="image/*" hidden>
    <p class="muted scan-source-note">Photo is compressed on your phone and saved with the entry.</p>
  </div>`;
  const close = () => div.remove();
  div.onclick = (e) => { if (e.target === div) close(); };
  div.querySelector('#scan-src-x').onclick = close;
  const wire = (btnId, inputId) => {
    const input = div.querySelector(inputId);
    div.querySelector(btnId).onclick = () => input.click();
    input.onchange = () => { const f = input.files?.[0]; close(); if (f) onFile(f); };
  };
  wire('#scan-src-camera', '#scan-src-camera-file');
  wire('#scan-src-gallery', '#scan-src-gallery-file');
  document.body.appendChild(div);
}


