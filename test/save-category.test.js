import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource, readStyleSource, readWorkerSource } from './source-bundle.js';
const app = readAppSource();
const css = readStyleSource();
const worker = readWorkerSource();

test('entry save is a clear Save pill with instant saving state', () => {
  assert.match(app, /class="save-pill" id="sheet-save"[^>]*>Save<\/button>/);
  assert.match(app, /saving = true; setSavingUI\(true\)/);
  assert.match(app, /b\.textContent = on \? 'Saving…' : 'Save'/);
  assert.match(css, /\.save-pill\.saving::before/);
});

test('category unset opens picker on Save and selecting saves immediately', () => {
  assert.match(app, /let categorySelected = !!existing/);
  assert.match(app, /categorySelected = draft\.category !== 'other'/);
  assert.match(app, /<option value="" \$\{categorySelected \? '' : 'selected'\}>Select category<\/option>/);
  assert.match(app, /if \(!categorySelected\) \{ stop\(\); openCategoryPicker\(\); return; \}/);
  assert.match(app, /data-category-choice/);
  assert.match(app, /categoryTouched = true; categorySelected = true;[\s\S]{0,400}close\(\);\s*save\(\);/);
});

test('fast optimistic save uses one stable client_uuid and server dedupe', () => {
  assert.match(app, /saveClientUuid = saveClientUuid \|\| newClientUuid\(\)/);
  assert.match(app, /await queueIt\(saveClientUuid\);\s*if \(isOnline\(\)\) syncPending\(\);/);
  assert.match(app, /body: item\.kind === 'cashbook-delete' \? \{\}/); assert.match(app, /\{ \.\.\.item\.payload, client_uuid: item\.client_uuid \}/);
  assert.match(worker, /SELECT id, list_id, created_by FROM entries WHERE client_uuid = \?/);
  assert.match(worker, /deduped: true/);
});
