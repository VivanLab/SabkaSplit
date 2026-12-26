import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSplits, computeBalances, minimizeSettlements, suggestCategory, CATEGORIES } from '../src/money.js';

const sum = (rows) => rows.reduce((s, r) => s + r.amount_paise, 0);

test('equal split: remainder paise deterministic, sum exact', () => {
  const rows = computeSplits(10000, 'equal', [{ member_id: 'a' }, { member_id: 'b' }, { member_id: 'c' }]);
  assert.deepEqual(rows.map((r) => r.amount_paise), [3334, 3333, 3333]);
  assert.equal(sum(rows), 10000);
  const rows2 = computeSplits(101, 'equal', [{ member_id: 'a' }, { member_id: 'b' }]);
  assert.deepEqual(rows2.map((r) => r.amount_paise), [51, 50]);
});

test('shares split 1x/2x/1x with rounding', () => {
  const rows = computeSplits(90000, 'shares', [
    { member_id: 'a', shares: 2 }, { member_id: 'b', shares: 1 },
    { member_id: 'c', shares: 1 }, { member_id: 'd', shares: 1 }]);
  // 900/5=180 per share -> a=360, others 180
  assert.deepEqual(rows.map((r) => r.amount_paise), [36000, 18000, 18000, 18000]);
  const odd = computeSplits(10001, 'shares', [
    { member_id: 'a', shares: 1 }, { member_id: 'b', shares: 1 }, { member_id: 'c', shares: 1 }]);
  assert.equal(sum(odd), 10001);
  assert.deepEqual(odd.map((r) => r.amount_paise), [3334, 3334, 3333]); // largest-remainder, order tie-break
});

test('shares stepper 3x/1x/1x (Splitser screenshot) and 0x excluded', () => {
  const rows = computeSplits(100000, 'shares', [
    { member_id: 'ashish', shares: 3 }, { member_id: 'dr', shares: 1 },
    { member_id: 'rajat', shares: 1 }]);
  assert.deepEqual(rows.map((r) => r.amount_paise), [60000, 20000, 20000]); // ₹600/200/200 of ₹1,000
  assert.equal(sum(rows), 100000);
  const withZero = computeSplits(100000, 'shares', [
    { member_id: 'ashish', shares: 3 }, { member_id: 'dr', shares: 1 },
    { member_id: 'rajat', shares: 0 }]);
  assert.deepEqual(withZero.map((r) => r.member_id), ['ashish', 'dr']); // 0x = excluded
  assert.deepEqual(withZero.map((r) => r.amount_paise), [75000, 25000]);
});

test('exact split must sum to amount', () => {
  const rows = computeSplits(50000, 'exact', [
    { member_id: 'a', exact_paise: 30000 }, { member_id: 'b', exact_paise: 20000 }]);
  assert.equal(sum(rows), 50000);
  assert.throws(() => computeSplits(50000, 'exact', [
    { member_id: 'a', exact_paise: 30000 }, { member_id: 'b', exact_paise: 10000 }]), /add up to/);
});

test('percent split sums to 100 and paise exact', () => {
  const rows = computeSplits(99999, 'percent', [
    { member_id: 'a', percent: 50 }, { member_id: 'b', percent: 30 }, { member_id: 'c', percent: 20 }]);
  assert.equal(sum(rows), 99999);
  assert.throws(() => computeSplits(10000, 'percent', [
    { member_id: 'a', percent: 60 }, { member_id: 'b', percent: 30 }]), /100/);
});

