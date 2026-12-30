import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const pngSize = (p) => {
  const b = readFileSync(new URL('../' + p, import.meta.url));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

test('SabkaSplit icon set sizes + near-white manifest, orange icon unchanged', () => {
  assert.deepEqual(pngSize('public/icon-192.png'), [192, 192]);
  assert.deepEqual(pngSize('public/icon-512.png'), [512, 512]);
  assert.deepEqual(pngSize('public/icon-maskable-512.png'), [512, 512]);
  assert.deepEqual(pngSize('public/apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(pngSize('public/favicon-32.png'), [32, 32]);
  assert.ok(statSync(new URL('../assets/sabkasplit-icon-source.jpg', import.meta.url)).size > 50000);
  const m = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(m.name, 'SabkaSplit');
  assert.equal(m.theme_color, '#F6F9FD');
  assert.equal(m.background_color, '#F6F9FD');
  assert.ok(read('public/index.html').includes('<meta name="theme-color" content="#F6F9FD">'));
  assert.ok(read('public/icon.svg').includes('#fd7a2e'));
});

test('zoom-open splash: cold only, reduced motion, non-blocking', () => {
  const index = read('public/index.html');
  assert.ok(index.includes('id="splash"'));
  assert.ok(index.includes('@keyframes splash-zoom'));
  assert.ok(index.includes('scale(.55)') && index.includes('scale(1.45)'));
  assert.ok(index.includes('pointer-events:none'));
  assert.ok(index.includes('prefers-reduced-motion:reduce'));
  assert.ok(index.includes("sessionStorage.getItem('tk-splash-shown')"));
  assert.ok(index.includes('Split bills, not friendships.'));
  assert.ok(index.includes('ss-v1.12.52'));
});

test('android label/icon config is SabkaSplit, package unchanged', () => {
  const twa = JSON.parse(read('android/twa-manifest.json'));
  assert.equal(twa.name, 'SabkaSplit');
  assert.equal(twa.launcherName, 'SabkaSplit');
  assert.equal(twa.packageId, 'com.travelkhata.app');
  assert.equal(twa.themeColor, '#FD7A2E');
  const build = read('android/manual/build-manual.sh');
  assert.ok(build.includes('<string name="appName">SabkaSplit</string>'));
  assert.ok(build.includes('out/SabkaSplit.apk') && build.includes('out/SabkaSplit.aab'));
  assert.deepEqual(pngSize('android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'), [192, 192]);
  assert.deepEqual(pngSize('android/store_icon.png'), [512, 512]);
});
