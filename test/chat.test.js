import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';
const require = createRequire(import.meta.url);
require('../public/route.js');

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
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
let env, A, B, C, listId, idA, idB;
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
  A = await call('/api/signup', { method: 'POST', body: { name: 'Ashish Chat', email: 'chat-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'Rajat Chat', email: 'chat-b@test.in', password: 'password123' } });
  C = await call('/api/signup', { method: 'POST', body: { name: 'Outsider Chat', email: 'chat-c@test.in', password: 'password123' } });
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Jibhi Chat' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  const detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  idA = detail.data.members.find((m) => m.email === 'chat-a@test.in').id;
  idB = detail.data.members.find((m) => m.email === 'chat-b@test.in').id;
});

test('chat member-only send/list, unread, home summary, notifications, no Activity entry', async () => {
  const denied = await call(`/api/lists/${listId}/messages`, { cookie: C.cookie });
  assert.equal(denied.status, 403);
  const deniedSend = await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: C.cookie, body: { body: 'secret?' } });
  assert.equal(deniedSend.status, 403);
  const sent = await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: B.cookie,
    body: { body: 'Petrol ka hisaab yahi rakho', client_uuid: 'chat-client-uuid-1' } });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.equal(sent.data.message.sender_name, 'Rajat Chat');
  const dup = await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: B.cookie,
    body: { body: 'Petrol ka hisaab yahi rakho', client_uuid: 'chat-client-uuid-1' } });
  assert.equal(dup.status, 200); assert.equal(dup.data.deduped, true);
  assert.equal(dup.data.message.id, sent.data.message.id);

  const listsA = await call('/api/lists', { cookie: A.cookie });
  const row = listsA.data.lists.find((l) => l.id === listId);
  assert.equal(row.chat_unread_count, 1);
  assert.equal(row.chat_last_message.body, 'Petrol ka hisaab yahi rakho');
  assert.equal(row.chat_last_message.sender_name, 'Rajat Chat');
  const listsB = await call('/api/lists', { cookie: B.cookie });
  assert.equal(listsB.data.lists.find((l) => l.id === listId).chat_unread_count, 0, 'sender own message unread nahi');

  const notes = await call('/api/chat/notifications?after=0', { cookie: A.cookie });
  assert.equal(notes.data.total_unread, 1);
  assert.equal(notes.data.new_messages[0].list_name, 'Jibhi Chat');
  const notesC = await call('/api/chat/notifications?after=0', { cookie: C.cookie });
  assert.equal(notesC.data.total_unread, 0); assert.equal(notesC.data.new_messages.length, 0);

  const detail = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.equal(detail.data.chat.unread_count, 1);
  assert.ok(!detail.data.history.some((h) => h.action === 'chat_message'), 'chat History me nahi');
  // Legacy/local chat history row bhi Activity me kabhi na dikhe.
  env.db.prepare(`INSERT INTO history (id, list_id, actor_id, action, summary, created_at)
    VALUES ('legacy-chat-history', ?, ?, 'chat_message', 'Rajat Chat sent a message', ?)`)
    .run(listId, idB, Date.now());
  const activity = await call('/api/activity', { cookie: A.cookie });
  assert.ok(!activity.data.rows.some((h) => h.action === 'chat_message'), 'chat Activity me nahi');
  const detailAfterLegacy = await call(`/api/lists/${listId}`, { cookie: A.cookie });
  assert.ok(!detailAfterLegacy.data.history.some((h) => h.action === 'chat_message'));

  const msgs = await call(`/api/lists/${listId}/messages`, { cookie: A.cookie });
  assert.equal(msgs.data.messages.length, 1, 'dedupe: ek hi message');
  const read = await call(`/api/lists/${listId}/messages/read`, { method: 'POST', cookie: A.cookie,
    body: { message_id: sent.data.message.id } });
  assert.equal(read.data.chat.unread_count, 0);
  const after = await call('/api/chat/notifications?after=0', { cookie: A.cookie });
  assert.equal(after.data.total_unread, 0); assert.equal(after.data.new_messages.length, 0);
});

