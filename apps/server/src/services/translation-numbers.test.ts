import assert from 'node:assert/strict';
import test from 'node:test';
import { assertTranslationNumbers } from './translation-numbers.js';

test('preserves complete values in Bengali or English digits, including thousands and decimals', () => {
  assert.doesNotThrow(() => assertTranslationNumbers('3,300 feet in 1967, 1.25 inches', '১৯৬৭ সালে ৩,৩০০ ফুট, ১.২৫ ইঞ্চি'));
  assert.doesNotThrow(() => assertTranslationNumbers('3,300 feet', '3300 ফুট'));
});

test('rejects dropped zeroes, omitted values, rounded values and spelling numerals out', () => {
  for (const translated of ['৩,৩ ফুট', '৩৩০ ফুট', 'প্রায় তিন হাজার ফুট', '৩,০০০ ফুট']) {
    assert.throws(() => assertTranslationNumbers('3,300 feet', translated), /source numeral/);
  }
  assert.throws(() => assertTranslationNumbers('1.25 inches', '১.২ ইঞ্চি'), /source numeral/);
});

test('retains repeated occurrences and leaves text without numerals unrestricted', () => {
  assert.throws(() => assertTranslationNumbers('2008 and 2008', '২০০৮'), /source numeral/);
  assert.doesNotThrow(() => assertTranslationNumbers('2008 and 2008', '২০০৮ এবং ২০০৮'));
  assert.doesNotThrow(() => assertTranslationNumbers('two samples', 'দুটি নমুনা'));
});

test('allows natural Bangla reordering across adjacent markup segments', () => {
  const source = ['The genus was formalized ', 'in 1967.'];
  const translated = ['১৯৬৭ সালে এই ', 'গোত্রের আনুষ্ঠানিক স্বীকৃতি মেলে।'];
  assert.doesNotThrow(() => assertTranslationNumbers(source.join(' '), translated.join(' ')));
});

test('rejects invented numbers', () => {
  assert.throws(() => assertTranslationNumbers('2008', '২০০৮ ও ২০০৯'), /added/);
});
