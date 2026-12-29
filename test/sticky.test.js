import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

test('sticky: har screen ka header wrapper hai', () => {
  for (const cls of ['home-sticky', 'list-sticky', 'friends-sticky', 'activity-sticky', 'account-sticky'])
    assert.ok(app.includes(`stickyhead ${cls}`), cls);
});
test('sticky: list me Settle/Balances header ke andar, entries bahar', () => {
  const i = app.indexOf('list-sticky'), j = app.indexOf('id="settle-btn"'), k = app.lastIndexOf('${inner}`;');
  assert.ok(i < j && j < k);
  assert.ok(app.indexOf('id="balances-btn"') < k);
  assert.ok(app.indexOf("refreshButtonHtml('refresh-right')", i) < k);
});
test('sticky: friends search bar header ke andar, note bahar', () => {
  const i = app.indexOf('friends-sticky'), j = app.indexOf('id="friend-q"'), k = app.indexOf('friend-search-note');
  assert.ok(i < j && j < k);
  assert.ok(app.indexOf('id="friend-search-btn"') < k);
  assert.ok(app.includes('Safe Chat'));
});
test('sticky: css position/top/safe-area/z-index sheets-footer ke neeche', () => {
  assert.ok(css.includes('.stickyhead{position:sticky;top:0;z-index:30'));
  assert.ok(css.includes('html,body{overflow-x:clip}'));
  assert.ok(css.includes('overscroll-behavior:none'));
  assert.ok(css.includes('.bottombar.floating-nav{position:fixed;bottom:calc(10px + env(safe-area-inset-bottom))}'));
  assert.ok(css.includes('env(safe-area-inset-top)'));
  assert.ok(css.includes('backdrop-filter:blur(14px)'));
  assert.ok(css.includes('.list-sticky .menu{top:calc(100% + 4px)'));
});
test('sticky: version ss-v1.12.41', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.41'"));
});
test('sticky shell: page band, sirf beech ka content scroll', () => {
  assert.ok(css.includes('html,body{height:100%;overflow:hidden}'));
  assert.ok(css.includes('body:not(.auth-mode) #app>.wrap{height:100vh;height:100dvh;overflow-y:auto'));
  assert.ok(css.includes('padding-bottom:calc(118px + env(safe-area-inset-bottom))'));
  assert.ok(css.includes('.stickyhead{position:sticky;top:-1px;z-index:30}'));
  assert.ok(css.includes('body:not(.auth-mode) #app>.wrap{padding-top:0}'));
  assert.ok(css.includes('.stickyhead{top:0;margin-top:0;background:var(--bg);'));
  assert.ok(app.includes('function appScrollY()'));
  assert.ok(!app.includes('window.scrollY'));
});

test('chat shell: header flush fixed, sirf messages scroll, composer/footer safe', () => {
  assert.ok(css.includes('body.chat-mode #app>.wrap{height:var(--chat-vh,100dvh);overflow:hidden;display:flex;flex-direction:column;'));
  assert.ok(css.includes('body.chat-mode .chat-sticky{position:relative;top:0;flex:none;z-index:35;margin:0 -14px;'));
  assert.ok(css.includes('body.chat-mode .chat-messages{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:clip;'));
  assert.ok(css.includes('body.chat-mode .chat-composer{position:static;left:auto;transform:none;width:auto;flex:none;margin-top:8px}'));
  assert.ok(css.includes('body.chat-keyboard #app>.wrap{padding-bottom:0}'));
  assert.ok(app.includes("setProperty('--chat-top'"));
  assert.ok(app.includes('box.scrollTop = box.scrollHeight'));
  assert.ok(!app.includes('scrollAppTo(document.body.scrollHeight)'));
});

test('chat keyboard: footer bottom par hidden, composer keyboard ke upar', () => {
  assert.ok(app.includes('let chatComposerFocused = false'));
  assert.ok(app.includes('chatFullViewportHeight'));
  assert.ok(app.includes("window.matchMedia?.('(pointer: coarse)').matches"));
  assert.ok(app.includes("kb > 80 || touchKeyboard"));
  assert.ok(app.includes('chatComposerFocused = true'));
  assert.ok(css.includes('body.chat-keyboard .bottombar.floating-nav{display:none!important;visibility:hidden;pointer-events:none}'));
  assert.ok(css.includes('body.chat-keyboard #app>.wrap{padding-bottom:0}'));
  assert.ok(css.includes('body.chat-mode .chat-composer{position:static;left:auto;transform:none;width:auto;flex:none;margin-top:8px}'));
});
