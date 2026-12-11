import assert from 'node:assert/strict';
import test from 'node:test';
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
  assert.deepEqual(await ai.selectScience([story], signal), [0]);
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
  await assert.rejects(ai.selectScience([story], signal), { code: 'AI_QUOTA_EXHAUSTED' });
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
    assert.ok(segments[0].text.length <= 2200);
    return success({ title, texts: segments.map(({ id, text }: { id: number; text: string }) =>
      ({ id, text: text.includes('12') ? 'তাঁরা ১২টি গ্রহ দেখেছেন।' : 'গবেষকেরা দূরত্ব মেপেছেন।' })) });
  });
  const href = 'https://www.sciencealert.com/';
  const result = await ai.translateArticle('Evidence of ice', [{ type: 'paragraph', content: [
    { text: source, href, marks: ['bold'] },
  ] }], signal);
  assert.equal(calls, 2);
  assert.equal(result.title, title);
  assert.deepEqual(result.translation, ['গবেষকেরা দূরত্ব মেপেছেন। তাঁরা ১২টি গ্রহ দেখেছেন।']);
  assert.deepEqual(result.body, [{ type: 'paragraph', content: [{ text: result.translation[0], href, marks: ['bold'] }] }]);
});
