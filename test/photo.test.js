import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';

const require = createRequire(import.meta.url);
require('../public/photo.js');
const TKPhoto = globalThis.TKPhoto;
const app = readAppSource();
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const css = readStyleSource();

test('photo: compression binary-search fits <=20480 at max quality', async () => {
  // Fake encoder: size grows with quality and dimensions.
  const encode = async ({ format, width, height, quality }) => ({
    type: format,
    size: Math.round(width * height * quality * 0.08),
  });
  const out = await TKPhoto.compressWithEncoder({ width: 4000, height: 3000 }, encode);
  assert.equal(out.mime, 'image/avif');
  assert.ok(out.size <= TKPhoto.MAX_BYTES, `${out.size} <= 20480`);
  assert.ok(out.quality > 0.3, 'quality searched upward, not floor');
});

test('photo: AVIF unsupported falls back WebP then JPEG, still <=20KB', async () => {
  const noAvif = async ({ format, width, height, quality }) =>
    format === 'image/avif' ? null
      : { type: format, size: Math.round(width * height * quality * 0.05) };
  const webp = await TKPhoto.compressWithEncoder({ width: 3000, height: 2000 }, noAvif);
  assert.equal(webp.mime, 'image/webp');
  assert.ok(webp.size <= 20480);

  const jpegOnly = async ({ format, width, height, quality }) =>
    format !== 'image/jpeg' ? { type: 'image/png', size: 999999 }
      : { type: format, size: Math.round(width * height * quality * 0.05) };
  const jpeg = await TKPhoto.compressWithEncoder({ width: 3000, height: 2000 }, jpegOnly);
  assert.equal(jpeg.mime, 'image/jpeg');
  assert.ok(jpeg.size <= 20480);
});

test('photo: huge noisy image shrinks dimensions until it fits', async () => {
  const encode = async ({ format, width, height, quality }) => ({
    type: format, size: Math.round(width * height * (0.2 + quality)),
  });
  const out = await TKPhoto.compressWithEncoder({ width: 6000, height: 4000 }, encode);
  assert.ok(out.size <= 20480);
  assert.ok(Math.max(out.width, out.height) < 1600, 'dimensions reduced');
});

function makeEnv() {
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
  return { db, env: { DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } } } };
}

// Minimal valid-magic AVIF-ish bytes (ftyp avif) for API tests.
const avifBytes = (n = 200) => {
  const b = new Uint8Array(n);
  b.set([0, 0, 0, 24], 0);
  b.set([...'ftypavif'].map((c) => c.charCodeAt(0)), 4);
  return b;
};
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

test('photo API: attach, member view, non-member blocked, export, delete cascade', async () => {
  const { db, env } = makeEnv();
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const res = await worker.fetch(new Request('http://localhost' + path, {
      method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }), env);
    const data = await res.clone().json().catch(() => ({}));
    return { status: res.status, data, res, cookie: (res.headers.get('set-cookie') || '').split(';')[0] || cookie };
  };
  const a = await call('/api/signup', { method: 'POST', body: { name: 'Photo A', email: 'pa@test.in', password: 'password123' } });
  const outsider = await call('/api/signup', { method: 'POST', body: { name: 'Out Sider', email: 'out@test.in', password: 'password123' } });
  const list = await call('/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Photo List' } });
  const listId = list.data.list.id;
  const detail0 = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  const idA = detail0.data.members[0].id;

  const photo = { mime: 'image/avif', data_base64: b64(avifBytes()), width: 1200, height: 900 };
  const exp = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Bill with photo', amount_paise: 50000, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }], photo,
  } });
  assert.equal(exp.status, 201, JSON.stringify(exp.data));
  const entryId = exp.data.entry_id;

  const detail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.equal(detail.data.entries[0].has_photo, true);
  assert.ok(!('data' in detail.data.entries[0]), 'list detail carries has_photo only, no photo blob');
  assert.equal(detail.data.entries[0].photo_mime, 'image/avif');
  assert.equal(detail.data.entries[0].photo_bytes, 200);

  const view = await call(`/api/lists/${listId}/entries/${entryId}/photo`, { cookie: a.cookie });
  assert.equal(view.status, 200);
  assert.equal(view.res.headers.get('content-type'), 'image/avif');
  assert.equal((await view.res.arrayBuffer()).byteLength, 200);

  // Purani 25KB photo (naye 20KB cap se badi) ab bhi khulti hai.
  db.prepare('UPDATE entry_photos SET data = ?, byte_size = 25600 WHERE entry_id = ?')
    .run(Buffer.from(avifBytes(25600)), entryId);
  const oldView = await call(`/api/lists/${listId}/entries/${entryId}/photo`, { cookie: a.cookie });
  assert.equal(oldView.status, 200);
  assert.equal((await oldView.res.arrayBuffer()).byteLength, 25600);

  const blocked = await call(`/api/lists/${listId}/entries/${entryId}/photo`, { cookie: outsider.cookie });
  assert.equal(blocked.status, 403, 'non-member cannot view photo');
  const anon = await call(`/api/lists/${listId}/entries/${entryId}/photo`);
  assert.equal(anon.status, 401);

  // Oversize + fake magic rejected
  const big = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Big', amount_paise: 100, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }],
    photo: { mime: 'image/avif', data_base64: b64(avifBytes(20481)) },
  } });
  assert.equal(big.status, 400);
  const fake = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'Fake', amount_paise: 100, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }],
    photo: { mime: 'image/jpeg', data_base64: b64(avifBytes()) },
  } });
  assert.equal(fake.status, 201, 'mislabelled photo self-heals to real format');
  const fakeDetail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.ok(fakeDetail.data.entries.some((e) => e.photo_mime === 'image/avif'));

  // Export carries the photo
  const expRes = await call('/api/me/export.json', { cookie: a.cookie });
  assert.equal(expRes.data.lists[0].entries[0].photo.mime, 'image/avif');
  assert.equal(expRes.data.lists[0].entries[0].photo.data_base64, photo.data_base64);

  const noPhoto = await call(`/api/lists/${listId}/entries`, { method: 'POST', cookie: a.cookie, body: {
    type: 'expense', description: 'No photo', amount_paise: 100, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }],
  } });
  assert.equal(noPhoto.status, 201);
  const mixedDetail = await call(`/api/lists/${listId}`, { cookie: a.cookie });
  assert.equal(mixedDetail.data.entries.find((e) => e.description === 'No photo').has_photo, false);

  // Remove via PATCH photo:null
  const patch = await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'PATCH', cookie: a.cookie, body: {
    type: 'expense', description: 'Bill with photo', amount_paise: 50000, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }], photo: null,
  } });
  assert.equal(patch.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM entry_photos').get().c, 1, 'only self-healed fake entry photo remains');

  // Re-attach then delete entry -> photo gone
  await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'PATCH', cookie: a.cookie, body: {
    type: 'expense', description: 'Bill with photo', amount_paise: 50000, payer_id: idA,
    entry_date: '2026-12-26', split_type: 'equal', parts: [{ member_id: idA }], photo,
  } });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM entry_photos').get().c, 2);
  await call(`/api/lists/${listId}/entries/${entryId}`, { method: 'DELETE', cookie: a.cookie });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM entry_photos').get().c, 1, 'delete entry deletes its photo');
});

