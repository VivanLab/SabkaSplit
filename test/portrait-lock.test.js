import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('portrait lock manifest + browser fallback + version',()=>{
 const m=JSON.parse(read('public/manifest.webmanifest'));assert.equal(m.orientation,'portrait');
 const css=read('public/style.css'),app=read('public/app.js');
 assert.match(css,/orientation:landscape.*max-height:600px.*pointer:coarse/s);
 assert.match(css,/#app\{width:min\(480px,100dvh\)/);
 assert.match(css,/\.bottombar\.floating-nav\{left:50%/);
 assert.match(app,/screen\.orientation\.lock\('portrait'\)/);
 assert.match(app,/VERSION = 'tk-v1\.12\.22'/);
 const twa=JSON.parse(read('android/twa-manifest.json'));assert.equal(twa.orientation,'portrait');
});
