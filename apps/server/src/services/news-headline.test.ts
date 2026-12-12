import assert from 'node:assert/strict';
import test from 'node:test';
import { articlePreviewSchema, newsHeadlineSchema } from '@dorpon/shared';

test('requires 10–20 words in generated headlines, including Bengali whitespace', () => {
  const words = Array<string>(21).fill('বিজ্ঞান');
  assert.equal(newsHeadlineSchema.safeParse(words.slice(0, 9).join(' ')).success, false);
  assert.equal(newsHeadlineSchema.safeParse(words.slice(0, 10).join(' ')).success, true);
  assert.equal(newsHeadlineSchema.safeParse('  ' + words.slice(0, 20).join('\u00a0') + '  ').success, true);
  assert.equal(newsHeadlineSchema.safeParse(words.join(' ')).success, false);
  assert.equal(newsHeadlineSchema.safeParse(Array(10).fill('science').join(' ')).success, false);
});

test('keeps older short headlines readable without applying the generation limit', () => {
  assert.equal(articlePreviewSchema.shape.title.safeParse('বিজ্ঞানের নতুন খবর').success, true);
});
