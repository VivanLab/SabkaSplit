import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource } from './source-bundle.js';

function makeEnv(vars = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_google_login.sql', '0003_friends.sql',
    '0004_list_icon_color.sql', '0005_offline_client_uuid.sql',
    '0006_password_reset_tokens.sql', '0008_entry_photos.sql', '0009_last_active.sql', '0010_mobile_number.sql', '0011_list_chat.sql', '0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  }
  const wrap = (sql, params = []) => ({
    bind: (...p) => wrap(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
    _exec: () => db.prepare(sql).run(...params),
  });
  return { db, env: { ...vars, DB: { prepare: (sql) => wrap(sql),
    batch: async (stmts) => { for (const s of stmts) s._exec(); return []; } } } };
}
async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const res = await worker.fetch(new Request('http://localhost' + path, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
}
const DAY = 24 * 60 * 60 * 1000;

test('inactive: signup sets last_active, login refreshes it', async () => {
  const { db, env } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST',
    body: { name: 'Active User', email: 'act@test.in', password: 'password123' } });
  assert.equal(a.status, 201);
  const row = db.prepare('SELECT last_active_at FROM users WHERE email=?').get('act@test.in');
  assert.ok(row.last_active_at > Date.now() - 60000);
  db.prepare('UPDATE users SET last_active_at=? WHERE email=?').run(Date.now() - 400 * DAY, 'act@test.in');
  const login = await call(env, '/api/login', { method: 'POST',
    body: { email: 'act@test.in', password: 'password123' } });
  assert.equal(login.status, 200);
  const after = db.prepare('SELECT last_active_at FROM users WHERE email=?').get('act@test.in');
  assert.ok(after.last_active_at > Date.now() - 60000, 'login resets 2-year clock');
});

test('inactive cleanup: dry-run deletes nothing, real run erases only 2y inactive', async () => {
  const { db, env } = makeEnv({ INACTIVE_CLEANUP_DRY_RUN: '1' });
  const old = await call(env, '/api/signup', { method: 'POST',
    body: { name: 'Old User', email: 'old@test.in', password: 'password123', upi_id: 'old@okaxis' } });
  const keep = await call(env, '/api/signup', { method: 'POST',
    body: { name: 'Keep User', email: 'keep@test.in', password: 'password123' } });
  // Shared list: old owns, keep joins; sole list of old too.
  const shared = await call(env, '/api/lists', { method: 'POST', cookie: old.cookie, body: { name: 'Shared' } });
  await call(env, `/api/join/${shared.data.list.invite_token}`, { method: 'POST', cookie: keep.cookie, body: {} });
  const sole = await call(env, '/api/lists', { method: 'POST', cookie: old.cookie, body: { name: 'Sole' } });
  db.prepare('UPDATE users SET last_active_at=? WHERE email=?').run(Date.now() - 731 * DAY, 'old@test.in');
  db.prepare('UPDATE users SET last_active_at=? WHERE email=?').run(Date.now() - 729 * DAY, 'keep@test.in');

  const dry = await worker.scheduled({}, env, {});
  assert.equal(dry.dry_run, true); assert.equal(dry.candidates, 1); assert.equal(dry.deleted, 0);
  assert.ok(db.prepare('SELECT id FROM users WHERE email=?').get('old@test.in'), 'dry-run keeps data');

  delete env.INACTIVE_CLEANUP_DRY_RUN;
  const real = await worker.scheduled({}, env, {});
  assert.equal(real.deleted, 1);
  const tomb = db.prepare("SELECT name,email,username,upi_id,last_active_at FROM users WHERE name='Deleted user'").get();
  assert.ok(tomb); assert.equal(tomb.username, null); assert.equal(tomb.upi_id, null);
  assert.ok(!db.prepare('SELECT id FROM users WHERE email=?').get('old@test.in'));
  assert.ok(db.prepare('SELECT id FROM users WHERE email=?').get('keep@test.in'), '729-day user survives');
  assert.ok(!db.prepare('SELECT id FROM lists WHERE id=?').get(sole.data.list.id), 'sole list deleted');
  const sharedRow = db.prepare('SELECT owner_id FROM lists WHERE id=?').get(shared.data.list.id);
  const keepId = db.prepare('SELECT id FROM users WHERE email=?').get('keep@test.in').id;
  assert.equal(sharedRow.owner_id, keepId, 'ownership passes to remaining member');
  // Second run: tombstone never re-counted.
  const again = await worker.scheduled({}, env, {});
  assert.equal(again.candidates, 0);
});

test('config: android drive url only when a real drive.google.com link is set', async () => {
  const { env } = makeEnv();
  let cfg = await call(env, '/api/config');
  assert.equal(cfg.data.android_drive_url, '');
  env.ANDROID_APK_DRIVE_URL = 'https://example.com/fake.apk';
  cfg = await call(env, '/api/config');
  assert.equal(cfg.data.android_drive_url, '', 'non-Drive URL rejected');
  env.ANDROID_APK_DRIVE_URL = 'https://drive.google.com/file/d/EXAMPLE/view?usp=sharing';
  cfg = await call(env, '/api/config');
  assert.match(cfg.data.android_drive_url, /^https:\/\/drive\.google\.com\//);
});

test('ui: sign-in warning, shortcut guide, android section on auth + account', () => {
  const app = readAppSource();
  const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
  const terms = readFileSync(new URL('../public/terms.html', import.meta.url), 'utf8');
  const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.ok(app.includes('Accounts inactive for 2 years are deleted with their data'));
  assert.ok(app.includes('Add to Home Screen'));
  assert.ok(app.includes('Install app'));
  assert.ok(app.includes('Download Android app (Google Drive)'));
  assert.ok(app.includes('Android app download link coming soon'));
  assert.ok(app.includes('Install unknown apps'));
  assert.ok(app.includes('More details → Install anyway'));
  assert.ok((app.match(/installGuideHtml\(\)/g) || []).length >= 2, 'auth + account');
  assert.ok(privacy.includes('Accounts inactive for 2 years'));
  assert.ok(terms.includes('Accounts inactive for 2 years'));
  assert.ok(wrangler.includes('ANDROID_APK_DRIVE_URL = "https://drive.google.com/file/d/19sMbE92G5CQdXzqQwTYr9MQ94Cv9g0vY/view?usp=drivesdk"'), 'owner Drive link set');
  assert.ok(wrangler.includes('crons = ["50 22 * * *"]'));
});
