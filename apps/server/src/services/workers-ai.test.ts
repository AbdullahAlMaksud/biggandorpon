import assert from 'node:assert/strict';
import test from 'node:test';
import { checkTranslation, finishSentences, type Segment } from './translation-editor.js';
import { createWorkersAI } from './workers-ai.service.js';

const env = { CLOUDFLARE_ACCOUNT_ID: '0'.repeat(32), CLOUDFLARE_API_TOKEN: 'test-token', AI_REQUEST_INTERVAL_MS: 0 };
const signal = new AbortController().signal;
const story = { title: 'New evidence', snippet: 'Research results', date: '2026-12-10' };
const success = (response: unknown) => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(response) } }],
});

test('sends the schema and credentials to the account-scoped Workers AI endpoint', async () => {
  const ai = createWorkersAI(env, async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID + '/ai/v1/chat/completions');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer test-token');
    const payload = JSON.parse(String(options?.body));
    assert.equal(payload.response_format.type, 'json_schema');
    assert.equal(payload.model, '@cf/google/gemma-4-26b-a4b-it');
    assert.deepEqual(payload.response_format.json_schema.schema.required, ['ids']);
    assert.equal(JSON.parse(payload.messages[1].content)[0].id, 0);
    return success({ ids: [0] });
  });
  assert.deepEqual(await ai.selectArticles('science', [story], signal), [0]);
});

test('filters other sections without applying science criteria', async () => {
  const ai = createWorkersAI(env, async (_url, options) => {
    const { messages } = JSON.parse(String(options?.body));
    assert.match(messages[0].content, /sports category/);
    assert.doesNotMatch(messages[0].content, /science news/);
    return success({ ids: [0] });
  });
  assert.deepEqual(await ai.selectArticles('sports', [story], signal), [0]);
});

test('retries untranslated prose while keeping English proper names', async () => {
  const source = 'The researchers studied planets for several years before publishing the final results.';
  const title = 'নতুন এক গবেষণায় দূরের গ্রহে বরফের উপস্থিতির প্রমাণ পেলেন বিজ্ঞানীরা';
  const translated = 'গবেষকেরা চূড়ান্ত ফল প্রকাশের আগে কয়েক বছর ধরে গ্রহগুলো পর্যবেক্ষণ করেন।';
  let calls = 0;
  const ai = createWorkersAI(env, async (_url, options) => {
    const { messages } = JSON.parse(String(options?.body));
    if (++calls === 2) {
      assert.match(messages[0].content, /Translate the English prose in segment 0/);
      assert.deepEqual(JSON.parse(messages[1].content).segments.map((item: Segment) => item.id), [0]);
      return success({ title, texts: [{ id: 0, text: translated }] });
    }
    return success({ title, texts: [{ id: 0, text: source }, { id: 1, text: 'NASA' }] });
  });
  const result = await ai.translateArticle('New results', [
    { type: 'paragraph', content: [{ text: source, marks: [] }] },
    { type: 'paragraph', content: [{ text: 'NASA', marks: [] }] },
  ], signal);
  assert.equal(calls, 2);
  assert.deepEqual(result.translation, [translated, 'NASA']);
});

test('accepts serialized JSON groups', async () => {
  const ai = createWorkersAI(env, async () => success({ groups: [[1, 0]] }));
  assert.deepEqual(await ai.group([story, story], signal), [[1, 0]]);
});

test('stops immediately when Cloudflare reports exhausted daily quota', async () => {
  let calls = 0;
  const ai = createWorkersAI(env, async () => {
    calls++;
    return Response.json({ success: false, errors: [{ code: 3036 }] }, { status: 429 });
  });
  await assert.rejects(ai.selectArticles('science', [story], signal), { code: 'AI_QUOTA_EXHAUSTED' });
  assert.equal(calls, 1);
});

