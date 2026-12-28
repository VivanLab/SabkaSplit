import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

require('../public/calc.js'); // sets globalThis.TKCalc (browser global)
const { evaluateExpression, isExpression, amountToPaise } = globalThis.TKCalc;

test('calculator: jod-ghata-guna-bhag sahi hisaab', () => {
  assert.equal(evaluateExpression('150+155+160').paise, 46500);
  assert.equal(evaluateExpression('100×3').paise, 30000);
  assert.equal(evaluateExpression('100x3').paise, 30000);
  assert.equal(evaluateExpression('696÷3').paise, 23200);
  assert.equal(evaluateExpression('696/3').paise, 23200);
  assert.equal(evaluateExpression('1000-250-50').paise, 70000);
  assert.equal(evaluateExpression('₹1,000 + 500').paise, 150000);
});

test('calculator: ×/÷ pehle, phir +/− (precedence)', () => {
  assert.equal(evaluateExpression('100+50×2').paise, 20000);
  assert.equal(evaluateExpression('100+50*2').paise, 20000);
  assert.equal(evaluateExpression('(100+50)×2').paise, 30000);
  assert.equal(evaluateExpression('200-100÷4').paise, 17500);
});

test('calculator: decimal aur paise rounding', () => {
  assert.equal(evaluateExpression('47.60+16.57+16.57').paise, 8074);
  assert.equal(evaluateExpression('100÷3').paise, 3333); // 33.33
  assert.equal(evaluateExpression('0.1+0.2').paise, 30);
  assert.equal(evaluateExpression('.5+.5').paise, 100);
  assert.equal(evaluateExpression('662.60+16.57+16.57').paise, 69574);
});

test('calculator: galti par saaf error, amount nahi banta', () => {
  assert.equal(evaluateExpression('100÷0').error, 'div-zero');
  assert.equal(evaluateExpression('100/(5-5)').error, 'div-zero');
  assert.equal(evaluateExpression('100-150').error, 'negative');
  assert.equal(evaluateExpression('-50').error, 'negative');
  assert.equal(evaluateExpression('150+').error, 'incomplete');
  assert.equal(evaluateExpression('100+abc').error, 'invalid');
  assert.equal(evaluateExpression('100 200').error, 'invalid');
  assert.equal(evaluateExpression('1.2.3').error, 'invalid');
  assert.equal(evaluateExpression('').error, 'empty');
  assert.equal(evaluateExpression('999999999×999').error, 'too-large');
  for (const bad of ['100÷0', '100-150', '150+', 'abc']) {
    assert.equal(evaluateExpression(bad).ok, false);
    assert.ok(evaluateExpression(bad).message.length > 3);
  }
});

test('calculator: seedha amount expression nahi hai', () => {
  assert.equal(isExpression('696'), false);
  assert.equal(isExpression('696.00'), false);
  assert.equal(isExpression('1,120.50'), false);
  assert.equal(isExpression('150+155'), true);
  assert.equal(isExpression('150+'), true);
  assert.equal(amountToPaise('696.00'), 69600);
  assert.equal(amountToPaise('150+155+160'), 46500);
  assert.equal(amountToPaise('galat'), 0);
  assert.equal(amountToPaise(''), 0);
});

test('calculator UI: toolbar, Done, hint, save-par-hisaab markers', async () => {
  const app = await readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = await readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const index = await readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sw = await readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  // Operator toolbar + Done + live preview hint
  for (const marker of ['calc-bar', 'calc-done', 'calc-preview', 'calc-hint',
    "['+', '−', '×', '÷', '=']", 'data-calc', 'visualViewport',
    'evaluateCalcField', 'pressCalcOp']) {
    assert.ok(app.includes(marker), `app.js me ${marker} hona chahiye`);
  }
  // eval kabhi nahi
  assert.ok(!/\beval\s*\(/.test(app), 'app.js me eval nahi hona chahiye');
  const calc = await readFileSync(new URL('../public/calc.js', import.meta.url), 'utf8');
  assert.ok(!/\beval\s*\(/.test(calc), 'calc.js me eval nahi hona chahiye');
  // Member ₹ field par bhi calculator (data-calc exact input par)
  assert.ok(app.includes('data-field="exact" data-calc'));
  // calc.js app.js se pehle load, SW shell me bhi, version v1.9.1
  assert.ok(index.indexOf('/calc.js') < index.indexOf('/app.js'));
  assert.ok(sw.includes('/calc.js?v=ss-v1.12.29'));
  assert.ok(app.includes("VERSION = 'ss-v1.12.29'"));
  assert.ok(css.includes('.calcbar') && css.includes('.calc-op'));
});
