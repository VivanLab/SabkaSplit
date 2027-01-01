import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { readAppSource, readStyleSource } from './source-bundle.js';
const app=readAppSource();
test('menu close: outside tap capture stops underlying tap',()=>{
 assert.ok(app.includes("document.addEventListener('click'"));
 assert.ok(app.includes('e.stopImmediatePropagation()'));
 assert.ok(app.includes("overflow.contains(e.target)"));
 assert.ok(app.includes("closest?.('#menu-btn, #detail-menu-btn, .friend-menu, [data-friend-menu], .admin-menu, [data-admin-menu]')"));
 assert.ok(app.includes('closeOpenMenus()'));
});
test('menu close: detail menu and Escape/pickers',()=>{
 assert.ok(app.includes("getElementById('detail-menu')"));
 assert.ok(app.includes("e.key !== 'Escape'"));
 assert.ok(app.includes("getElementById('category-filter-picker')"));
 assert.ok(app.includes("getElementById('category-picker')"));
 assert.ok(app.includes("VERSION = 'ss-v1.12.75'"));
});

test('menu popup: friend/admin menu card clip se bahar, bottom par upar khule',()=>{
 const css=readStyleSource();
 assert.ok(css.includes('.friend-card,.admin-card{overflow:visible}'));
 assert.ok(css.includes('.friend-card:has(.friend-menu:not([hidden]))'));
 assert.ok(css.includes('.friend-menu.menu-up,.admin-menu.menu-up{top:auto;bottom:calc(100% + 5px)}'));
 assert.ok(app.includes('function positionMenuPanel(panel, button)'));
 assert.ok(app.includes('positionMenuPanel(panel, b)'));
 assert.ok(app.includes('positionMenuPanel(menu, e.currentTarget)'));
});
