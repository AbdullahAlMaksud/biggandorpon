import assert from 'node:assert/strict';
import test from 'node:test';
import { correctArticle } from './repair-archive.js';

test('repairs legacy articles stored before rich body support', () => {
  const source = {
    translation: ['প্রথম অনুচ্ছেদ', 'পুরোনো text'],
    coverImages: [{ src: 'https://example.org/picture.png', alt: 'A cloud', credit: '' }],
  };
  const result = correctArticle(source, {
    id: 'legacy', updatedAt: '2026-01-01T00:00:00.000Z', runs: { 1: 'দ্বিতীয় অনুচ্ছেদ' },
    alt: ['একটি মেঘ'], credit: [],
  });
  assert.deepEqual(result.translation, ['প্রথম অনুচ্ছেদ', 'দ্বিতীয় অনুচ্ছেদ']);
  assert.deepEqual(result.summary, result.translation);
  assert.deepEqual(result.body, []);
  assert.equal(result.coverImages[0]?.alt, 'একটি মেঘ');
  assert.equal(source.coverImages[0]?.alt, 'A cloud');
});