test('chat validation, pagination cursors, delete own/owner/other blocked', async () => {
  assert.equal((await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: '   ' } })).status, 400);
  assert.equal((await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'x'.repeat(1001) } })).status, 400);
  const m2 = await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'Owner message' } });
  const m3 = await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: B.cookie, body: { body: 'Member message' } });
  assert.equal(m2.status, 201); assert.equal(m3.status, 201);
  const page = await call(`/api/lists/${listId}/messages?limit=2`, { cookie: A.cookie });
  assert.equal(page.data.messages.length, 2); assert.equal(page.data.has_more, true);
  const first = page.data.messages[0];
  const older = await call(`/api/lists/${listId}/messages?limit=2&before_created_at=${first.created_at}&before_id=${first.id}`, { cookie: A.cookie });
  assert.ok(older.data.messages.length >= 1);
  const newer = await call(`/api/lists/${listId}/messages?after_created_at=${first.created_at}&after_id=${first.id}`, { cookie: A.cookie });
  assert.ok(newer.data.messages.every((m) => m.created_at > first.created_at || m.id > first.id));

  // B owner ke message ko delete nahi kar sakta; owner B ka kar sakta hai.
  assert.equal((await call(`/api/lists/${listId}/messages/${m2.data.message.id}`, { method: 'DELETE', cookie: B.cookie })).status, 403);
  assert.equal((await call(`/api/lists/${listId}/messages/${m3.data.message.id}`, { method: 'DELETE', cookie: A.cookie })).status, 200);
  // Apna delete.
  assert.equal((await call(`/api/lists/${listId}/messages/${m2.data.message.id}`, { method: 'DELETE', cookie: A.cookie })).status, 200);
  const msgs = await call(`/api/lists/${listId}/messages`, { cookie: B.cookie });
  for (const id of [m2.data.message.id, m3.data.message.id]) {
    const m = msgs.data.messages.find((x) => x.id === id);
    assert.equal(m.deleted, true); assert.equal(m.body, '', 'deleted body erase');
  }
  const lists = await call('/api/lists', { cookie: A.cookie });
  assert.notEqual(lists.data.lists.find((l) => l.id === listId).chat_last_message.body, 'Member message');
});

test('chat rate limit 30/min', async () => {
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Rate Chat' } });
  const id = list.data.list.id;
  let last;
  for (let i = 0; i < 31; i++) {
    last = await call(`/api/lists/${id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'msg ' + i } });
  }
  assert.equal(last.status, 429);
});

test('chat export + account delete erases body + list delete cascades', async () => {
  const exp = await call('/api/me/export.json', { cookie: B.cookie });
  const exported = exp.data.lists.find((l) => l.id === listId);
  assert.ok(exported.chat_messages.some((m) => m.body === 'Petrol ka hisaab yahi rakho'));
  const del = await call('/api/me', { method: 'DELETE', cookie: B.cookie,
    body: { confirm: 'DELETE', password: 'password123' } });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  const msgs = await call(`/api/lists/${listId}/messages`, { cookie: A.cookie });
  assert.ok(!msgs.data.messages.some((m) => m.body === 'Petrol ka hisaab yahi rakho'), 'account delete par body erase');
  const gone = await call(`/api/lists/${listId}`, { method: 'DELETE', cookie: A.cookie, body: { confirm_name: 'Jibhi Chat' } });
  assert.equal(gone.status, 200);
  assert.equal(env.db.prepare('SELECT COUNT(*) c FROM chat_messages WHERE list_id = ?').get(listId).c, 0);
  assert.equal(env.db.prepare('SELECT COUNT(*) c FROM chat_reads WHERE list_id = ?').get(listId).c, 0);
});

test('chat UI: badges, banner, polling, offline Sending, empty, busy, route', () => {
  const app = readAppSource();
  const css = readStyleSource();
  const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
  for (const marker of [
    'mainbtns mainbtns-4', 'id="chat-btn"', 'data-open-chat', 'home-chat-line',
    "navItem('lists', 'Splits', chatUnreadTotal()", 'chat-banner', 'showChatBanner',
    'No messages yet', 'Say hello', 'tk-chat-cache', 'chat-skeleton', 'chat-hello', 'Sending…', 'chatPending',
    "kind: 'chat'", 'maxlength="1000"', '0/1000', 'Load older messages',
    '<textarea id="chat-input"', 'enterkeyhint="enter"',
    'send.onclick = () => sendChatMessage(input.value, send)',
    'input.style.height = Math.min(120, input.scrollHeight)',
    'data-chat-retry', 'data-chat-discard', 'openChatMessageMenu', 'Delete message',
    'pollChatNotifications',
    'state.pushSubscribed ? 180000', 'state.pushSubscribed ? 15000 : 5000',
    "document.visibilityState !== 'visible'", 'Optimistic instant send',
    'Scan to Pay (100% Safe)', "setButtonBusy(b, 'Adding…')", "'Accepting…'",
  ]) assert.ok(app.includes(marker), marker);
  for (const marker of ['.chat-badge', '.chat-bubble', '.chat-composer', '.chat-banner', '.home-chat-line', '.mainbtns-4'])
    assert.ok(css.includes(marker), marker);
  const activityJs = readFileSync(new URL('../public/activity.js', import.meta.url), 'utf8');
  assert.ok(!app.includes('data-activity-chat'), 'Activity chat click nahi');
  assert.ok(!app.includes('act-unread-dot'), 'Activity chat dot nahi');
  assert.ok(!activityJs.includes('chat_message'), 'Activity parser me chat nahi');
  const composer = app.slice(app.indexOf('function bindChatComposer()'), app.indexOf('function updateChatBadgesDom()'));
  assert.ok(!composer.includes('onkeydown'), 'Enter se send nahi, sirf newline');
  assert.ok(privacy.includes('List chat'));
  assert.ok(privacy.includes('visible only to that list'));
  assert.equal(globalThis.TKRoute.normalizeRoute({ tab: 'list', listId: 'x', listTab: 'chat' }).listTab, 'chat');
  assert.ok(app.includes("VERSION = 'ss-v1.12.81'"));
});
