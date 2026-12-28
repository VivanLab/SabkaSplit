import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
test('account redesign: profile card + menu rows + logout, no fake rows', () => {
  for (const m of ['account-profile-card','account-avatar','Your profile','Login details','Preferences','Install app','Export data','Info','Tell a friend','id="logout"','data-account-view','id="account-back"']) assert.ok(app.includes(m), m);
  for (const fake of ['Go Premium','Bank account','eSIM','Rate the app']) assert.ok(!app.includes(fake), fake);
  assert.ok(!app.includes("navItem('admin'"), 'no Admin footer tab');
  assert.ok(app.includes('class="admin-link"'), 'Admin pill in Account header');
  assert.ok(css.includes('.account-row') && css.includes('var(--card)'), 'theme-aware rows');
  assert.ok(app.includes("VERSION = 'tk-v1.12.13'"));
});
