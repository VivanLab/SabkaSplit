import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../public/names.js'); // globalThis.TKNames
require('../public/activity.js'); // TKNames ke saath load hota hai
const N = globalThis.TKNames;
const A = globalThis.TKActivity;

test('names: greeting me poora display name, sirf title kabhi nahi', () => {
  assert.equal(N.greetingName('Dr Ashish'), 'Dr Ashish');
  assert.equal(N.greetingName('  Dr.   Ashish   Chaudhary '), 'Dr. Ashish Chaudhary');
  assert.equal(N.greetingName('Mr Rajat Chaudhary'), 'Mr Rajat Chaudhary');
  assert.equal(N.greetingName('Manoj'), 'Manoj');
  assert.equal(N.greetingName(''), '');
});

test('names: displayFirstName titles chhodkar asal pehla naam deta hai', () => {
  assert.equal(N.displayFirstName('Dr Ashish'), 'Ashish');
  assert.equal(N.displayFirstName('Dr. Ashish Chaudhary'), 'Ashish');
  assert.equal(N.displayFirstName('Mr Rajat Chaudhary'), 'Rajat');
  assert.equal(N.displayFirstName('Mrs. Ruchi Chaudhary'), 'Ruchi');
  assert.equal(N.displayFirstName('Shri Manoj Kumar'), 'Manoj');
  assert.equal(N.displayFirstName('Prof. Dr. Anita Sharma'), 'Anita');
  assert.equal(N.displayFirstName('Manoj'), 'Manoj');
  assert.equal(N.displayFirstName('Dr'), 'Dr'); // sirf title ho to khali nahi
  assert.equal(N.displayFirstName(''), '');
});

test('names: avatar initials title se nahi bante', () => {
  assert.equal(N.initials('Dr Ashish'), 'A');
  assert.equal(N.initials('Dr Ashish Chaudhary'), 'AC');
  assert.equal(N.initials('Mr Rajat Chaudhary'), 'RC');
  assert.equal(N.initials('Manoj'), 'M');
  assert.equal(N.initials(''), '?');
});

test('names: lamba naam chhote greeting font class me jata hai', () => {
  assert.equal(N.greetingClass('Dr Ashish'), 'hello-name');
  assert.equal(N.greetingClass('Dr Ashish Chaudhary'), 'hello-name hello-name-long');
  assert.equal(
    N.greetingClass('Dr Ashish Kumar Chaudhary Of Ganaur'),
    'hello-name hello-name-xlong',
  );
});

test('names: Activity title/avatar me bhi title pehla naam nahi banta', () => {
  const members = [
    { id: 'me', name: 'Dr Ashish', username: 'ashishganaur' },
    { id: 'r', name: 'Mr Rajat Chaudhary', username: 'rajat' },
  ];
  const ctx = { members, meId: 'me', meName: 'Dr Ashish', entries: [] };
  const byRajat = A.activityRow(
    { action: 'entry_create', actor_id: 'r', summary: 'Mr Rajat Chaudhary added: Chai ₹100.00 (expense, paid by Mr Rajat Chaudhary)', created_at: 0 },
    ctx,
  );
  assert.equal(byRajat.title, 'Rajat added Chai');
  assert.equal(byRajat.avatarInitials, 'RC');

  const byMe = A.activityRow(
    { action: 'entry_create', actor_id: 'me', summary: 'Dr Ashish added: Chai ₹100.00 (expense, paid by Dr Ashish)', created_at: 0 },
    ctx,
  );
  assert.equal(byMe.title, 'You added Chai');
  assert.equal(byMe.avatarInitials, 'A');
});

test('names UI: home greeting full name + wrap layout + version/shell markers', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');

  assert.ok(app.includes('Hello, ${esc(greetingName(state.me.name))}'));
  assert.ok(app.includes('class="topline home-topline"'));
  assert.ok(!app.includes("state.me.name.split(' ')[0]"), 'greeting first-word bug gaya');
  assert.ok(!app.includes(".split(' ')[0]"), 'app me title ko first name manne wala code nahi');
  assert.match(css, /\.home-topline\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.home-topline \.hello-name\{[^}]*white-space:normal/);
  assert.match(css, /\.home-topline \.hello-name\{[^}]*overflow:visible/);
  assert.match(css, /\.topline \.net\{[^}]*white-space:nowrap/);
  assert.ok(index.includes('/names.js?v=ss-v1.12.29'));
  assert.ok(index.indexOf('/names.js') < index.indexOf('/activity.js'));
  assert.ok(index.indexOf('/names.js') < index.indexOf('/app.js'));
  assert.ok(sw.includes("'/names.js?v=ss-v1.12.29'"));
  assert.ok(app.includes("VERSION = 'ss-v1.12.29'"));
  assert.ok(worker.includes("APP_VERSION = 'ss-v1.12.29'"));
});
