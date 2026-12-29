import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const m of ['0001_init', '0002_google_login', '0003_friends', '0004_list_icon_color', '0005_offline_client_uuid', '0006_password_reset_tokens', '0007_perf_indexes', '0008_entry_photos', '0009_last_active', '0010_mobile_number', '0011_list_chat', '0012_friend_dm', '0013_safe_chat_phase1', '0014_safe_chat_phase2', '0015_web_push']) {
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

test('login: lists response me hi, kam queries, wrong password 401', async () => {
  const { env, count, reset } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST', body: { name: 'Login A', email: 'la@test.in', password: 'password123' } });
  assert.equal(a.status, 201);
  assert.deepEqual(a.data.lists, []);
  const list = await call(env, '/api/lists', { method: 'POST', cookie: a.cookie, body: { name: 'Trip' } });
  assert.equal(list.status, 201);

  reset();
  const t0 = performance.now();
  const login = await call(env, '/api/login', { method: 'POST', body: { email: 'la@test.in', password: 'password123' } });
  const ms = performance.now() - t0;
  assert.equal(login.status, 200);
  assert.equal(login.data.user.email, 'la@test.in');
  assert.equal(login.data.lists.length, 1, 'home lists login ke saath hi');
  assert.equal(login.data.lists[0].name, 'Trip');
  assert.equal(login.data.version, 'ss-v1.12.43');
  // rate-limit(1) + user(1) + session(1) + lists+members ek query(1)
  assert.ok(count() <= 4, `login queries=${count()}`);
  console.log(`login local: ${ms.toFixed(1)}ms queries=${count()}`);

  const wrong = await call(env, '/api/login', { method: 'POST', body: { email: 'la@test.in', password: 'galat-password' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error, 'Wrong email or password');
});

test('bootstrap 401 me config, alag /api/config call nahi chahiye', async () => {
  const { env } = makeEnv();
  const boot = await call(env, '/api/bootstrap');
  assert.equal(boot.status, 401);
  assert.equal(boot.data.google_login, false);
  assert.equal(boot.data.email_reset, false);
  assert.equal(boot.data.version, 'ss-v1.12.43');
});

test('login UI: instant loading, double-tap guard, visible error, timeout', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const workerSrc = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.ok(app.includes("VERSION = 'ss-v1.12.43'"));
  assert.ok(workerSrc.includes("APP_VERSION = 'ss-v1.12.43'"));
  assert.ok(app.includes('let authBusy = false'));
  assert.ok(app.includes('if (authBusy) return'));
  assert.ok(app.includes("'Logging in…'"));
  assert.ok(app.includes('class="spinner"'));
  assert.ok(app.includes("btn.disabled = true"));
  assert.ok(app.includes('id="auth-err"'));
  assert.ok(app.includes('role="alert"'));
  assert.ok(app.includes('Enter a valid email'));
  assert.ok(app.includes('AbortController'));
  assert.ok(app.includes('Network is very slow'));
  assert.ok(app.includes('Array.isArray(data.lists)'));
  assert.ok(css.includes('.spinner{'));
  assert.ok(css.includes('@keyframes tk-spin'));
  assert.ok(workerSrc.includes('RETURNING count'), 'rate-limit ek atomic query');
  assert.ok(workerSrc.includes('Promise.all(['), 'login parallel');
  // Professional auth redesign markers
  assert.ok(app.includes('auth-hero'));
  assert.ok(app.includes('auth-logo'));
  assert.ok(app.includes('Welcome back'));
  assert.ok(app.includes('EYE_SVG'));
  assert.ok(!app.includes('>👁</button>'), 'emoji eye nahi, SVG eye');
  assert.ok(app.includes('google-soon'));
  assert.ok(app.includes('auth-links'));
  assert.ok(app.includes('retry_after_seconds'));
  assert.ok(app.includes('login is locked'));
  assert.ok(css.includes('input:-webkit-autofill'));
  assert.ok(css.includes('-webkit-text-fill-color:var(--ink)'));
  assert.ok(css.includes('0 0 0 1000px var(--field) inset'));
  assert.ok(css.includes('.auth-card{'));
  assert.ok(workerSrc.includes("'retry-after'"));
});

test('auth zero-scroll + optimistic login paint', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.ok(css.includes('body.auth-mode{position:fixed;inset:0'));
  assert.ok(css.includes('height:var(--auth-vh,100dvh)'));
  assert.ok(css.includes('overflow:hidden'));
  assert.ok(css.includes('body.auth-keyboard .auth-hero{display:none}'));
  assert.ok(css.includes('@media (max-height:720px)'));
  assert.ok(app.includes('setAuthMode(true)'));
  assert.ok(app.includes('visualViewport'));
  assert.ok(app.includes('optimisticAuth'));
  assert.ok(app.includes('formTouched'));
  assert.ok(!app.includes("errBox.scrollIntoView"), 'auth error page ko scroll nahi karega');
  assert.ok(sw.includes("url.pathname.startsWith('/api/')) return"), 'SW API bypass');
});

test('logout -> login same session: home render, auth DOM par dedupe nahi', async () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  // Root cause: logout ke baad renderAuth DOM badal deta tha par
  // lastRenderedHtml purani Account screen ka rehta tha; same user dobara
  // login kare to render() html wahi samajh kar DOM badalna skip kar deta
  // tha — login ho jata, page login hi rehta, restart par home milta.
  assert.ok(app.includes("function renderAuth(mode, errMsg = '', okMsg = '', values = {}, lockSeconds = 0) {\n  // Auth DOM"));
  assert.ok(app.includes("!$app.querySelector('.auth-wrap')"), 'auth DOM dikh raha ho to render kabhi skip nahi');
  assert.ok(app.includes("state.tab = 'lists'; state.listTab = 'entries'; state.list = null; state.menuOpen = false; state.profileEdit = false;"),
    'auth success par seedha home tab');
  assert.ok(app.includes("state.listCache = {}; state.friends = null; state.activity = null;"),
    'logout par purana user state saaf');
  // Server side same-session cycle: signup -> logout -> wrong -> login -> bootstrap
  const { env } = makeEnv();
  const a = await call(env, '/api/signup', { method: 'POST', body: { name: 'Cycle A', email: 'cycle@test.in', password: 'password123' } });
  assert.equal(a.status, 201);
  assert.ok(Array.isArray(a.data.lists), 'signup transition ke liye lists saath');
  const out = await call(env, '/api/logout', { method: 'POST', cookie: a.cookie, body: {} });
  assert.equal(out.status, 200);
  const dead = await call(env, '/api/bootstrap', { cookie: a.cookie });
  assert.equal(dead.status, 401, 'logout ke baad purana session band');
  const wrong = await call(env, '/api/login', { method: 'POST', body: { email: 'cycle@test.in', password: 'galat-password' } });
  assert.equal(wrong.status, 401, 'wrong password login page par hi rakhe');
  const login = await call(env, '/api/login', { method: 'POST', body: { email: 'cycle@test.in', password: 'password123' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.version, 'ss-v1.12.43');
  const boot = await call(env, '/api/bootstrap', { cookie: login.cookie });
  assert.equal(boot.status, 200, 'naya session turant kaam kare, restart nahi');
  assert.equal(boot.data.user.email, 'cycle@test.in');
});
