// Large-file split guard: app/style/worker stay in small modules, loaded
// in the exact original order, so deploy uploads stay in small chunks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { APP_FILES, APP_LOAD_FILES, STYLE_FILES, WORKER_FILES } from './source-bundle.js';

const size = (path) => statSync(new URL(path, import.meta.url)).size;
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('split files 60KB se chhoti, cache-safe loader/import', () => {
    for (const f of [...APP_LOAD_FILES,...STYLE_FILES]) assert.ok(size(`../public/${f}`) < 60000, f);
  for (const f of WORKER_FILES) assert.ok(size(`../src/${f}`) < 60000, f);
});

test('split files: cache-safe loader/import order, boot sirf app-boot me', () => {
  const index = read('../public/index.html');
  const sw = read('../public/sw.js');
  const loader = read('../public/app.js');
  const style = read('../public/style.css');
  assert.ok(index.includes('/style.css?v=') && index.includes('/app.js?v='));
  let last = -1;
  for (const f of STYLE_FILES.slice(1)) {
    const at = style.indexOf(`/${f}?v=`);
    assert.ok(at > last, `css import order ${f}`);
    assert.ok(sw.includes(`/${f}?v=`), `sw shell ${f}`);
    last = at;
  }
  last = -1;
  for (const f of APP_LOAD_FILES) {
    const at = loader.indexOf(`'${f}'`);
    assert.ok(at > last, `loader order ${f}`);
    assert.ok(sw.includes(`/${f}?v=`), `sw shell ${f}`);
    last = at;
  }
  for (const f of APP_FILES.slice(0, -1)) {
    assert.ok(!read(`../public/${f}`).includes('\nboot();'), `${f} boot nahi karega`);
  }
  assert.ok(read('../public/app-boot.js').includes('\nboot();'));
});

test('split files: deploy script src ke saare worker modules uthata hai', () => {
  const deploy = read('../scripts/deploy-api.py');
  assert.ok(deploy.includes('os.listdir(os.path.join(ROOT, "src"))'));
  assert.ok(deploy.includes('n.endswith(".js")'));
  const worker = read('../src/worker.js');
  for (const f of ['routes-auth.js', 'routes-account.js', 'routes-social.js',
    'routes-cashbook.js', 'routes-lists.js']) {
    assert.ok(worker.includes(`from './${f}'`), `worker imports ${f}`);
  }
});
