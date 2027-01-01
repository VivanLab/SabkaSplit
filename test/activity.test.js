import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/names.js'); // globalThis.TKNames (activity se pehle)
require('../public/activity.js'); // globalThis.TKActivity
const A = globalThis.TKActivity;

const members = [
  { id: 'me', name: 'ashish_kumar1', username: 'ashish_kumar1' },
  { id: 'r', name: 'Rajat Chaudhary', username: 'rajat' },
  { id: 'm', name: 'Manoj', username: 'manoj' },
];
const ctx = {
  members, meId: 'me', meName: 'ashish_kumar1',
  entries: [{ id: 'e1', description: 'Paratha @Mannat', amount_paise: 69600, category: 'khana' }],
};
const row = (action, actor_id, summary) => A.activityRow({ action, actor_id, summary, created_at: 0 }, ctx);

test('activity: screenshot rows — You, display name, chhota title, amount alag', () => {
  const a = row('entry_create', 'r', 'Rajat Chaudhary added: Cigarettes ₹800.00 (expense, paid by Rajat Chaudhary)');
  assert.equal(a.title, 'Rajat added Cigarettes');
  assert.equal(a.amountPaise, 80000);
  assert.equal(a.sub, ''); // paid by actor hi hai, dobara nahi
  assert.equal(a.icon, '➕'); assert.equal(a.avatarInitials, 'RC');

  const b = row('entry_create', 'me', 'ashish_kumar1 added: Paratha @Mannat ₹696.00 (expense, paid by ashish_kumar1)');
  assert.equal(b.title, 'You added Paratha @Mannat'); // username kabhi nahi
  assert.equal(b.category, 'khana');
  assert.equal(b.entryId, 'e1');
  assert.equal(b.avatarInitials, 'AK');
});

test('activity: changed diff compact, same-same par edited details, deleted strikethrough flag', () => {
  assert.equal(row('entry_update', 'r', 'Rajat Chaudhary changed: Dzl ₹500.00 → Dzl ₹550.00').sub, 'Dzl ₹500 → ₹550');
  assert.equal(row('entry_update', 'r', 'Rajat Chaudhary changed: Dzl ₹500.00 → Dzl ₹500.00').sub, 'edited details');
  assert.equal(row('entry_update', 'r', 'Rajat Chaudhary changed: Dzl ₹500.00 → Diesel ₹500.00').sub, '“Dzl” → “Diesel”');
  const d = row('entry_delete', 'me', 'ashish_kumar1 deleted: Dzl ₹500.00');
  assert.equal(d.title, 'You deleted Dzl'); assert.equal(d.deleted, true); assert.equal(d.tone, 'del');
});

test('activity: settlement status pill + purani Hinglish rows', () => {
  const p = row('settlement_paid', 'r', 'Rajat Chaudhary marked ₹500.00 paid to ashish_kumar1 (confirmation pending)');
  assert.equal(p.title, 'Rajat paid you'); assert.equal(p.status, 'pending');
  const c = row('settlement_confirm', 'me', 'ashish_kumar1 ne Rajat Chaudhary ke ₹500.00 milne ki pushti ki');
  assert.equal(c.title, 'Rajat paid you'); assert.equal(c.status, 'confirmed');
  const old = row('entry_create', 'r', 'Rajat Chaudhary ne joda: Chai ₹100.00 (expense, ashish_kumar1 ne diye)');
  assert.equal(old.title, 'Rajat added Chai'); assert.equal(old.sub, 'paid by you');
  const join = row('member_join', 'r', 'Rajat Chaudhary added Manoj to the list');
  assert.equal(join.title, 'Rajat added Manoj'); assert.equal(join.amountPaise, null);
  assert.equal(row('list_create', 'me', 'ashish_kumar1 ne list banayi: Jibhi').title, 'You created Jibhi');
  // Username se member map: naam wala member mile to wahi naam
  assert.equal(A.prettifyName('ashish_kumar1'), 'Ashish Kumar');
});

