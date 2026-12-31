import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app = readAppSource();
const css = readStyleSource();
const slice = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));

test('p2 activity: new header, today changes line, clear settlement pill', () => {
  const v = slice('function viewActivity()', 'function viewAdminSection()');
  for (const x of ['activity-sticky', 'activity-topline', 'hello grow">Activity',
    'refreshButtonHtml()', 'activity-today-line', 'todayCount',
    'no changes yet', 'recent changes, newest first']) assert.ok(v.includes(x), x);
  const row = slice('function activityRowHtml', 'function activityTimeline');
  for (const x of ['act-pill-settle', '✓ Settled', '! Objection raised', 'Cancelled / reopened',
    'data-activity-list', 'data-activity-entry']) assert.ok(row.includes(x), x);
  for (const x of ['.activity-today-line{', '.act-pill-settle{', '.act-card{border-radius:18px}'])
    assert.ok(css.includes(x), x);
});

test('p2 account: line icons, avatar hero, subpage menu rows, logo/version', () => {
  const v = slice('function viewAccount()', 'async function adminDeleteAccount');
  for (const x of ['account-line-icon', 'ICONS.profile', 'ICONS.login', 'ICONS.prefs',
    'ICONS.install', 'ICONS.export', 'ICONS.info', 'ICONS.chat',
    'account-sub-hero', 'account-avatar', 'id="profile-edit"', 'id="account-form"',
    'name="username"', 'name="upi_id"', 'id="copy-username"', 'id="profile-save"',
    'account-info-row', 'Locked', 'id="account-email"', 'Google login',
    'id="password-form"', 'id="delete-account"', 'account-danger-card',
    'installPageHtml()',
    'account-export-btn', 'href="/api/me/export.json"', 'Export my data (JSON)',
    'account-info-hero', 'account-info-logo-lg', 'Split bills, not friendships.',
    'Free · No ads', '${VERSION}', 'refreshButtonHtml()',
    'href="/privacy.html"', 'href="/terms.html"', 'id="account-back"',
    'data-account-view', 'id="tell-friend"', 'id="logout"']) assert.ok(v.includes(x), x);
  // Account menu/subpages me purane emoji icon nahi
  for (const e of ["'👤'", "'🔐'", "'🎨'", "'📲'", "'⬇️'", "'ℹ️'", '💬</span>', 'Email 🔒', '🔔 Payment'])
    assert.ok(!v.includes(e), e);
  for (const x of ['.account-line-icon{', '.account-sub-hero{', '.account-info-row{',
    '.account-pill{', '.account-info-hero{']) assert.ok(css.includes(x), x);
});

test('p2 preferences: Light/Dark/System preview cards, same theme handler', () => {
  const v = slice('function viewAccount()', 'async function adminDeleteAccount');
  for (const x of ['theme-cards', "themeCard('light', 'Light'", "themeCard('dark', 'Dark'",
    "themeCard('system', 'System'", 'theme-preview theme-preview-${v}', 'theme-tick',
    'data-theme-pref="${v}"', 'aria-pressed="${pref === v}"',
    'Payment reminders', 'Coming soon']) assert.ok(v.includes(x), x);
  assert.ok(v.indexOf("themeCard('light'") < v.indexOf("themeCard('dark'"));
  assert.ok(v.indexOf("themeCard('dark'") < v.indexOf("themeCard('system'"));
  // handler bilkul wahi
  assert.ok(app.includes("applyTheme(b.dataset.themePref); render();"));
  for (const x of ['.theme-cards{', '.theme-preview-light{', '.theme-preview-dark{',
    '.theme-preview-system{', '.theme-card.selected .theme-tick{']) assert.ok(css.includes(x), x);
});

test('p2 entry detail: blue-soft hero, lent/borrowed pill, photo, PAID badge', () => {
  const v = slice('function openEntryDetail(entry)', 'function openDeleteListWarnings');
  for (const x of ['detail-card detail-hero', 'detail-cat-icon', 'detail-amount',
    'detail-viewer ${viewer.tone}', 'detail-photo', 'detail-photo-cap',
    'Receipt photo · tap to open', 'openPhotoViewer(', 'detail-people',
    'detail-person', 'class="you-badge">YOU</span>', 'payer-badge',
    "entry.type === 'income' ? 'RECEIVED' : 'PAID'",
    'data-detail-action="edit"', 'data-detail-action="duplicate"',
    'data-detail-action="delete"']) assert.ok(v.includes(x), x);
  for (const x of ['.detail-hero{', 'linear-gradient(160deg,var(--brand-soft)',
    '.detail-hero .detail-viewer.pos{', '.detail-hero .detail-viewer.neg{',
    '.detail-photo img{max-height:400px;border-radius:18px}',
    '.detail-person .avatar{width:40px', '.payer-badge{background:color-mix'])
    assert.ok(css.includes(x), x);
});

