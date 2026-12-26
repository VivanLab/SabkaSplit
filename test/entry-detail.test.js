// Entry detail view (v1.10.10, local only): saved entry read-only,
// participants/shares, viewer lent/borrowed, Edit/Duplicate/Delete menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
require('../public/entry-detail.js');
const ED = globalThis.TKEntryDetail;

const MEMBERS = [
  { id: 'ashish', name: 'Dr Ashish' },
  { id: 'rajat', name: 'Rajat Chaudhary' },
  { id: 'jaipur', name: 'Ashish Jaipur' },
];
// Reference screenshot jaisi entry: Whoopers ₹9,661 paid by Rajat, 3 log.
const WHOOPERS = {
  id: 'e1', type: 'expense', description: 'Whoopers Resort', amount_paise: 966100,
  category: 'stay', payer_id: 'rajat', entry_date: '2026-12-24', split_type: 'shares',
  created_by: 'rajat', created_at: 1798114107136, updated_at: 1798114107136,
  splits: [
    { member_id: 'ashish', amount_paise: 322034, shares: 1 },
    { member_id: 'rajat', amount_paise: 322033, shares: 1 },
    { member_id: 'jaipur', amount_paise: 322033, shares: 1 },
  ],
};

test('participants: payer first, YOU/payer flags, 1x share labels, exact amounts', () => {
  const people = ED.participants(WHOOPERS, MEMBERS, 'ashish');
  assert.deepEqual(people.map((p) => p.member_id), ['rajat', 'ashish', 'jaipur']);
  assert.equal(people[0].is_payer, true);
  assert.equal(people[1].is_you, true);
  assert.deepEqual(people.map((p) => p.share_label), ['1x share', '1x share', '1x share']);
  assert.equal(people.reduce((s, p) => s + p.amount_paise, 0), 966100);
});

test('share labels: shares/percent/exact/equal', () => {
  assert.equal(ED.shareLabel({ shares: 2 }, 'shares'), '2x shares');
  assert.equal(ED.shareLabel({ shares: 0.5 }, 'shares'), '0.5x shares');
  assert.equal(ED.shareLabel({ shares: 40 }, 'percent'), '40%');
  assert.equal(ED.shareLabel({ shares: null }, 'exact'), 'Exact');
  assert.equal(ED.shareLabel({ shares: null }, 'equal'), 'Equal share');
  assert.equal(ED.splitTypeLabel('percent'), 'Split by percent');
});

test('viewer lent/borrowed: expense, income, transfer, settled', () => {
  assert.deepEqual(ED.viewerLabel(WHOOPERS, 'ashish'),
    { label: 'You borrowed', amount_paise: 322034, tone: 'neg' });
  assert.deepEqual(ED.viewerLabel(WHOOPERS, 'rajat'),
    { label: 'You lent', amount_paise: 966100 - 322033, tone: 'pos' });
  const income = { type: 'income', amount_paise: 100000, payer_id: 'rajat',
    splits: [{ member_id: 'ashish', amount_paise: 50000 }, { member_id: 'rajat', amount_paise: 50000 }] };
  assert.deepEqual(ED.viewerLabel(income, 'ashish'),
    { label: 'You are owed', amount_paise: 50000, tone: 'pos' });
  assert.deepEqual(ED.viewerLabel(income, 'rajat'),
    { label: 'You owe', amount_paise: 50000, tone: 'neg' });
  const transfer = { type: 'transfer', amount_paise: 50000, payer_id: 'ashish',
    splits: [{ member_id: 'rajat', amount_paise: 50000 }] };
  assert.deepEqual(ED.viewerLabel(transfer, 'ashish'),
    { label: 'You lent', amount_paise: 50000, tone: 'pos' });
  const solo = { type: 'expense', amount_paise: 10000, payer_id: 'ashish',
    splits: [{ member_id: 'ashish', amount_paise: 10000 }] };
  assert.equal(ED.viewerLabel(solo, 'ashish').tone, 'zero');
});

test('audit lines: created only, edited when updated later, pending has none', () => {
  assert.deepEqual(ED.auditLines(WHOOPERS),
    [{ kind: 'created', actor_id: 'rajat', at: 1798114107136 }]);
  const edited = { ...WHOOPERS, updated_at: WHOOPERS.created_at + 3600000 };
  assert.deepEqual(ED.auditLines(edited).map((l) => l.kind), ['created', 'edited']);
  assert.deepEqual(ED.auditLines({ pending: true }), []);
});

test('detail UI wiring: tap opens detail, menu Edit/Duplicate/Delete, duplicate is new+today', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const marker of [
    'function openEntryDetail(entry)',
    'if (entry) openEntryDetail(entry);',
    'data-detail-action="edit"', 'data-detail-action="duplicate"',
    'data-detail-action="delete"', 'class="you-badge">YOU</span>',
    'Participants (${people.length})', '⏳ Waiting to sync',
    "openEntrySheet(entry, null, { duplicate: true })",
    'entry_date: opts.duplicate ? today() : existing.entry_date',
    'const editing = !!existing && !opts.duplicate;',
    "editing ? 'Edit entry' : 'New ' + draft.type",
    'Duplicate ready — date is today, check and tap ✓ to save',
  ]) assert.ok(app.includes(marker), marker);
  // Entry tap ab seedha edit sheet nahi kholta (detail pehle).
  assert.ok(!app.includes("if (entry) openEntrySheet(entry);"));
  for (const marker of ['.detail-card', '.detail-menu', '.you-badge', '.detail-person']) {
    assert.ok(css.includes(marker), marker);
  }
  assert.ok(index.includes('/entry-detail.js?v=tk-v1.12.6'));
  assert.ok(sw.includes("'/entry-detail.js?v=tk-v1.12.6'"));
});