test('assembles a long translated paragraph without losing its link, headline or numerals', async () => {
  const title = 'নতুন এক গবেষণায় দূরের গ্রহে বরফের উপস্থিতির প্রমাণ পেলেন বিজ্ঞানীরা';
  const source = 'The researchers measured the distance. '.repeat(65) + 'They observed 12 planets.';
  let calls = 0;
  const ai = createWorkersAI(env, async (_url, options) => {
    const { messages } = JSON.parse(String(options?.body));
    const { segments, existingHeadline } = JSON.parse(messages[1].content);
    assert.equal(existingHeadline, calls++ ? title : undefined);
    assert.ok(segments[0].text.length <= 1800);
    return success({ title, texts: segments.map(({ id, text }: { id: number; text: string }) =>
      ({ id, text: text.replaceAll('The researchers measured the distance.', 'গবেষকেরা দূরত্ব মেপেছেন।').replace('They observed 12 planets.', 'তাঁরা ১২টি গ্রহ দেখেছেন।') })) });
  });
  const href = 'https://www.sciencealert.com/';
  const result = await ai.translateArticle('Evidence of ice', [{ type: 'paragraph', content: [
    { text: source, href, marks: ['bold'] },
  ] }], signal);
  assert.equal(calls, 2);
  assert.equal(result.title, title);
  assert.deepEqual(result.translation, ['গবেষকেরা দূরত্ব মেপেছেন। '.repeat(65) + 'তাঁরা ১২টি গ্রহ দেখেছেন।']);
  assert.deepEqual(result.body, [{ type: 'paragraph', content: [{ text: result.translation[0], href, marks: ['bold'] }] }]);
});


const headline = 'নতুন এক গবেষণায় দূরের গ্রহে বরফের উপস্থিতির প্রমাণ পেলেন বিজ্ঞানীরা';
function paragraph(text: string, id = 0): Segment {
  return { text, id, field: 'text', group: id, linked: false, runIndex: id };
}

test('blocks partial translations, injected output and incomplete batches', () => {
  const chunk = [paragraph('The result is uncertain. The scientists will investigate further. '.repeat(4))];
  for (const answer of ['More research is needed.', 'ফল অনিশ্চিত। More research is needed.', 'গবেষকেরা আরও পরীক্ষা করবেন।', '<script>ফল অনিশ্চিত</script>', '…']) {
    assert.throws(() => checkTranslation(chunk, [{ id: 0, text: answer }]));
  }
  assert.throws(() => checkTranslation(chunk, []), /exactly once/);
  assert.throws(() => checkTranslation(chunk, [{ id: 0, text: 'ফল' }, { id: 0, text: 'ফল' }]), /exactly once/);
});

test('checks numerals per paragraph and blocks repeated link text', () => {
  const left = paragraph('In 2020 there were');
  const right = paragraph('10 observations.', 1);
  const reordered = [{ id: 0, text: '১০টি পর্যবেক্ষণ' }, { id: 1, text: '২০২০ সালে করা হয়।' }];
  assert.throws(() => checkTranslation([left, right], reordered), /numerals/);
  assert.doesNotThrow(() => checkTranslation([left, { ...right, group: 0 }], reordered));
  assert.throws(() => checkTranslation([paragraph('Space agency '), { ...paragraph('NASA', 1), group: 0, linked: true }],
    [{ id: 0, text: 'মহাকাশ সংস্থা নাসা' }, { id: 1, text: 'নাসা' }]), /repeat/);
});

test('translates image text once, leaving code and links untouched', async () => {
  const src = 'https://example.org/photo.jpg';
  const alt = 'Ice on the surface';
  const ai = createWorkersAI(env, async (_url, options) => {
    const { messages } = JSON.parse(String(options?.body));
    const { segments } = JSON.parse(messages[1].content);
    assert.deepEqual(segments.map((s: Segment) => s.field), ['text', 'text', 'alt', 'credit']);
    return success({ title: headline, texts: ['বরফের সন্ধান', 'গ্রহের ছবি', 'পৃষ্ঠে বরফ', 'ছবি NASA'].map((text, id) => ({ text, id })) });
  });
  const result = await ai.translateArticle('Ice', [
    { type: 'heading', level: 2, content: [{ text: 'Finding ice', marks: [], href: src }] },
    { type: 'image', src, alt, caption: [{ text: 'Image of planet', marks: [] }] },
    { type: 'code', text: 'var x = 5' },
  ], signal, [{ src, alt, credit: 'Image by NASA' }]);
  assert.deepEqual(result.coverImages, [{ src, alt: 'পৃষ্ঠে বরফ', credit: 'ছবি NASA' }]);
  assert.equal(result.body[1]?.type === 'image' && result.body[1].alt, 'পৃষ্ঠে বরফ');
  assert.deepEqual(result.translation, ['বরফের সন্ধান', 'গ্রহের ছবি', 'var x = 5']);
  assert.equal(result.body[0]?.type === 'heading' && result.body[0].content[0]?.href, src);
});