test('MA-List-like 2-member reconciliation (Splitser screenshot figures)', () => {
  // Dr Ashish paid ₹24,730 total; Manoj paid ₹93,860; total ₹118,590.
  // Entries modelled after the screenshot audit: signed result was Ashish −₹77,880.
  const entries = [
    { type: 'expense', amount_paise: 50000, payer_id: 'ashish', splits: [{ member_id: 'ashish', amount_paise: 25000 }, { member_id: 'manoj', amount_paise: 25000 }] },
    { type: 'expense', amount_paise: 463000, payer_id: 'ashish', splits: [{ member_id: 'manoj', amount_paise: 463000 }] },
    { type: 'expense', amount_paise: 500000, payer_id: 'ashish', splits: [{ member_id: 'ashish', amount_paise: 250000 }, { member_id: 'manoj', amount_paise: 250000 }] },
    { type: 'expense', amount_paise: 260000, payer_id: 'ashish', splits: [{ member_id: 'manoj', amount_paise: 260000 }] },
    { type: 'expense', amount_paise: 1200000, payer_id: 'ashish', splits: [{ member_id: 'ashish', amount_paise: 600000 }, { member_id: 'manoj', amount_paise: 600000 }] },
    { type: 'expense', amount_paise: 2500000, payer_id: 'manoj', splits: [{ member_id: 'ashish', amount_paise: 2500000 }] },
    { type: 'expense', amount_paise: 6886000, payer_id: 'manoj', splits: [{ member_id: 'ashish', amount_paise: 6886000 }] },
  ];
  const balances = computeBalances(['ashish', 'manoj'], entries, []);
  assert.equal(balances.find((b) => b.member_id === 'ashish').net_paise, -7788000); // −₹77,880
  assert.equal(balances.find((b) => b.member_id === 'manoj').net_paise, 7788000);
  const payments = minimizeSettlements(balances);
  assert.deepEqual(payments, [{ from_id: 'ashish', to_id: 'manoj', amount_paise: 7788000 }]);
});

test('4-member trip: balances zero-sum, settlement minimized and settles fully', () => {
  const members = ['aarav', 'meera', 'kabir', 'sana'];
  const mk = (payer, amt, parts) => ({
    type: 'expense', amount_paise: amt, payer_id: payer,
    splits: computeSplits(amt, 'equal', parts.map((id) => ({ member_id: id }))),
  });
  const entries = [
    mk('aarav', 800000, members),          // hotel ₹8,000
    mk('meera', 240000, members),          // khana ₹2,400
    mk('kabir', 360000, ['kabir', 'sana', 'aarav']), // petrol ₹3,600 (3 log)
    { type: 'transfer', amount_paise: 50000, payer_id: 'sana', splits: [{ member_id: 'aarav', amount_paise: 50000 }] },
    { type: 'income', amount_paise: 40000, payer_id: 'meera', splits: computeSplits(40000, 'equal', members.map((id) => ({ member_id: id }))) },
  ];
  const balances = computeBalances(members, entries, []);
  assert.equal(balances.reduce((s, b) => s + b.net_paise, 0), 0, 'zero-sum');
  const payments = minimizeSettlements(balances);
  assert.ok(payments.length <= 3, `at most n-1 payments, got ${payments.length}`);
  // Apply payments as confirmed settlements -> sab barabar
  const after = computeBalances(members, entries,
    payments.map((p) => ({ ...p, status: 'confirmed' })));
  assert.ok(after.every((b) => b.net_paise === 0), JSON.stringify(after));
  // Unconfirmed (paid) settlement balance nahi badalta
  const pending = computeBalances(members, entries,
    payments.map((p) => ({ ...p, status: 'paid' })));
  assert.deepEqual(pending, balances);
});

test('category suggestion avoids Other for common words', () => {
  assert.equal(suggestCategory('Petrol pump'), 'fuel');
  assert.equal(suggestCategory('Hotel Manali'), 'stay');
  assert.equal(suggestCategory('Dinner dhaba'), 'khana');
  assert.equal(suggestCategory('Small blanket'), 'shopping');
  assert.equal(suggestCategory('Fire Works'), 'fun');
  assert.equal(suggestCategory('Kirana rashan sabzi'), 'groceries');
  assert.equal(suggestCategory('Train ticket'), 'travel');
  assert.equal(suggestCategory('Ghar kiraya'), 'rent');
  assert.equal(suggestCategory('Bijli bill'), 'bills');
  assert.equal(suggestCategory('School fees'), 'education');
  assert.equal(suggestCategory('Birthday gift'), 'gifts');
  assert.equal(suggestCategory('Office printing'), 'work');
  assert.equal(suggestCategory('Late fee penalty'), 'fees');
  assert.equal(suggestCategory('Dawai pharmacy'), 'health');
  assert.equal(suggestCategory('Plumber repair'), 'ghar');
  assert.equal(suggestCategory('Kuch bhi xyz'), 'other');
  assert.deepEqual(CATEGORIES.map((c) => c.key),
    ['khana','groceries','travel','fuel','stay','shopping','ghar','rent','bills','health','education','fun','gifts','work','fees','other'],
    'old khana/ghar keys preserved, new categories added');
});
