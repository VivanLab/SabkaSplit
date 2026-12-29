import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app = readAppSource() + fs.readFileSync('public/install.js', 'utf8');
const css = readStyleSource();
const pdfSrc = fs.readFileSync('public/pdf.js', 'utf8');
const slice = (a, b) => app.slice(app.indexOf(a), app.indexOf(b, app.indexOf(a)));

test('p3 new list: preview card/meta, selected friend tick, same create handler', () => {
  const v = slice('async function createList()', 'async function refreshAllLists()');
  for (const x of ['nl-preview nl-preview-card', 'id="nl-badge"', 'id="nl-name"',
    'id="nl-preview-meta"', 'Only you for now · invite by link later',
    'syncPreviewMeta', 'friendchip nl-friendchip', 'aria-pressed="${chosen.has(u.id)}"',
    'nl-friend-name', 'nl-friend-tick', "chosen.has(u.id) ? '✓' : ''",
    'data-friend="${u.id}"', "body: { name: nameInput.value.trim(), icon, color, friend_ids: [...chosen] }",
    'id="nl-create"', 'id="nl-cancel"']) assert.ok(v.includes(x), x);
  for (const x of ['.nl-preview-card{', '.nl-preview-meta{', '.nl-friend-tick{',
    '.nl-friendchip.on .nl-friend-tick{background:var(--brand-grad)'])
    assert.ok(css.includes(x), x);
});

test('p3 auth: compact warning, collapsed compact install guide, blue recovery card+Copy, login logic intact', () => {
  const auth = slice('function renderAuth(', 'function renderRecovery(code)');
  for (const x of ['auth-warning auth-warning-compact',
    'Accounts inactive for 2 years are deleted with their data',
    'installGuideHtml()', 'id="authform"', 'id="auth-submit"',
    "const path = isSignup ? '/api/signup' : isRecover ? '/api/recover' : '/api/login';",
    'Zero-scroll auth: error yahin dikhta hai']) assert.ok(auth.includes(x), x);
  const guide = slice('function installGuideHtml()', 'function installPageHtml()');
  assert.ok(guide.includes('<details class="install-guide install-guide-compact">'));
  assert.ok(!guide.includes('<details class="install-guide install-guide-compact" open'));
  assert.ok(guide.includes('install-guide-chevron'));
  const rec = slice('function renderRecovery(code)', '// ---------- main shell ----------');
  for (const x of ['recovery-card', 'recovery-card-label', 'recovery recovery-code-big',
    'id="copy-code">Copy code</button>', 'id="code-done"',
    'navigator.clipboard.writeText(code)']) assert.ok(rec.includes(x), x);
  for (const x of ['.auth-warning-compact{', '.install-guide-compact{',
    '.install-guide-compact[open] .install-guide-chevron{transform:rotate(180deg)}',
    '.recovery-card{', 'linear-gradient(160deg,var(--brand-soft)',
    '.recovery-code-big{', 'clamp(21px,6.4vw,29px)']) assert.ok(css.includes(x), x);
  // zero-scroll shell rules preserved
  assert.ok(css.includes('body.auth-mode{position:fixed;inset:0;width:100%;height:100dvh;overflow:hidden;'));
  assert.ok(css.includes('.auth-wrap{height:var(--auth-vh,100dvh);max-height:100dvh;overflow:hidden;'));
});

test('p3 scan/upload/crop: source cards, crop polish, scanning line, OCR/crop logic untouched', () => {
  const src = slice('function chooseScanSource(', '// ---------- RECEIPT CROP');
  for (const x of ['scan-source-panel', 'scan-source-sub', 'scan-source-actions',
    'id="scan-src-camera"', 'id="scan-src-gallery"', 'Take photo', 'Choose from gallery',
    'id="scan-src-camera-file" accept="image/*" capture="environment"',
    'id="scan-src-gallery-file" accept="image/*" hidden',
    "wire('#scan-src-camera', '#scan-src-camera-file')",
    "wire('#scan-src-gallery', '#scan-src-gallery-file')"]) assert.ok(src.includes(x), x);
  assert.ok(app.includes('crop-panel crop-panel-polish'));
  for (const x of ['id="crop-auto"', 'id="crop-full"', 'id="crop-hint"', 'id="crop-go"',
    'window.TKAutoCrop.detectReceiptCorners(', 'warpReceiptCrop(file, corners)'])
    assert.ok(app.includes(x), x);
  for (const x of ['scan-progress-head', 'scan-progress-dot', 'bar scan-progress',
    '<i id="scan-bar"', 'class="scan-line"', 'id="scan-cancel"']) assert.ok(app.includes(x), x);
  // OCR pipeline markers unchanged (design only, no logic change)
  for (const x of ['async function scanReceiptFile(file, onProgress, registerCancel)',
    "{ variant: 'gray', label: 'Reading bill…' }",
    "{ variant: 'thresh', cropBottom: true, label: 'Checking total…' }",
    'window.TKReceipt.combineReceiptParses(parses)',
    'window.TKPhoto.compressReceiptPhoto(source)']) assert.ok(app.includes(x), x);
  for (const x of ['.scan-source-btn{', '.crop-panel-polish .crop-hint{white-space:normal',
    '.scan-line{', '@keyframes scan-line-move', '.scan-progress i{transition:width'])
    assert.ok(css.includes(x), x);
});

