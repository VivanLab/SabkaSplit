import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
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
let env, A, B, listId, idA, idB;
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
  A = await call('/api/signup', { method: 'POST', body: { name: 'A Pin', email: 'pin-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'B Pin', email: 'pin-b@test.in', password: 'password123' } });
  idA = A.data.user.id; idB = B.data.user.id;
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Pin Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
});

test('list pin, clear own side only, delete own side, new message revives', async () => {
  const base = `/api/lists/${listId}/messages`;
  const m1 = await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'Hotel booked' } });
  const pin = await call(`${base}/pin`, { method: 'POST', cookie: B.cookie,
    body: { message_id: m1.data.message.id } });
  assert.equal(pin.data.chat.pinned_message.id, m1.data.message.id);
  const seenByA = await call(base, { cookie: A.cookie });
  assert.equal(seenByA.data.chat.pinned_message.body, 'Hotel booked');

  const clear = await call(`${base}/clear`, { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(clear.data.chat.last_message, null);
  assert.equal(clear.data.chat.pinned_message, null, 'cleared side pin hidden');
  assert.equal((await call(base, { cookie: B.cookie })).data.messages.length, 0);
  assert.equal((await call(base, { cookie: A.cookie })).data.messages.length, 1, 'other side unaffected');
  assert.equal((await call(`${base}?q=Hotel`, { cookie: B.cookie })).data.messages.length, 0);

  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'After clear' } });
  const after = await call(base, { cookie: B.cookie });
  assert.deepEqual(after.data.messages.map((m) => m.body), ['After clear']);
  assert.equal(after.data.chat.pinned_message, null);

  const del = await call(`${base}/delete-chat`, { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(del.data.deleted, true);
  assert.equal(del.data.chat.hidden, true);
  assert.equal(del.data.chat.unread_count, 0);
  const listsB = await call('/api/lists', { cookie: B.cookie });
  const rowB = listsB.data.lists.find((l) => l.id === listId);
  assert.equal(rowB.chat_hidden, true);
  assert.equal(rowB.chat_last_message, null);
  assert.equal((await call(base, { cookie: A.cookie })).data.messages.length, 2);

  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'Revive please' } });
  const notes = await call('/api/chat/notifications?after=0', { cookie: B.cookie });
  assert.ok(notes.data.new_messages.some((m) => m.body === 'Revive please'));
  assert.equal(notes.data.lists.find((l) => l.list_id === listId).hidden, false);
  assert.deepEqual((await call(base, { cookie: B.cookie })).data.messages.map((m) => m.body),
    ['Revive please']);

  const unpin = await call(`${base}/pin`, { method: 'POST', cookie: A.cookie, body: { message_id: null } });
  assert.equal(unpin.data.chat.pinned_message, null);
});

test('DM pin, clear/delete own side only', async () => {
  const baseB = `/api/friends/${idB}/messages`;
  const baseA = `/api/friends/${idA}/messages`;
  const m1 = await call(baseB, { method: 'POST', cookie: A.cookie, body: { body: 'DM secret plan' } });
  const pin = await call(`${baseA}/pin`, { method: 'POST', cookie: B.cookie,
    body: { message_id: m1.data.message.id } });
  assert.equal(pin.data.dm.pinned_message.body, 'DM secret plan');
  const clear = await call(`${baseA}/clear`, { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(clear.data.dm.last_message, null);
  assert.equal((await call(baseA, { cookie: B.cookie })).data.messages.length, 0);
  assert.equal((await call(baseB, { cookie: A.cookie })).data.messages.length, 1);
  await call(baseB, { method: 'POST', cookie: A.cookie, body: { body: 'DM after clear' } });
  const del = await call(`${baseA}/delete-chat`, { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(del.data.dm.hidden, true);
  const friendsB = await call('/api/friends', { cookie: B.cookie });
  assert.equal(friendsB.data.friends[0].dm_hidden, true);
  assert.equal(friendsB.data.friends[0].dm_last_message, null);
  assert.equal((await call(baseB, { cookie: A.cookie })).data.messages.length, 2);
  const unhide = await call(`${baseA}/unhide`, { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(unhide.data.dm.hidden, false);
  assert.equal((await call(baseA, { cookie: B.cookie })).data.messages.length, 0,
    'manual reopen stays cleared');
});

test('Phase 2 UI markers and warnings', () => {
  const app = readAppSource();
  const css = readStyleSource();
  for (const marker of ['Pin message', 'Unpin message', 'chat-pinned', 'Clear chat',
    'Delete chat', 'only from your side', 'Last warning', 'clearOrDeleteChat',
    'delete-chat', 'New messages will bring the chat back']) {
    assert.ok(app.includes(marker), marker);
  }
  assert.ok(css.includes('.chat-pinned'));
});
