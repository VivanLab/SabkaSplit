// Local-only dev server: Worker API + /public static + SQLite file DB.
// Cloudflare par ye file deploy nahi hoti. Chalao: node scripts/local-dev.mjs
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { extname, join } from 'node:path';
import worker from '../src/worker.js';

const dbPath = process.env.TK_LOCAL_DB || '/tmp/travel-khata-local.db';
const fresh = !existsSync(dbPath);
const db = new DatabaseSync(dbPath);
if (fresh) {
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_google_login.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_friends.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0004_list_icon_color.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0005_offline_client_uuid.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0006_password_reset_tokens.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0008_entry_photos.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0007_perf_indexes.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0009_last_active.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0010_mobile_number.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0011_list_chat.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0012_friend_dm.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0013_safe_chat_phase1.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0014_safe_chat_phase2.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0015_web_push.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0016_safe_chat_pin.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0017_cashbook.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0018_invite_expiry.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0019_email_verification.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0020_csv_import.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0021_push_preferences.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0022_settlement_objections.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0023_cashbook_csv_import.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0024_import_opening_balance.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0025_import_complete.sql', import.meta.url), 'utf8'));
}
// Purani local DB par naye column (live D1 migration jaisa hi).
{
  const cols = db.prepare('PRAGMA table_info(lists)').all().map((c) => c.name);
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('mobile_number')) db.exec('ALTER TABLE users ADD COLUMN mobile_number TEXT');
  if (!userCols.includes('safe_chat_pin_hash')) db.exec('ALTER TABLE users ADD COLUMN safe_chat_pin_hash TEXT');
  if (!userCols.includes('email_verified_at')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified_at INTEGER');
    db.exec('UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS email_verification_tokens (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_email_verification_user ON email_verification_tokens(user_id)');
  if (!userCols.includes('push_notifications_enabled')) {
    db.exec('ALTER TABLE users ADD COLUMN push_notifications_enabled INTEGER NOT NULL DEFAULT 1');
  }
  const entryCols = db.prepare('PRAGMA table_info(entries)').all().map((c) => c.name);
  if (!entryCols.includes('import_batch_id')) {
    db.exec(readFileSync(new URL('../migrations/0020_csv_import.sql', import.meta.url), 'utf8'));
  }
  if (!cols.includes('icon')) db.exec('ALTER TABLE lists ADD COLUMN icon TEXT');
  if (!cols.includes('color')) db.exec('ALTER TABLE lists ADD COLUMN color TEXT');
  db.exec(readFileSync(new URL('../migrations/0008_entry_photos.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0011_list_chat.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0012_friend_dm.sql', import.meta.url), 'utf8'));
  const chatCols = db.prepare('PRAGMA table_info(chat_messages)').all().map((c) => c.name);
  if (!chatCols.includes('kind')) {
    db.exec(readFileSync(new URL('../migrations/0013_safe_chat_phase1.sql', import.meta.url), 'utf8'));
  }
  db.exec(readFileSync(new URL('../migrations/0014_safe_chat_phase2.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0015_web_push.sql', import.meta.url), 'utf8'));
  if (!cols.includes('kind')) db.exec(readFileSync(new URL('../migrations/0017_cashbook.sql', import.meta.url), 'utf8'));
  const settlementCols = db.prepare('PRAGMA table_info(settlements)').all().map((c) => c.name);
  if (!settlementCols.includes('marked_by_id')) {
    db.exec(readFileSync(new URL('../migrations/0022_settlement_objections.sql', import.meta.url), 'utf8'));
  }
  const cashCols = db.prepare('PRAGMA table_info(cash_entries)').all().map((c) => c.name);
  if (!cashCols.includes('import_batch_id')) {
    db.exec(readFileSync(new URL('../migrations/0023_cashbook_csv_import.sql', import.meta.url), 'utf8'));
  }
  const batchCols = db.prepare('PRAGMA table_info(import_batches)').all().map((c) => c.name);
  if (batchCols.length && !batchCols.includes('opening_before_paise')) {
    db.exec(readFileSync(new URL('../migrations/0024_import_opening_balance.sql', import.meta.url), 'utf8'));
  }
  if (batchCols.length && !batchCols.includes('completed_at')) {
    db.exec(readFileSync(new URL('../migrations/0025_import_complete.sql', import.meta.url), 'utf8'));
  }
}

const wrap = (sql, params = []) => ({
  bind: (...p) => wrap(sql, p),
  first: async () => db.prepare(sql).get(...params) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...params) }),
  run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes) } }; },
  _exec: () => db.prepare(sql).run(...params),
});
const env = {
  // Google login local test: GOOGLE_CLIENT_ID/SECRET env se (redirect URI
  // Google console me http://localhost:8791/api/auth/google/callback jodo).
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  BREVO_API_KEY: process.env.BREVO_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  DB: { prepare: (sql) => wrap(sql), batch: async (s) => { for (const x of s) x._exec(); return []; } },
  ASSETS: {
    fetch: async (request) => {
      const url = new URL(request.url);
      let file = join(process.cwd(), 'public', url.pathname === '/' ? 'index.html' : url.pathname);
      if (!existsSync(file)) file = join(process.cwd(), 'public', 'index.html'); // SPA fallback (/join/...)
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
      return new Response(readFileSync(file), { headers: { 'content-type': types[extname(file)] || 'application/octet-stream' } });
    },
  },
};

const port = Number(process.env.PORT || 8791);
createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method, headers: req.headers,
    body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Travel Khata local: http://localhost:${port} (db: ${dbPath})`));
