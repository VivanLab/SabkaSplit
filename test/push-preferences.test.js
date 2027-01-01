import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { b64url } from '../src/webpush.js';
import { readAppSource } from './source-bundle.js';

const MIGRATIONS = ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'];
let env, A, B, listId, sent;
const realFetch = globalThis.fetch;
async function makeKeys() {
  const vapid = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', vapid.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', vapid.privateKey);
  const device = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const devicePub = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey));
  return {
    vapidPublic: b64url(pub),
    vapidPrivate: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }),
    subscription: { endpoint: 'https://push.example.test/prefs',
      keys: { p256dh: b64url(devicePub), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) } },
  };
}
async function call(path, { method = 'GET', body, cookie } = {}) {
  const waits = [];
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return { status: res.status, data: await res.json().catch(() => ({})),
    cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
before(async () => {
  const keys = await makeKeys();
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  env = { db, VAPID_PUBLIC_KEY: keys.vapidPublic, VAPID_PRIVATE_KEY: keys.vapidPrivate,
    VAPID_SUBJECT: 'mailto:support@example.test',
    DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
  sent = [];
  globalThis.fetch = async (url, opts) => { sent.push({ url, opts }); return new Response(null, { status: 201 }); };
  A = await call('/api/signup', { method: 'POST', body: { name: 'A Pref', email: 'pref-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'B Pref', email: 'pref-b@test.in', password: 'password123' } });
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Pref Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
  const sub = await call('/api/push/subscriptions', { method: 'POST', cookie: B.cookie, body: keys.subscription });
  assert.equal(sub.status, 200);
});
after(() => { globalThis.fetch = realFetch; });

test('push preferences: defaults all on, new list on, master override preserves individual choices', async () => {
  let prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.master_enabled, true);
  assert.equal(prefs.lists.find((l) => l.id === listId).enabled, true);
  assert.equal(prefs.dms.find((d) => d.friend_id === A.data.user.id).enabled, true);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM chat_mutes').get().n, 0);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM dm_mutes').get().n, 0);

  const created = await call('/api/lists', { method: 'POST', cookie: B.cookie,
    body: { name: 'New Pref List', friend_ids: [A.data.user.id] } });
  prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.lists.find((l) => l.id === created.data.list.id).enabled, true,
    'newly created list defaults on');

  // Turn one individual off, then master off/on: individual choice survives.
  await call('/api/push/preferences', { method: 'PATCH', cookie: B.cookie,
    body: { list_id: listId, enabled: false } });
  let before = sent.length;
  await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'list off' } });
  assert.equal(sent.length, before, 'per-list off sends no push');
  await call(`/api/friends/${B.data.user.id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'dm still on' } });
  assert.equal(sent.length, before + 1, 'DM still pushes when only list is off');

  await call('/api/push/preferences', { method: 'PATCH', cookie: B.cookie,
    body: { master_enabled: false } });
  before = sent.length;
  await call(`/api/friends/${B.data.user.id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'master off dm' } });
  await call(`/api/lists/${created.data.list.id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'master off list' } });
  assert.equal(sent.length, before, 'master off overrides all phone push');
  const testPush = await call('/api/push/test', { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(testPush.data.sent, 0);
  assert.equal(testPush.data.master_enabled, false);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 1,
    'device subscription is unchanged by master off');
  prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.lists.find((l) => l.id === listId).enabled, false, 'individual off preserved');
  assert.equal(prefs.dms[0].enabled, true, 'individual on preserved');

  await call('/api/push/preferences', { method: 'PATCH', cookie: B.cookie,
    body: { master_enabled: true } });
  before = sent.length;
  await call(`/api/friends/${B.data.user.id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'master back on' } });
  assert.equal(sent.length, before + 1, 'master on restores individual choices');
  await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'list still off' } });
  assert.equal(sent.length, before + 1, 'list remains off after master restore');
});

test('push preferences: per-DM off and Settings/chat mute stay in sync', async () => {
  // Settings list ON deletes mute row; in-chat summary agrees.
  await call('/api/push/preferences', { method: 'PATCH', cookie: B.cookie,
    body: { list_id: listId, enabled: true } });
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM chat_mutes WHERE list_id = ? AND user_id = ?')
    .get(listId, B.data.user.id).n, 0);
  let detail = await call(`/api/lists/${listId}`, { cookie: B.cookie });
  assert.equal(detail.data.chat.muted, false);

  // In-chat mute shows as Settings OFF.
  await call(`/api/lists/${listId}/messages/mute`, { method: 'POST', cookie: B.cookie, body: { muted: true } });
  let prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.lists.find((l) => l.id === listId).enabled, false);
  // Existing mute semantics: banner/badge totals stay silent too.
  await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'muted banner check' } });
  const notes = await call('/api/chat/notifications', { cookie: B.cookie });
  assert.ok(!notes.data.new_messages.some((m) => m.body === 'muted banner check'));
  assert.equal(notes.data.lists.find((x) => x.list_id === listId).muted, true);
  await call(`/api/lists/${listId}/messages/mute`, { method: 'POST', cookie: B.cookie, body: { muted: false } });
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM chat_mutes WHERE list_id = ? AND user_id = ?')
    .get(listId, B.data.user.id).n, 0, 'unmute stores nothing; ON is default');

  // Per-DM off blocks DM push only.
  await call('/api/push/preferences', { method: 'PATCH', cookie: B.cookie,
    body: { friend_id: A.data.user.id, enabled: false } });
  let before = sent.length;
  await call(`/api/friends/${B.data.user.id}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'dm off' } });
  assert.equal(sent.length, before);
  await call(`/api/lists/${listId}/messages`, { method: 'POST', cookie: A.cookie, body: { body: 'list on again' } });
  assert.equal(sent.length, before + 1);
  prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.dms.find((d) => d.friend_id === A.data.user.id).enabled, false);

  // DM in-chat unmute syncs back to Settings ON and deletes the row.
  await call(`/api/friends/${A.data.user.id}/messages/mute`, { method: 'POST', cookie: B.cookie, body: { muted: false } });
  prefs = (await call('/api/push/preferences', { cookie: B.cookie })).data.preferences;
  assert.equal(prefs.dms.find((d) => d.friend_id === A.data.user.id).enabled, true);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM dm_mutes WHERE user_id = ? AND friend_id = ?')
    .get(B.data.user.id, A.data.user.id).n, 0);
});

test('push preferences UI markers: Preferences row, master/list/DM switches, device distinct', () => {
  const app = readAppSource();
  for (const marker of ['Push notifications', 'Master switch, every list chat and every direct chat',
    'List chats', 'Direct chats', 'role="switch"', 'aria-checked',
    'This phone', 'Phone permission off means no push on this device',
    'Master switch is off', 'same as Mute chat', '/api/push/preferences']) {
    assert.ok(app.includes(marker), marker);
  }
});
