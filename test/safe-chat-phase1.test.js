import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
let env, A, B, C, listId, idA, idB, entryId;
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
before(async () => {
  env = makeEnv();
  A = await call('/api/signup', { method: 'POST', body: { name: 'A Phase', email: 'phase-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'B Phase', email: 'phase-b@test.in', password: 'password123' } });
  C = await call('/api/signup', { method: 'POST', body: { name: 'C Phase', email: 'phase-c@test.in', password: 'password123' } });
  idA = A.data.user.id; idB = B.data.user.id;
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Phase Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  const entry = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: A.cookie, body: {
    type: 'expense', description: 'Petrol', amount_paise: 120000, category: 'fuel',
    payer_id: idA, entry_date: '2026-12-29', split_type: 'equal',
    parts: [{ member_id: idA }, { member_id: idB }],
  } });
  assert.equal(entry.status, 201, JSON.stringify(entry.data));
  entryId = entry.data.entry_id;
});

test('list chat Phase 1: cards, reply, reactions, search, edit, mute', async () => {
  const base = `/api/lists/${listId}/messages`;
  const expense = await call(base, { method: 'POST', cookie: A.cookie,
    body: { kind: 'expense', entry_id: entryId, client_uuid: 'phase-expense-1' } });
  assert.equal(expense.status, 201, JSON.stringify(expense.data));
  assert.equal(expense.data.message.kind, 'expense');
  assert.equal(expense.data.message.payload.amount_paise, 120000);
  assert.match(expense.data.message.body, /Petrol/);
  assert.equal((await call(base, { method: 'POST', cookie: C.cookie,
    body: { kind: 'expense', entry_id: entryId } })).status, 403);

  const payment = await call(base, { method: 'POST', cookie: A.cookie, body: {
    kind: 'payment_request', amount_paise: 60000, target_user_id: idB, note: 'Petrol share' } });
  assert.equal(payment.status, 201, JSON.stringify(payment.data));
  assert.equal(payment.data.message.payload.target_user_id, idB);
  assert.equal((await call(base, { method: 'POST', cookie: A.cookie, body: {
    kind: 'payment_request', amount_paise: 100, target_user_id: C.data.user.id } })).status, 403);

  const reply = await call(base, { method: 'POST', cookie: B.cookie,
    body: { body: '₹600 paid tomorrow', reply_to_id: payment.data.message.id } });
  assert.equal(reply.status, 201);
  assert.equal(reply.data.message.reply.id, payment.data.message.id);
  assert.match(reply.data.message.reply.body, /Payment request/);

  const react = await call(`${base}/${reply.data.message.id}/react`,
    { method: 'POST', cookie: A.cookie, body: { emoji: '👍' } });
  assert.deepEqual(react.data.reactions, [{ emoji: '👍', count: 1, mine: true }]);
  const unreact = await call(`${base}/${reply.data.message.id}/react`,
    { method: 'POST', cookie: A.cookie, body: { emoji: '👍' } });
  assert.deepEqual(unreact.data.reactions, []);
  assert.equal((await call(`${base}/${reply.data.message.id}/react`,
    { method: 'POST', cookie: A.cookie, body: { emoji: '🔥' } })).status, 400);

  const search = await call(`${base}?q=${encodeURIComponent('Petrol')}`, { cookie: B.cookie });
  assert.equal(search.data.search, true, JSON.stringify(search));
  assert.ok(search.data.messages.some((m) => m.kind === 'expense'));
  assert.equal((await call(`${base}?q=Petrol`, { cookie: C.cookie })).status, 403);

  const edited = await call(`${base}/${reply.data.message.id}`,
    { method: 'PATCH', cookie: B.cookie, body: { body: '₹600 paid today' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.message.body, '₹600 paid today');
  assert.ok(edited.data.message.edited_at);
  assert.equal((await call(`${base}/${reply.data.message.id}`,
    { method: 'PATCH', cookie: A.cookie, body: { body: 'nope' } })).status, 403);
  env.db.prepare('UPDATE chat_messages SET created_at = ? WHERE id = ?')
    .run(Date.now() - 16 * 60 * 1000, reply.data.message.id);
  assert.equal((await call(`${base}/${reply.data.message.id}`,
    { method: 'PATCH', cookie: B.cookie, body: { body: 'too late' } })).status, 409);

  const mute = await call(`${base}/mute`, { method: 'POST', cookie: B.cookie, body: { muted: true } });
  assert.equal(mute.data.chat.muted, true);
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'muted hello' } });
  const notes = await call('/api/chat/notifications?after=0', { cookie: B.cookie });
  assert.equal(notes.data.lists.find((x) => x.list_id === listId).muted, true);
  assert.ok(!notes.data.new_messages.some((m) => m.body === 'muted hello'));
  const unmute = await call(`${base}/mute`, { method: 'POST', cookie: B.cookie, body: { muted: false } });
  assert.equal(unmute.data.chat.muted, false);
});

