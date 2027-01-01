import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app = readAppSource();
const css = readStyleSource();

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
test('sticky: version ss-v1.12.73', () => {
  assert.ok(app.includes("VERSION = 'ss-v1.12.73'"));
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
  assert.ok(css.includes('height:var(--chat-vv-height,100dvh);overflow:hidden;display:flex;flex-direction:column;padding:0 14px}'));
  assert.ok(css.includes('body.chat-mode .chat-sticky{position:relative;top:0;flex:none;z-index:35;margin:0 -14px;'));
  assert.ok(css.includes('body.chat-mode .chat-messages{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:clip;'));
  assert.ok(css.includes('body.chat-mode .chat-composer{position:static;left:auto;transform:none;width:auto;flex:none;margin-top:8px}'));
  assert.ok(css.includes('body.chat-mode .bottombar.floating-nav{display:none!important}'));
  assert.ok(css.includes('top:var(--chat-vv-top,0px)'));
  assert.ok(app.includes('box.scrollTop = box.scrollHeight'));
  assert.ok(!app.includes('scrollAppTo(document.body.scrollHeight)'));
});

test('chat keyboard: shell visible viewport se align, header top par rehta hai', () => {
  assert.ok(css.includes('body.chat-mode .bottombar.floating-nav{display:none!important}'));
  assert.ok(css.includes('body.chat-mode #app>.wrap{position:fixed;left:0;right:0;top:var(--chat-vv-top,0px);'));
  assert.ok(app.includes("setProperty('--chat-vv-top'") && app.includes("setProperty('--chat-vv-height'"));
  assert.ok(app.includes('vv.offsetTop') && app.includes('vv.height > 200'));
  assert.ok(css.includes('body.chat-mode .chat-composer{position:static;left:auto;transform:none;width:auto;flex:none;margin-top:8px}'));
  // Keyboard open: safe-area dobara nahi, accessory bar ke upar gap nahi.
  assert.ok(css.includes('body.chat-mode.chat-keyboard .chat-composer{margin-bottom:0}'));
  assert.ok(css.includes('body.chat-mode .chat-composer{margin-bottom:calc(8px + env(safe-area-inset-bottom))}'));
});

test('chat keyboard: ek tap pura keyboard, aadha overlap nahi', () => {
  const bind = app.slice(app.indexOf('function bindChatComposer()'), app.indexOf('function updateChatBadgesDom()'));
  assert.ok(!bind.includes("addEventListener('touchstart'"), 'touch par layout shift nahi');
  assert.ok(!bind.includes("addEventListener('pointerdown'"), 'pointer par layout shift nahi');
  assert.ok(bind.includes('requestAnimationFrame(syncChatViewport)'));
  assert.ok(bind.includes("classList.remove('chat-keyboard')"), 'blur par keyboard class saaf');
  assert.ok(app.includes("document.activeElement.blur()"), 'chat chhodne par accessory bar saaf');
});
