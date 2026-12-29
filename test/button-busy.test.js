import test from 'node:test';import assert from 'node:assert';import fs from 'node:fs';
const app=fs.readFileSync('public/app.js','utf8');const css=fs.readFileSync('public/style.css','utf8');
test('busy helper disables, spinner, double guard, restore',()=>{assert.match(app,/function setButtonBusy/);assert.match(app,/btn\.dataset\.busy/);assert.match(app,/btn\.disabled = true/);assert.match(app,/aria-busy/);assert.match(app,/class="spinner"/);assert.match(app,/btn\.innerHTML = oldHtml/);assert.match(css,/\.btn-busy/);});
test('member add + username + add-to-list busy',()=>{assert.ok((app.match(/setButtonBusy\(b, 'Adding…'\)/g)||[]).length>=1);assert.match(app,/setButtonBusy\(btn, 'Adding…'\)/);assert.match(app,/others\.forEach/);assert.match(app,/input\.disabled = true/);});
test('friend send accept reject search busy',()=>{for(const x of ['Sending…','Accepting…','Rejecting…','Searching…'])assert.ok(app.includes(x),x);assert.match(app,/siblings\.forEach/);});
test('version local ss-v1.12.39',()=>{assert.ok(app.includes("VERSION = 'ss-v1.12.39'"));});
