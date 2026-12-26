// SabkaSplit display-name helpers. Titles (Dr/Mr/Shri...) are part of a
// person's full display name, but they are never that person's first name.
// Browser (window.TKNames) and Node tests dono me chalta hai.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TKNames = api;
  return api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  'use strict';

  const TITLES = new Set([
    'dr', 'doctor', 'mr', 'mister', 'mrs', 'ms', 'miss', 'master',
    'shri', 'shree', 'sri', 'smt', 'shrimati', 'km', 'kumari',
    'prof', 'professor', 'er', 'engineer', 'adv', 'advocate',
    'ca', 'pt', 'pandit', 'rev', 'reverend', 'fr', 'father',
    'swami', 'sant', 'mahant', 'acharya',
  ]);

  const wordsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean);
  const titleKey = (word) => String(word || '').toLowerCase().replace(/[^a-z]/g, '');

  // Extra spaces saaf karke poora display name, title samet.
  function fullName(name) {
    return wordsOf(name).join(' ');
  }

  // Home greeting me hamesha poora naam: "Dr Ashish" -> "Dr Ashish",
  // sirf "Dr" kabhi nahi. Naam khali ho to caller apna fallback de sakta hai.
  function greetingName(name) {
    return fullName(name);
  }

  // Short references ke liye asal pehla naam, titles chhodkar:
  // "Dr Ashish Chaudhary" -> "Ashish", "Mr Rajat Chaudhary" -> "Rajat".
  // Sirf title hi naam ho to wahi laut-ta hai, khali kabhi nahi.
  function displayFirstName(name) {
    const words = wordsOf(name);
    if (!words.length) return '';
    const first = words.find((word) => !TITLES.has(titleKey(word)));
    return first || words[0];
  }

  // Avatar initials bhi title se nahi bante:
  // "Dr Ashish Chaudhary" -> "AC", "Dr Ashish" -> "A".
  function initials(name) {
    const words = wordsOf(name);
    const named = words.filter((word) => !TITLES.has(titleKey(word)));
    const source = named.length ? named : words;
    return source.slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';
  }

  // Lamba greeting naam chhote font me, taaki amount ko dabaye bina
  // do line tak saaf wrap ho sake.
  function greetingClass(name) {
    const length = greetingName(name).length;
    if (length > 30) return 'hello-name hello-name-xlong';
    if (length > 18) return 'hello-name hello-name-long';
    return 'hello-name';
  }

  return { fullName, greetingName, displayFirstName, initials, greetingClass, TITLES };
});