test('photo: UI markers + version ss-v1.12.78', () => {
  assert.ok(app.includes('entry-photo-icon'));
  assert.ok(app.includes('Receipt photo attached'));
  assert.ok(app.includes('x.payload?.photo'), 'offline pending photo shows icon');
  assert.ok(app.includes('Upload Bill'));
  assert.ok(app.includes('compressReceiptPhoto'));
  assert.ok(app.includes('detail-photo'));
  assert.ok(index.includes('/photo.js?v=ss-v1.12.81'));
  assert.ok(sw.includes("'/photo.js?v=ss-v1.12.81'"));
  assert.ok(app.includes("VERSION = 'ss-v1.12.81'"));
  // Auto crop ke baad sirf crop area upload: moderate confidence quad
  // bhi lagta hai, Full sirf user tap par, margin na ke barabar, aur
  // warped canvas hi compress hota hai.
  assert.ok(app.includes('safeUpload: true'));
  assert.ok(app.includes('alreadyCropped: true'));
  assert.ok(!app.includes('found.confidence >= 0.55'));
  assert.ok(!app.includes('full photo selected'));
  assert.ok(app.includes('* 1.005'));
  assert.ok(app.includes('warpQuadPixels'));
  assert.ok(app.includes('entryPhoto = await window.TKPhoto.compressReceiptPhoto(source)'));
  assert.ok(app.includes("chooseScanSource(attachPhoto, 'Upload Bill')"));
  // Scan Bill: description row ka camera gaya, Upload Bill ke
  // bagal me Scan Bill button, wahi purana scan flow.
  assert.ok(app.includes('id="f-scan-bill"'));
  assert.ok(app.includes('Scan Bill'));
  assert.ok(!app.includes('id="f-camera"'));
  assert.ok(!app.includes('Camera or gallery'));
  assert.ok(app.includes('chooseScanSource(runScan)'));
  assert.ok(app.includes('fieldrow descrow'));
  // v1.12.7: crop view chhota + padding, handles cut nahi; full photo
  // viewer close/download ke saath; compression 20KB max.
  assert.equal(TKPhoto.MAX_BYTES, 20480);
  assert.ok(css.includes('padding:28px'));
  assert.ok(css.includes('100dvh - 260px'));
  assert.ok(app.includes('openPhotoViewer'));
  assert.ok(app.includes('photoview-download'));
  assert.ok(app.includes('photoview-close'));
  assert.ok(app.includes('navigator.canShare'));
  assert.ok(css.includes('.photoview-stage img{max-width:100%;max-height:100%;object-fit:contain'));
  assert.ok(!app.includes('target="_blank" rel="noopener"><img'));
});

test('photo: mislabelled AVIF bytes are detected and relabelled honestly', async () => {
  const jpegHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
  assert.equal(TKPhoto.detectFormat(jpegHead), 'image/jpeg');
  assert.equal(TKPhoto.detectFormat(avifBytes()), 'image/avif');
  // Safari claims AVIF but returns JPEG bytes: must fall back, never label AVIF.
  const safari = async ({ format, width, height, quality }) => {
    const size = Math.round(width * height * quality * 0.05);
    if (format === 'image/avif') return { type: 'image/avif', head: jpegHead, size };
    if (format === 'image/webp') return { type: 'image/png', size };
    return { type: format, head: jpegHead, size };
  };
  const out = await TKPhoto.compressWithEncoder({ width: 3000, height: 2000 }, safari);
  assert.equal(out.mime, 'image/jpeg');
  assert.ok(out.size <= 20480);
  // Payload self-heal: data_url labelled avif, bytes jpeg -> jpeg payload.
  const payload = TKPhoto.photoPayload({
    mime: 'image/avif', width: 10, height: 10,
    data_url: 'data:image/avif;base64,' + Buffer.from(jpegHead).toString('base64'),
  });
  assert.equal(payload.mime, 'image/jpeg');
  // No KB text in user-visible app strings.
  assert.ok(!app.includes("'KB'") && !app.includes('20KB'));
  assert.ok(app.includes('Saving photo'));
  assert.ok(app.includes('timeoutMs: payload.photo ? 60000'));
});