test('p2 invite: QR white card, list hero, link strip, Copy|WhatsApp, subtle rotate', () => {
  const v = slice('function openInviteSheet()', '// UPI link with exact remaining amount');
  for (const x of ['invite-hero', 'invite-list-badge', 'qrbox invite-qr', 'data-qr="${esc(link)}"',
    'invite-link-strip', 'id="invite-link"', 'invite-actions', 'id="copy-invite"',
    'Copy link', 'invite-whatsapp-btn', '>WhatsApp</a>', 'https://wa.me/?text=',
    'Share it only with your people.', 'class="invite-rotate" id="rotate-invite"',
    'Disable old link, make a new one',
    "document.getElementById('copy-invite').onclick",
    'navigator.clipboard.writeText(link)', '/invite/rotate']) assert.ok(v.includes(x), x);
  for (const x of ['.invite-hero{', '.qrbox.invite-qr', 'background:#fff',
    '.invite-link-strip{', '.invite-actions{display:grid;grid-template-columns:1fr 1fr',
    '.invite-rotate{']) assert.ok(css.includes(x), x);
});

test('p2 category filter: colored circles, count+amount, blue tick; entry picker locked', () => {
  const v = slice('function openCategoryFilterPicker()', 'function viewEntries');
  for (const x of ['category-filter-panel', 'cat-filter-ic', 'CAT_TONE',
    'cat-filter-main', "count === 1 ? 'entry' : 'entries'", 'cat-filter-amt',
    'cat-filter-tick', "selected ? '✓' : ''", 'data-filter-category="${esc(value)}"',
    'aria-pressed="${selected}"', 'All categories',
    "state.categoryFilter = btn.dataset.filterCategory || ''",
    'state.searchCat = state.categoryFilter']) assert.ok(v.includes(x), x);
  for (const x of ['.cat-filter-ic{', 'border-radius:50%', '.cat-filter-tick{',
    '.category-filter-row.selected .cat-filter-tick{background:var(--brand-grad)'])
    assert.ok(css.includes(x), x);
  // Entry sheet category dropdown/picker bilkul waisa hi (locked)
  for (const x of ['function openCategoryPicker()', 'class="category-grid"',
    'class="category-choice" data-category-choice="${k}"',
    "document.getElementById('f-category')", 'id="category-picker-x"'])
    assert.ok(app.includes(x), x);
  assert.ok(!css.includes('.category-choice{border-radius:16px'));
});

test('p2 UPI sheet: big amount+receiver, QR card, PIN line, part payment, Pay vs Mark', () => {
  const v = slice('function openPaySheet(fromId, toId, remainingPaise',
    '// Receiver side: apna QR dikhao');
  for (const x of ['upi-hero', 'Remaining to pay', 'upi-hero-amt">${rs(remainingPaise)}',
    'upi-hero-to', 'avatar(to?.name', 'qrbox upi-qr-card', 'data-qr="${esc(upiLink)}"',
    'upi-pin-line', 'before entering your PIN', '<b>${esc(to.upi_id)}</b>',
    '<p class="upi-scan-instruction">Scan to Pay (100% Safe)</p>',
    'id="pay-amount-toggle"', 'Change amount for part payment', 'Pay less than the full remaining amount',
    'id="pay-amount-wrap"', 'id="pay-amount"', 'type="number" inputmode="decimal"',
    'upi-mark-head', 'Already paid?', 'class="btn secondary upi-mark-paid" id="mark-paid"',
    '✓ I have paid ${rs(payPaise)} — mark settled', 'id="copy-amount"',
    // payment logic/handlers/amounts untouched
    'let payPaise = remainingPaise;',
    'upiPayLink(to?.upi_id, to?.name, payPaise',
    'payPaise = v; clientUuid = settlementClientUuid(); renderSheet();',
    'amountPaise: payPaise',
    "document.getElementById('mark-paid').onclick",
    'partWrap.hidden = !open']) assert.ok(v.includes(x), x);
  // part amount default band, badla hua amount khula dikhe
  assert.ok(v.includes('const partOpen = payPaise !== remainingPaise;'));
  for (const x of ['.upi-hero{', '.upi-hero-amt{', '.upi-pin-line{',
    '.upi-part-toggle{', '.upi-mark-paid{', '.upi-scan-instruction{', 'border:1.5px solid var(--brand)'])
    assert.ok(css.includes(x), x);
});

test('p2 version ss-v1.12.69, no-cut widths, entry sheet markers untouched', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.69'"));
  assert.ok(css.includes('ss-v1.12.27 P2 design batch'));
  assert.ok(css.includes('@media (max-width:360px)'));
  assert.ok(css.includes('overflow-wrap:anywhere'));
  assert.ok(app.includes('openEntrySheet'));
  assert.ok(app.includes('id="sheet-save"') || app.includes('sheet-save'));
});