test('p3 split receipt: merchant+total summary, cleaner tap-edit rows, inline handlers kept', () => {
  const v = slice('function drawSplitReceipt()', 'function refreshReceiptTotals()');
  for (const x of ['receipt-merchant receipt-summary-card', 'receipt-summary-ic',
    'receipt-summary-label">Merchant', 'receipt-merchant-name',
    'receipt-summary-total', 'Receipt total', 'receipt-total-head',
    'id="receipt-payer"', 'id="receipt-date"',
    'receipt-item receipt-item-card', 'receipt-editable',
    'data-receipt-field="qty"', 'data-receipt-field="name"',
    'data-receipt-field="amount" data-receipt-item="${i}" data-calc',
    'title="Tap to edit item name"', 'receipt-assign-chip', 'receipt-assign-tick',
    'data-receipt-assign="${i}"', 'id="receipt-total"', 'id="receipt-continue"'])
    assert.ok(v.includes(x), x);
  const bind = slice('function bindSplitReceipt()', 'async function runScan(file)');
  for (const x of ["document.querySelectorAll('[data-receipt-field]')",
    'item.amount_paise = calcPaise(input.value)',
    "document.getElementById('receipt-total').oninput",
    "document.getElementById('receipt-continue').onclick"]) assert.ok(bind.includes(x), x);
  for (const x of ['.receipt-summary-card{', '.receipt-item-card.selected{',
    '.receipt-editable{border-style:dashed}', '.receipt-assign-tick{',
    '.receipt-footer-card{']) assert.ok(css.includes(x), x);
});

test('p3 admin: blue stat cards, compact rows, client search filter, Delete inside ⋯, 2 warnings kept', () => {
  const v = slice('function viewAdminSection()', 'function viewAdmin()');
  for (const x of ['admin-stat-main', "stat('Total accounts'", "stat('Active in 30 days'",
    'id="admin-search"', 'type="search"', 'Search name, username or email',
    'id="admin-search-count"', 'id="admin-no-results"',
    'data-admin-row data-admin-search=', 'admin-avatar', 'admin-account-meta',
    'data-admin-menu="${esc(u.id)}"', 'aria-haspopup="menu"',
    'data-admin-menu-panel="${esc(u.id)}"', 'hidden>',
    'class="danger-item admin-delete" data-admin-delete="${esc(u.id)}">Delete account</button>',
    'You (admin)', 'id="admin-accounts"']) assert.ok(v.includes(x), x);
  // Delete sirf menu panel ke andar hai, row par seedha button nahi
  assert.ok(v.indexOf('admin-menu') < v.indexOf('data-admin-delete'));
  assert.ok(!v.includes('btn danger admin-delete'));
  const bind = slice("on('admin-link'", "const acct = document.getElementById('account-form')");
  for (const x of ["querySelectorAll('[data-admin-menu]')", "getElementById('admin-search')",
    'row.hidden = !match', "querySelectorAll('[data-admin-delete]')",
    'adminDeleteAccount(btn.dataset.adminDelete)']) assert.ok(bind.includes(x), x);
  const del = slice('async function adminDeleteAccount(id)', 'async function loadAdminAccounts()');
  for (const x of ['confirmDialog({', "confirmLabel: 'Continue'", 'promptSheet({',
    "title: 'Final warning'", 'Type the exact email to delete this account forever',
    'confirm_email: typed.trim()']) assert.ok(del.includes(x), x);
  // outside-tap / Escape close admin menu bhi
  assert.ok(app.includes("querySelectorAll('.admin-menu:not([hidden])')"));
  assert.ok(app.includes('.admin-menu, [data-admin-menu]'));
  for (const x of ['.admin-stat-main{background:var(--brand-grad);', '.admin-search-box{',
    '.admin-account[hidden]{display:none}', '.admin-menu{', '.admin-menu .danger-item{color:var(--red)}'])
    assert.ok(css.includes(x), x);
});

