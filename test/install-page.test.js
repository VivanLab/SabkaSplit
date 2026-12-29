import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';

const app = readAppSource() + readFileSync(new URL('../public/install.js', import.meta.url), 'utf8');
const css = readStyleSource();
const start = app.indexOf('function installButtonHtml()');
const end = app.indexOf('// ---------- boot ----------', start);
const install = app.slice(start, end);

test('install page: English hero, status and true benefits', () => {
  for (const x of ['installPageHtml', 'Install SabkaSplit', 'App installed on this phone',
    'Completely free', 'No Play Store needed', 'Updates automatically',
    'Choose your phone', 'Follow only the card for your phone'])
    assert.ok(install.includes(x), x);
  for (const hinglish of ['aaye to kya karein', 'Download ki hui', 'maange to',
    'Install ke baad', 'Home screen par', '(ya <b>Add'])
    assert.ok(!install.includes(hinglish), hinglish);
});

test('install page: separate iPhone and Android cards with exact paths', () => {
  for (const x of ['iPhone · Safari', 'Share', 'Add to Home Screen', 'Tap Add',
    'Android · Chrome', '⋮ menu', 'Install app', 'Add to Home screen', 'Tap Install',
    'install-path', 'install-step-number'])
    assert.ok(install.includes(x), x);
  assert.ok(install.includes('aria-label="Share, then Add to Home Screen, then Add"'));
  assert.ok(install.includes('aria-label="Chrome menu, then Install app or Add to Home screen, then Install"'));
});

test('install page: APK download and warning steps stay safe', () => {
  for (const x of ['Android app file', 'Download Android app', 'Google Drive',
    'SabkaSplit.apk', 'Allow from this source', 'Install unknown apps',
    'More details → Install anyway', 'not on the Play Store yet',
    'Sign in with the same email', 'Only install the file from the SabkaSplit link above'])
    assert.ok(install.includes(x), x);
  assert.ok(install.includes("target=\"_blank\" rel=\"noopener\""));
  assert.ok(app.includes("if (sub === 'install') return `${head}${installPageHtml()}`;"));
});

test('install page: sticky, no-cut and theme-safe CSS', () => {
  for (const x of ['.install-hero{', '.install-platform-card{', '.install-path{',
    '.install-step{', '.install-why{', '@media (max-width:420px)',
    '@media (max-width:360px)', 'overflow-wrap:anywhere'])
    assert.ok(css.includes(x), x);
  assert.ok(app.includes('stickyhead account-sticky'));
  assert.ok(app.includes("VERSION = 'ss-v1.12.44'"));
});

test('auth install guide: same English cards, compact expandable, keyboard-safe', () => {
  const guideStart = app.indexOf('function installGuideHtml()');
  const guideEnd = app.indexOf('function installPageHtml()', guideStart);
  const guide = app.slice(guideStart, guideEnd);
  for (const x of ['<details class="install-guide install-guide-compact">',
    'Make SabkaSplit an app on your phone', 'iPhone · Android · APK',
    'Completely free', 'No Play Store needed', 'Updates automatically',
    'Choose your phone', 'iphoneInstallCardHtml()', 'androidChromeInstallCardHtml()',
    'androidAppHtml()', 'Your account stays the same everywhere'])
    assert.ok(guide.includes(x), x);
  assert.ok(!guide.includes('install-guide install-guide-compact" open'), 'closed by default');
  for (const hinglish of ['aaye to', 'Home screen par', 'khulega', '(ya <b>Add'])
    assert.ok(!guide.includes(hinglish), hinglish);
  for (const x of ['.auth-wrap>.install-guide-compact[open]{flex:1 1 auto;min-height:0;max-height:none;overflow-y:auto;',
    '.auth-wrap:has(>.install-guide-compact[open]) .auth-warning{display:none}',
    'body.auth-keyboard .auth-warning,body.auth-keyboard .auth-wrap>.install-guide{display:none}',
    '.install-auth-body .install-platform-card{', '.install-warning-guide{'])
    assert.ok(css.includes(x), x);
  assert.ok(app.includes("const authInstallBtn = document.getElementById('install-app');"));
});