test('DM Phase 1: shared expense/payment, reply, reaction, search, edit, mute', async () => {
  const base = `/api/friends/${idB}/messages`;
  const expense = await call(base, { method: 'POST', cookie: A.cookie,
    body: { kind: 'expense', entry_id: entryId, list_id: listId } });
  assert.equal(expense.status, 201, JSON.stringify(expense.data));
  const payment = await call(base, { method: 'POST', cookie: A.cookie,
    body: { kind: 'payment_request', amount_paise: 60000, note: 'Half petrol' } });
  assert.equal(payment.status, 201);
  assert.equal(payment.data.message.payload.target_user_id, idB);
  const reply = await call(`/api/friends/${idA}/messages`, { method: 'POST', cookie: B.cookie,
    body: { body: 'Done', reply_to_id: payment.data.message.id } });
  assert.equal(reply.data.message.reply.id, payment.data.message.id);
  const react = await call(`${base}/${reply.data.message.id}/react`,
    { method: 'POST', cookie: A.cookie, body: { emoji: '❤️' } });
  assert.equal(react.data.reactions[0].emoji, '❤️');
  const search = await call(`${base}?q=Petrol`, { cookie: A.cookie });
  assert.ok(search.data.messages.some((m) => m.kind === 'expense'));
  const edited = await call(`/api/friends/${idA}/messages/${reply.data.message.id}`,
    { method: 'PATCH', cookie: B.cookie, body: { body: 'Done today' } });
  assert.equal(edited.data.message.body, 'Done today');
  const mute = await call(`/api/friends/${idA}/messages/mute`,
    { method: 'POST', cookie: B.cookie, body: { muted: true } });
  assert.equal(mute.data.dm.muted, true);
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'dm muted hello' } });
  const notes = await call('/api/chat/notifications?after=0', { cookie: B.cookie });
  assert.ok(!notes.data.new_dm_messages.some((m) => m.body === 'dm muted hello'));
});

test('Safe Chat Phase 1 UI markers', () => {
  const app = readAppSource();
  const css = readStyleSource();
  for (const marker of ['Share an expense', 'Request payment', 'Split this amount',
    'Split an amount', 'chat-reply-bar', 'chat-react-row', 'Search messages',
    'Edit message', 'chat-act-search', 'chat-act-mute', 'Mute chat', 'Unmute chat',
    'chat-act-expense', 'chat-act-payment', 'chat-act-split', 'expense-card', 'payment-card',
    'Share in chat', 'amountFromChatText', 'openChatActions']) {
    assert.ok(app.includes(marker), marker);
  }
  for (const marker of ['.chat-pinned', '.chat-card', '.chat-quote', '.chat-reaction', '.chat-reply-bar']) {
    assert.ok(css.includes(marker), marker);
  }
});

test('chat toolbar options live only in composer + menu, pinned bar stays', () => {
  const app = readAppSource();
  const css = readStyleSource();
  for (const gone of ['chat-toolbar', 'chat-search-btn', 'chat-mute-btn', 'chat-actions-btn', 'Expense / Payment']) {
    assert.ok(!app.includes(gone), gone);
    assert.ok(!css.includes(gone), gone);
  }
  assert.ok(app.includes('id="chat-pinned"'));
  assert.ok(app.includes('aria-label="Chat options"'));
});
