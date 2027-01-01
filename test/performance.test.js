import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readWorkerSource } from './source-bundle.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const m of ['0001_init', '0002_google_login', '0003_friends', '0004_list_icon_color', '0005_offline_client_uuid', '0006_password_reset_tokens', '0007_perf_indexes', '0008_entry_photos', '0009_last_active', '0010_mobile_number', '0011_list_chat', '0012_friend_dm', '0013_safe_chat_phase1', '0014_safe_chat_phase2', '0015_web_push','0016_safe_chat_pin','0017_cashbook','0018_invite_expiry', '0019_email_verification', '0020_csv_import', '0021_push_preferences', '0022_settlement_objections', '0025_import_complete', '0026_full_app_lock']) {
    db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'));
  }
  let queries = 0;
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => { queries++; return db.prepare(sql).get(...params) ?? null; },
    all: async () => { queries++; return { results: db.prepare(sql).all(...params) }; },
    run: async () => { queries++; const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return {
    env: { DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } },
    count: () => queries,
    reset: () => { queries = 0; },
  };
}

async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}

test('activity: ek endpoint, list detail parallel, query count kam', async () => {
  const { env, count, reset } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST', body: { name: 'Perf A', email: 'pa@test.in', password: 'password123' } });
  const b = await call(env, '/api/signup', { method: 'POST', body: { name: 'Perf B', email: 'pb@test.in', password: 'password123' } });
  const listIds = [];
  for (const name of ['Trip One', 'Trip Two']) {
    const list = await call(env, '/api/lists', { method: 'POST', cookie: a.cookie, body: { name } });
    listIds.push(list.data.list.id);
    await call(env, `/api/join/${list.data.list.invite_token}`, { method: 'POST', cookie: b.cookie, body: {} });
    const detail = await call(env, `/api/lists/${list.data.list.id}`, { cookie: a.cookie });
    const ids = detail.data.members.map((m) => m.id);
    for (let i = 0; i < 5; i++) {
      await call(env, `/api/lists/${list.data.list.id}/entries`, {
        method: 'POST', cookie: a.cookie,
        body: { type: 'expense', description: `Item ${i}`, amount_paise: 10000, payer_id: ids[0], entry_date: '2026-12-25', split_type: 'shares', parts: ids.map((id) => ({ member_id: id, shares: 1 })) },
      });
    }
  }
  reset();
  const t0 = performance.now();
  const activity = await call(env, '/api/activity', { cookie: a.cookie });
  const activityMs = performance.now() - t0;
  assert.equal(activity.status, 200);
  assert.ok(activity.data.rows.length >= 10);
  assert.equal(activity.data.entries.length, 10);
  assert.ok(activity.data.members.length >= 4);
  assert.ok(count() <= 4, `activity queries=${count()}`); // auth + 3 parallel
  assert.ok(activityMs < 500, `activity ${activityMs}ms`);

  reset();
  const t1 = performance.now();
  const detail = await call(env, `/api/lists/${listIds[0]}`, { cookie: a.cookie });
  const detailMs = performance.now() - t1;
  assert.equal(detail.status, 200);
  assert.equal(detail.data.entries.length, 5);
  assert.equal(detail.data.entries[0].splits.length, 2);
  assert.ok(count() <= 8, `detail queries=${count()}`); // auth + 7 parallel (chat summary included)
  assert.ok(detailMs < 500, `detail ${detailMs}ms`);
  console.log(`perf local: activity ${activityMs.toFixed(1)}ms, detail ${detailMs.toFixed(1)}ms`);
});

test('perf markers: cache, instant open, lazy precache band, version', () => {
  const app = readAppSource();
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const workerSrc = readWorkerSource();
  assert.ok(app.includes("VERSION = 'ss-v1.12.81'"));
  assert.ok(workerSrc.includes("APP_VERSION = 'ss-v1.12.81'"));
  assert.ok(app.includes('GET_CACHE_TTL_MS = 15000'));
  assert.ok(app.includes('invalidateGetCache'));
  assert.ok(app.includes("api('/api/activity')"));
  assert.ok(app.includes('Turant kholo cache se'));
  assert.ok(app.includes('lastRenderedHtml'));
  for (const lazy of ['/receipt.js?v=', '/autocrop.js?v=', '/qrcode.js?v=', '/pdf.js?v=']) {
    assert.ok(!sw.includes(lazy), `precache me nahi hona chahiye: ${lazy}`);
  }
});