test('repairs an invalid headline separately without translating the article again', async () => {
  const requests: string[] = [];
  const lead = 'গবেষকেরা গ্রহটির পৃষ্ঠে বরফের উপস্থিতির প্রমাণ পেয়েছেন।';
  const ai = createWorkersAI(env, async (_url, options) => {
    const { response_format, messages } = JSON.parse(String(options?.body));
    const operation = response_format.json_schema.name;
    requests.push(operation);
    if (operation === 'headline') {
      assert.equal(JSON.parse(messages[1].content).lead, lead);
      return success({ title: headline });
    }
    return success({ title: 'গ্রহে বরফ', texts: [{ id: 0, text: lead }] });
  });
  const result = await ai.translateArticle('Ice on planet', [
    { type: 'paragraph', content: [{ text: 'Researchers found evidence of ice on the surface of the planet.', marks: [] }] },
  ], signal);
  assert.deepEqual(requests, ['translation', 'headline']);
  assert.equal(result.title, headline);
  assert.deepEqual(result.translation, [lead]);
});

test('requests all linked spans of a missing paragraph and retains verified neighbours', async () => {
  const seen: number[][] = [];
  const ai = createWorkersAI(env, async (_url, options) => {
    const { messages } = JSON.parse(String(options?.body));
    const { segments } = JSON.parse(messages[1].content);
    seen.push(segments.map((item: Segment) => item.id));
    if (seen.length === 1) {
      return success({ title: headline, texts: [{ id: 0, text: 'পর্যবেক্ষণ' }, { id: 1, text: 'এটি দেখেছে' }] });
    }
    return success({ title: 'ভুল', texts: [{ id: 1, text: 'এটি দেখেছে' }, { id: 2, text: 'নাসা' }] });
  });
  const result = await ai.translateArticle('Observations', [
    { type: 'heading', level: 2, content: [{ text: 'Observations', marks: [] }] },
    { type: 'paragraph', content: [{ text: 'It was seen by ', marks: [] }, { text: 'NASA', href: 'https://www.nasa.gov/', marks: [] }] },
  ], signal);
  assert.deepEqual(seen, [[0, 1, 2], [1, 2]]);
  assert.equal(result.title, headline);
  assert.deepEqual(result.translation, ['পর্যবেক্ষণ', 'এটি দেখেছে নাসা']);
});

test('catches a country substitution even when the translation is fluent', () => {
  const source = [paragraph('Researchers in Japan published a study.')];
  assert.throws(() => checkTranslation(source, [{ id: 0, text: 'জার্মানির গবেষকেরা গবেষণা প্রকাশ করেছেন।' }]), /জাপান/);
  assert.doesNotThrow(() => checkTranslation(source, [{ id: 0, text: 'জাপানের গবেষকেরা গবেষণা প্রকাশ করেছেন।' }]));
});

test('finishes Bangla sentences at link boundaries without touching decimal points', () => {
  const content = ['গবেষণা শেষ।', 'ফল প্রকাশিত হয়েছে ', 'সাময়িকীতে', '.'].map(text => ({ text, marks: [] }));
  const numbers = ['১', '.', '৫'].map(text => ({ text, marks: [] }));
  finishSentences([{ type: 'paragraph', content }, { type: 'paragraph', content: numbers }]);
  assert.equal(content.map(run => run.text).join(''), 'গবেষণা শেষ। ফল প্রকাশিত হয়েছে সাময়িকীতে।');
  assert.equal(numbers.map(run => run.text).join(''), '১.৫');
});

test('detects repeated words on either side of an inline link', () => {
  const chunk = [paragraph('under '), { ...paragraph('medieval law', 1), group: 0, linked: true }];
  assert.throws(() => checkTranslation(chunk, [
    { id: 0, text: 'একসময় মধ্যযুগীয়' }, { id: 1, text: 'মধ্যযুগীয় আইন' },
  ]), /repeat/);
  assert.throws(() => checkTranslation(chunk, [
    { id: 0, text: 'মধ্য সার্বিয়ার' }, { id: 1, text: 'সার্বিয়া' },
  ]), /repeat/);
  const content = [{ text: 'প্রচলিত আইন', marks: [], href: 'https://example.org/' }, { text: 'অনুযায়ী', marks: [] }];
  finishSentences([{ type: 'paragraph', content }]);
  assert.equal(content.map(run => run.text).join(''), 'প্রচলিত আইন অনুযায়ী');
});
