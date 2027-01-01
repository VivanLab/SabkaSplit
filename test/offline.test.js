import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql', '0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, env: { DB: {
    prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; },
  } } };
}
let db, env;
before(() => { ({ db, env } = makeEnv()); });
async function call(path, { method='GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type':'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie')||'').split(';')[0] || cookie };
}

test('offline sync: same client_uuid twice = one entry (idempotent)', async () => {
  const a = await call('/api/signup', { method:'POST', body:{ name:'Off A', email:'offa@test.in', password:'password123' } });
  const list = await call('/api/lists', { method:'POST', cookie:a.cookie, body:{ name:'Offline Trip' } });
  const listId = list.data.list.id;
  const detail = await call(`/api/lists/${listId}`, { cookie:a.cookie });
  const me = detail.data.members[0].id;
  const payload = { type:'expense', description:'Petrol offline', amount_paise:50000, payer_id:me,
    entry_date:'2026-12-24', split_type:'equal', parts:[{ member_id:me }],
    client_uuid:'11111111-2222-4333-8444-555555555555' };
  const first = await call(`/api/lists/${listId}/entries`, { method:'POST', cookie:a.cookie, body:payload });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  // Net kat gaya tha, phone ne dobara bheja — duplicate nahi banna chahiye.
  const again = await call(`/api/lists/${listId}/entries`, { method:'POST', cookie:a.cookie, body:payload });
  assert.equal(again.status, 200);
  assert.equal(again.data.deduped, true);
  assert.equal(again.data.entry_id, first.data.entry_id);
  const after = await call(`/api/lists/${listId}`, { cookie:a.cookie });
  assert.equal(after.data.entries.length, 1);
  assert.equal(after.data.entries[0].client_uuid, payload.client_uuid);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM history WHERE action=?').get('entry_create').c, 1);
});

test('offline sync after member removed / list gone: clear error, nothing inserted', async () => {
  const a = await call('/api/signup', { method:'POST', body:{ name:'Off B', email:'offb@test.in', password:'password123' } });
  const b = await call('/api/signup', { method:'POST', body:{ name:'Off C', email:'offc@test.in', password:'password123' } });
  const list = await call('/api/lists', { method:'POST', cookie:a.cookie, body:{ name:'Gone Trip' } });
  const listId = list.data.list.id;
  await call(`/api/join/${list.data.list.invite_token}`, { method:'POST', cookie:b.cookie, body:{} });
  const detail = await call(`/api/lists/${listId}`, { cookie:b.cookie });
  const meB = detail.data.members.find((m) => m.email === 'offc@test.in').id;
  // B offline tha, isi beech membership gayi (seedha DB se hatao).
  db.prepare('DELETE FROM list_members WHERE list_id=? AND user_id=?').run(listId, meB);
  const payload = { type:'expense', description:'Chai offline', amount_paise:10000, payer_id:meB,
    entry_date:'2026-12-24', split_type:'equal', parts:[{ member_id:meB }],
    client_uuid:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' };
  const res = await call(`/api/lists/${listId}/entries`, { method:'POST', cookie:b.cookie, body:payload });
  assert.equal(res.status, 403);
  assert.match(res.data.error, /not a member/i);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM entries WHERE client_uuid=?').get(payload.client_uuid).c, 0);
  // List hi delete ho gayi ho to 404 — phone par entry queue me rahegi.
  const gone = await call('/api/lists/00000000-0000-4000-8000-000000000000/entries',
    { method:'POST', cookie:b.cookie, body:payload });
  assert.equal(gone.status, 404);
});

test('frontend offline queue: IndexedDB, auto-sync triggers, pending UI, no silent loss', () => {
  const app = readAppSource();
  for (const marker of [
    "indexedDB.open('tk-offline'", 'Waiting to sync', 'client_uuid',
    "addEventListener('online'", 'visibilitychange', 'Sync now',
    'Offline — entries will sync when internet returns',
    'Saved on this phone', 'Discard', 'Copy details',
    'Editing a synced entry', 'Deleting a synced entry',
    'Creating a list', 'Marking a payment',
  ]) assert.ok(app.includes(marker), 'missing marker: ' + marker);
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /ss-v1.12.81/);
  assert.match(sw, /receipt\.js/);
});