test('p3 pdf: category mini chart in bytes, summary kept, share message list name+balance', () => {
  assert.ok(pdfSrc.includes("heading('Category summary')"));
  assert.ok(pdfSrc.includes("'Other categories'"));
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(pdfSrc, ctx);
  const entries = [
    { entry_date: '2026-12-24', description: 'Hotel', category: 'stay', type: 'expense', payer_id: 'a', amount_paise: 300000, splits: [{ member_id: 'a', amount_paise: 150000 }, { member_id: 'b', amount_paise: 150000 }] },
    { entry_date: '2026-12-24', description: 'Dinner', category: 'khana', type: 'expense', payer_id: 'b', amount_paise: 100000, splits: [{ member_id: 'a', amount_paise: 50000 }, { member_id: 'b', amount_paise: 50000 }] },
    { entry_date: '2026-12-24', description: 'Cab', category: 'travel', type: 'expense', payer_id: 'a', amount_paise: 50000, splits: [{ member_id: 'a', amount_paise: 25000 }, { member_id: 'b', amount_paise: 25000 }] },
    { entry_date: '2026-12-24', description: 'Fuel', category: 'fuel', type: 'expense', payer_id: 'a', amount_paise: 20000, splits: [{ member_id: 'a', amount_paise: 10000 }, { member_id: 'b', amount_paise: 10000 }] },
    { entry_date: '2026-12-24', description: 'Snacks', category: 'groceries', type: 'expense', payer_id: 'b', amount_paise: 10000, splits: [{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 5000 }] },
    { entry_date: '2026-12-24', description: 'Gift', category: 'gifts', type: 'expense', payer_id: 'a', amount_paise: 10000, splits: [{ member_id: 'a', amount_paise: 5000 }, { member_id: 'b', amount_paise: 5000 }] },
    { entry_date: '2026-12-24', description: 'Refund', category: 'other', type: 'income', payer_id: 'b', amount_paise: 99900, splits: [{ member_id: 'a', amount_paise: 99900 }] },
  ];
  const bytes = ctx.TKPDF.buildListPdfBytes({
    list: { name: 'Jibhi Trip' }, me: { id: 'a', name: 'Ashish' },
    members: [{ id: 'a', name: 'Ashish' }, { id: 'b', name: 'Manoj' }],
    balances: [{ member_id: 'a', net_paise: 100000 }, { member_id: 'b', net_paise: -100000 }],
    payments: [{ from_id: 'b', to_id: 'a', amount_paise: 100000 }],
    entries,
    categoryLabels: { stay: 'Stay', khana: 'Food & Drink', travel: 'Travel', fuel: 'Fuel', groceries: 'Groceries', gifts: 'Gifts' },
    generatedAt: new Date('2026-12-24T17:15:00'),
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\(Category summary\)/);
  assert.match(text, /\(Stay\)/);
  assert.match(text, /Rs\. 3,000 61%/);
  assert.match(text, /\(Other categories\)/, '6th category grouped');
  assert.match(text, /\(Member balances\)/);
  assert.ok(text.indexOf('Category summary') < text.indexOf('Member balances'));
  // share messages: invite WhatsApp + remind carry list name and balance
  const invite = slice('function openInviteSheet()', '// UPI link with exact remaining amount');
  for (const x of ['My balance in this list: I am owed', 'My balance in this list: I owe',
    'My balance in this list is settled.', 'const shareText = `Join "${d.list.name}" on SabkaSplit.',
    'encodeURIComponent(shareText)', 'navigator.clipboard.writeText(link)'])
    assert.ok(invite.includes(x), x);
  assert.ok(app.includes('pay you ${rs(amt)} for our list "${state.list.list.name}"'));
});

test('p3 insights/history: summary, category/member bars, History label kept accessible', () => {
  const ins = slice('function viewInsights(d)', '// ---------- Activity timeline');
  for (const x of ['insights-summary', 'Total spent', 'Top category:',
    '<h2>By category</h2>', 'insights-cat-ic', 'insights-bar', 'role="img"',
    '<h2>Who spent how much</h2>', 'insights-member', 'No expenses yet.'])
    assert.ok(ins.includes(x), x);
  const hist = slice('function viewHistory(d)', 'async function loadFriends()');
  for (const x of ['history-summary', '<b>History</b>', 'newest first',
    'history-timeline', 'activityTimeline(rows, false)']) assert.ok(hist.includes(x), x);
  // feature access/rename destructive nahi: menu + subhead label wahi
  assert.ok(app.includes('<button data-menu="insights">📊 Insights</button>'));
  assert.ok(app.includes('<button data-menu="history">🕘 History</button>'));
  assert.ok(app.includes("history: 'History'"));
  for (const x of ['.insights-summary{', '.insights-bar{', '.history-summary{',
    '.history-timeline .act-card{border-radius:18px}']) assert.ok(css.includes(x), x);
});

test('p3 version ss-v1.12.44, no-cut widths, entry sheet + sticky/footer markers untouched', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.44'"));
  assert.ok(css.includes('ss-v1.12.33 P3 design batch'));
  assert.ok(css.includes('@media (max-width:360px)'));
  assert.ok(css.includes('overflow-wrap:anywhere'));
  for (const x of ['openEntrySheet', 'id="sheet-save"', 'id="f-desc"', 'id="f-amount"',
    'id="f-category"', 'class="category-grid"', 'id="scan-btn"',
    'stickyhead', 'bottombar floating-nav']) assert.ok(app.includes(x), x);
});
