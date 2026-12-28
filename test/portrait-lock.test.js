import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('portrait lock manifest + counter-rotate shell + fixed inside + version',()=>{
 const m=JSON.parse(read('public/manifest.webmanifest'));assert.equal(m.orientation,'portrait');
 const css=read('public/style.css'),app=read('public/app.js');
 assert.match(css,/orientation:landscape.*max-height:600px.*pointer:coarse/s);
 assert.match(css,/data-device-angle="90"\]\{--counter-rotate:-90deg\}/);
 assert.match(css,/data-device-angle="270"\]\{--counter-rotate:90deg\}/);
 assert.match(css,/width:100dvh;height:100dvw/);
 assert.match(css,/rotate\(var\(--counter-rotate,-90deg\)\)/);
 assert.match(css,/\.addbar\{left:0;right:0;width:100%/);
 assert.match(css,/\.sheet,\.category-picker\{left:0;right:0;width:100%/);
 assert.match(css,/\.calcbar\{left:0;right:0;width:100%/);
 assert.doesNotMatch(css,/\.scanfab/);
 assert.match(app,/screen\.orientation\.lock\('portrait'\)/);
 assert.match(app,/dataset\.deviceAngle/);
 assert.match(app,/VERSION = 'tk-v1\.12\.23'/);
 const twa=JSON.parse(read('android/twa-manifest.json'));assert.equal(twa.orientation,'portrait');
});