test('activity: relative time + din groups (Today/Yesterday/date)', () => {
  const now = new Date(2026, 11, 24, 23, 12).getTime();
  assert.equal(A.relativeTime(now - 30_000, now), 'just now');
  assert.equal(A.relativeTime(now - 5 * 60_000, now), '5m ago');
  assert.equal(A.relativeTime(now - 2 * 3_600_000, now), '2h ago');
  assert.match(A.relativeTime(now - 26 * 3_600_000, now), /pm|am/i);
  assert.equal(A.dayLabel(now, now), 'Today');
  assert.equal(A.dayLabel(now - 86_400_000, now), 'Yesterday');
  assert.equal(A.dayLabel(new Date(2026, 11, 20).getTime(), now), '20 Dec 2026');
  const groups = A.groupByDay([
    { created_at: now }, { created_at: now - 3_600_000 },
    { created_at: now - 86_400_000 }, { created_at: new Date(2026, 11, 20).getTime() },
  ], now);
  assert.deepEqual(groups.map((g) => [g.label, g.items.length]),
    [['Today', 2], ['Yesterday', 1], ['20 Dec 2026', 1]]);
});

test('activity UI: timeline markers, nowrap amount/date, tap-to-open', () => {
  const app = readAppSource();
  const css = readStyleSource();
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const marker of ['activityTimeline', 'activityRowHtml', 'data-activity-list',
    'data-activity-entry', 'act-dayhead', 'empty-state', 'TKActivity']) {
    assert.ok(app.includes(marker), `app.js me ${marker}`);
  }
  assert.ok(!app.includes('englishHistory'), 'purani plain-text history gayi');
  assert.match(css, /\.act-amt\{[^}]*white-space:nowrap/);
  assert.match(css, /\.act-dayhead\{[^}]*position:sticky/);
  assert.match(css, /\.act-time\{[^}]*white-space:nowrap/);
  assert.ok(index.includes('/activity.js?v=ss-v1.12.81'));
  assert.ok(sw.includes("'/activity.js?v=ss-v1.12.81'"));
});

// ---- Account profile Edit mode ----
function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_google_login.sql', '0003_friends.sql', '0004_list_icon_color.sql', '0005_offline_client_uuid.sql', '0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}

test('profile edit: UI markers — Edit button, readonly view, Save/Cancel, email locked', () => {
  const app = readAppSource();
  for (const marker of ['id="profile-edit"', '✎ Edit', 'id="profile-cancel"',
    'id="profile-save"', 'profileEdit', 'Email is your login ID, so it stays locked here',
    "state.profileEdit ? '' : 'readonly'"]) {
    assert.ok(app.includes(marker), `app.js me ${marker}`);
  }
});

test('profile save: name/username/UPI sach me save + validation', async () => {
  const env = makeEnv();
  let n = 0;
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const res = await worker.fetch(new Request('http://localhost' + path, {
      method,
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.9.0.' + (++n), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }), env);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
  };
  const a = await call('/api/signup', { method: 'POST', body: { name: 'Ashish', email: 'a@test.in', password: 'password123', username: 'ashish1' } });
  const b = await call('/api/signup', { method: 'POST', body: { name: 'Rajat', email: 'r@test.in', password: 'password123', username: 'rajat1' } });
  assert.equal(a.status, 201); assert.equal(b.status, 201);

  const saved = await call('/api/me', { method: 'PATCH', cookie: a.cookie,
    body: { name: 'Dr Ashish Chaudhary', username: 'drashish', upi_id: 'drashish@okaxis' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.user.name, 'Dr Ashish Chaudhary');
  assert.equal(saved.data.user.username, 'drashish');
  assert.equal(saved.data.user.upi_id, 'drashish@okaxis');
  assert.equal(saved.data.user.email, 'a@test.in'); // email nahi badla

  const me = await call('/api/me', { cookie: a.cookie });
  assert.equal(me.data.user.name, 'Dr Ashish Chaudhary'); // DB me sach me save

  // Validation: dusre ka username, galat UPI, khali naam, galat username format
  assert.equal((await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { name: 'X Y', username: 'rajat1', upi_id: '' } })).status, 409);
  assert.equal((await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { name: 'X Y', username: 'drashish', upi_id: 'galat-upi' } })).status, 400);
  assert.equal((await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { name: ' ', username: 'drashish', upi_id: '' } })).status, 400);
  assert.equal((await call('/api/me', { method: 'PATCH', cookie: a.cookie, body: { name: 'X Y', username: 'Bad Name!', upi_id: '' } })).status, 400);

  // History payload me actor ka display name aata hai
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Jibhi' } });
  const detail = await call(`/api/lists/${list.data.list.id}`, { cookie: a.cookie });
  assert.equal(detail.data.history[0].actor_name, 'Dr Ashish Chaudhary');
  assert.equal(detail.data.history[0].actor_username, 'drashish');
});
