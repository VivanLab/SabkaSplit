import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { b64url, unb64url, vapidConfigured } from '../src/webpush.js';
import { readAppSource } from './source-bundle.js';

let env, A, B, listId, subKeys, sent;
const realFetch = globalThis.fetch;

async function makeKeys() {
  const vapid = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', vapid.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', vapid.privateKey);
  const device = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const devicePub = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey));
  return {
    vapidPublic: b64url(pub),
    vapidPrivate: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }),
    device,
    subscription: {
      endpoint: 'https://push.example.test/sub/abc',
      keys: { p256dh: b64url(devicePub), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) },
    },
  };
}
function makeEnv(keys) {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql','0013_safe_chat_phase1.sql','0014_safe_chat_phase2.sql','0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, VAPID_PUBLIC_KEY: keys.vapidPublic, VAPID_PRIVATE_KEY: keys.vapidPrivate,
    VAPID_SUBJECT: 'mailto:support@example.test',
    DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } };
}
async function call(path, { method = 'GET', body, cookie } = {}) {
  const waits = [];
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
async function decrypt(body) {
  const salt = body.slice(0, 16);
  const idLen = body[20];
  const asPublic = body.slice(21, 21 + idLen);
  const cipher = body.slice(21 + idLen);
  const uaPublic = unb64url(subKeys.subscription.keys.p256dh);
  const auth = unb64url(subKeys.subscription.keys.auth);
  const asKey = await crypto.subtle.importKey('raw', asPublic,
    { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: asKey }, subKeys.device.privateKey, 256));
  const hkdf = async (saltBytes, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info },
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
  const enc = new TextEncoder();
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(auth, secret, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, cipher));
  assert.equal(plain[plain.length - 1], 2);
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}

before(async () => {
  subKeys = await makeKeys();
  env = makeEnv(subKeys);
  sent = [];
  globalThis.fetch = async (url, opts) => {
    sent.push({ url, opts });
    return new Response(null, { status: 201 });
  };
  A = await call('/api/signup', { method: 'POST', body: { name: 'A Push', email: 'push-a@test.in', password: 'password123' } });
  B = await call('/api/signup', { method: 'POST', body: { name: 'B Push', email: 'push-b@test.in', password: 'password123' } });
  const list = await call('/api/lists', { method: 'POST', cookie: A.cookie, body: { name: 'Push Trip' } });
  listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: B.cookie, body: {} });
});
after(() => { globalThis.fetch = realFetch; });

test('VAPID config, subscription validation and storage', async () => {
  assert.equal(vapidConfigured(env), true);
  assert.equal(vapidConfigured({}), false);
  const cfg = await call('/api/config');
  assert.equal(cfg.data.web_push, true);
  assert.equal(cfg.data.vapid_public_key, subKeys.vapidPublic);
  const bad = await call('/api/push/subscriptions', { method: 'POST', cookie: B.cookie,
    body: { endpoint: 'http://push.example.test/x', keys: subKeys.subscription.keys } });
  assert.equal(bad.status, 400);
  const ok = await call('/api/push/subscriptions', { method: 'POST', cookie: B.cookie,
    body: subKeys.subscription });
  assert.equal(ok.status, 200);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 1);
});

test('list message pushes encrypted payload; mute and deleted chat stay silent', async () => {
  const base = `/api/lists/${listId}/messages`;
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'Hotel booked' } });
  assert.equal(sent.length, 1);
  assert.match(sent[0].opts.headers.authorization, /^vapid t=/);
  assert.equal(sent[0].opts.headers['content-encoding'], 'aes128gcm');
  const payload = await decrypt(new Uint8Array(sent[0].opts.body));
  assert.equal(payload.title, 'Push Trip');
  assert.equal(payload.body, 'A Push: Hotel booked');
  assert.equal(payload.tag, `list-${listId}`);
  assert.equal(payload.renotify, true);
  assert.equal(payload.url, `/?chat=list&list=${listId}`);

  await call(`${base}/mute`, { method: 'POST', cookie: B.cookie, body: { muted: true } });
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'Muted one' } });
  assert.equal(sent.length, 1, 'muted chat sends no push');
  await call(`${base}/mute`, { method: 'POST', cookie: B.cookie, body: { muted: false } });

  await call(`${base}/clear`, { method: 'POST', cookie: B.cookie, body: {} });
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'After clear' } });
  assert.equal(sent.length, 2, 'clear alone does not silence new messages');

  await call(`${base}/delete-chat`, { method: 'POST', cookie: B.cookie, body: {} });
  await call(base, { method: 'POST', cookie: A.cookie, body: { body: 'Deleted chat' } });
  assert.equal(sent.length, 2, 'deleted/hidden chat sends no push');
});

test('DM push, gone subscription cleanup, unsubscribe', async () => {
  const idA = A.data.user.id;
  await call(`/api/friends/${idA}/messages`, { method: 'POST', cookie: B.cookie,
    body: { body: 'DM hello' } });
  assert.equal(sent.length, 2, 'A has no subscription');
  await call('/api/push/subscriptions', { method: 'POST', cookie: A.cookie,
    body: { ...subKeys.subscription, endpoint: 'https://push.example.test/sub/gone' } });
  globalThis.fetch = async (url, opts) => {
    sent.push({ url, opts });
    return new Response(null, { status: 410 });
  };
  await call(`/api/friends/${idA}/messages`, { method: 'POST', cookie: B.cookie,
    body: { body: 'DM again' } });
  assert.equal(sent.length, 3);
  const payload = await decrypt(new Uint8Array(sent[2].opts.body));
  assert.equal(payload.title, 'B Push');
  assert.equal(payload.body, 'DM again');
  assert.equal(payload.url, `/?chat=dm&friend=${B.data.user.id}`);
  assert.equal(env.db.prepare(
    "SELECT COUNT(*) n FROM push_subscriptions WHERE endpoint LIKE '%gone'").get().n, 0);
  const off = await call('/api/push/subscriptions', { method: 'DELETE', cookie: B.cookie,
    body: { endpoint: subKeys.subscription.endpoint } });
  assert.equal(off.status, 200);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n, 0);
});

test('push test endpoint sends to own subscriptions only', async () => {
  globalThis.fetch = async (url, opts) => { sent.push({ url, opts }); return new Response(null, { status: 201 }); };
  await call('/api/push/subscriptions', { method: 'POST', cookie: B.cookie, body: subKeys.subscription });
  const before = sent.length;
  const r = await call('/api/push/test', { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.data.sent, 1);
  assert.equal(sent.length, before + 1);
  const payload = await decrypt(new Uint8Array(sent[sent.length - 1].opts.body));
  assert.match(payload.body, /working/);
});

test('push UI, SW handler, slow polling and fallback markers', () => {
  const app = readAppSource();
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const marker of ['Phone notifications', 'push-enable', 'push-disable',
    'Notification.requestPermission', 'pushManager.subscribe',
    'add SabkaSplit to the Home Screen', 'state.pushSubscribed ? 180000',
    'state.pushSubscribed ? 15000', 'openPushTarget', 'pushResyncDone', 'push-test', 'Send test', 'sameVapidKey', 'maybeAutoAskPushPermission', 'PUSH_ASKED_KEY', 'showPushPermissionBanner', "Notification.permission !== 'default'"]) {
    assert.ok(app.includes(marker), marker);
  }
  for (const marker of ["addEventListener('push'", "addEventListener('notificationclick'",
    'showNotification', 'openWindow']) assert.ok(sw.includes(marker), marker);
});
