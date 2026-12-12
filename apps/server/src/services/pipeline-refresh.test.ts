import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Hono } from 'hono';
import type { PipelineJob, PipelineResult } from '@dorpon/shared';
import { PipelineJobModel } from '../models/pipeline-job.model.js';
import { AppError, errorMiddleware } from '../middleware/error.middleware.js';
import { pipelineRoutes } from '../routes/pipeline.route.js';
import { createPipelineRunner } from './pipeline-job.service.js';
import type { withPipelineLease } from './pipeline-lease.service.js';

type RecordJob = Omit<PipelineJob, 'id' | 'startedAt' | 'deadlineAt' | 'nextRunAt'> & {
  _id: string; startedAt: Date; deadlineAt: Date; nextRunAt: Date;
};
const day = 24 * 60 * 60 * 1000;
const result: PipelineResult = {
  scrapedArticles: 0, activeSources: 6, failedSources: [], selectedStories: 0,
  savedArticles: 0, insertedArticles: 0, updatedArticles: 0, unchangedArticles: 0,
  failedStories: 0, excludedArticles: 0, articleIds: [], unavailableSources: [],
};

function harness() {
  let clock = Date.UTC(2026, 10, 30);
  const records: RecordJob[] = [];
  let leased = false;
  let executions = 0;
  let failReads = false;
  let work: () => Promise<void> = async () => undefined;
  function matches(row: RecordJob, filter: Record<string, unknown>) {
    if (filter._id && row._id !== filter._id) return false;
    if (typeof filter.stage === 'string' && row.stage !== filter.stage) return false;
    if (filter.stage && typeof filter.stage === 'object' && '$in' in filter.stage &&
      !(filter.stage.$in as string[]).includes(row.stage)) return false;
    if (filter.startedAt && row.startedAt <= (filter.startedAt as { $gt: Date }).$gt) return false;
    return true;
  }
  const store = {
    findOne(filter: Record<string, unknown> = {}) {
      return { sort() { return this; }, async lean() {
        return structuredClone(records.filter((row) => matches(row, filter)).sort((a, b) => +b.startedAt - +a.startedAt)[0] ?? null);
      } };
    },
    findById(id: string) { return { lean: async () => structuredClone(records.find((row) => row._id === id) ?? null) }; },
    async exists(filter: Record<string, unknown>) {
      if (failReads) throw new Error('Database unavailable');
      return records.some((row) => matches(row, filter)) ? { _id: 'present' } : null;
    },
    async create(input: Partial<RecordJob>) {
      const row = { processed: 0, total: 0, saved: 0, articleIds: [], fallbackUsed: false, ...input } as RecordJob;
      records.push(row);
      return { ...row, toObject: () => structuredClone(row) };
    },
    async updateOne(filter: Record<string, unknown>, update: { $set: Partial<RecordJob> }) {
      const row = records.find((item) => matches(item, filter));
      if (row) Object.assign(row, update.$set);
      return { matchedCount: row ? 1 : 0, modifiedCount: row ? 1 : 0 };
    },
  };
  const lease: typeof withPipelineLease = async <T>(_: number, signal: AbortSignal, run: (signal: AbortSignal) => Promise<T>) => {
    if (leased) throw new AppError(409, 'PIPELINE_RUNNING', 'Already running');
    leased = true;
    try { return await run(signal); } finally { leased = false; }
  };
  function runner() {
    return createPipelineRunner({ PIPELINE_MAX_SECONDS: 600, PIPELINE_COOLDOWN_SECONDS: 300, PIPELINE_LEASE_SECONDS: 300 },
      async () => { executions++; await work(); return result; }, {
        // The test double implements the Mongo operations this runner uses; no database or AI is contacted.
        jobs: store as unknown as typeof PipelineJobModel, lease, now: () => clock,
      });
  }
  function seed(age: number, stage: PipelineJob['stage'] = 'completed', cooldown = 0) {
    records.push({
      _id: '00000000-0000-4000-8000-' + String(records.length + 1).padStart(12, '0'),
      mode: 'latest', fallbackUsed: false, stage, startedAt: new Date(clock - age),
      deadlineAt: new Date(clock - age + 600000), nextRunAt: new Date(clock + cooldown),
      processed: 0, total: 0, saved: 0, articleIds: [], ...(stage === 'completed' ? { result } : {}),
    });
  }
  return { records, runner, seed, executions: () => executions,
    advance: (ms: number) => { clock += ms; }, hold: (task: () => Promise<void>) => { work = task; },
    failReads: () => { failReads = true; } };
}

test('a successful run within 24 hours suppresses automatic AI work, even after a later failure', async () => {
  const h = harness(); h.seed(day - 1); h.seed(60000, 'failed');
  const runner = h.runner();
  assert.equal((await runner.ensureFresh()).reason, 'fresh');
  assert.equal(h.executions(), 0); assert.equal(h.records.length, 2);
  await runner.stop();
});

test('the 24-hour boundary starts a background trending run', async () => {
  const h = harness(); h.seed(day);
  const runner = h.runner(); const refresh = await runner.ensureFresh();
  assert.equal(refresh.started, true); assert.equal(refresh.job?.mode, 'trending');
  await setImmediate();
  assert.equal(h.executions(), 1); assert.equal(h.records.length, 2);
  assert.equal((await runner.status())?.stage, 'completed');
  await runner.stop();
});

test('simultaneous visitors across runner instances create just one job, then reuse its freshness', async () => {
  const h = harness(); let release!: () => void;
  h.hold(() => new Promise<void>((resolve) => { release = resolve; }));
  const runners = [h.runner(), h.runner()];
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => runners[i % 2]!.ensureFresh()));
  assert.equal(responses.filter((value) => value.started).length, 1);
  assert.equal(h.records.length, 1); assert.equal(h.executions(), 1);
  assert.equal(responses.filter((value) => value.reason === 'running').length, 11);
  release(); await setImmediate();
  assert.equal((await runners[1]!.ensureFresh()).reason, 'fresh');
  assert.equal(h.executions(), 1);
  await Promise.all(runners.map((runner) => runner.stop()));
});

test('a failed run retains its cooldown and becomes retryable after the cooldown expires', async () => {
  const h = harness(); h.seed(600000, 'failed', 60000);
  const runner = h.runner();
  assert.equal((await runner.ensureFresh()).reason, 'cooldown'); assert.equal(h.executions(), 0);
  h.advance(60001);
  assert.equal((await runner.ensureFresh()).started, true);
  await setImmediate(); assert.equal(h.executions(), 1);
  await runner.stop();
});

test('database failures do not masquerade as fresh news', async () => {
  const h = harness(); h.failReads(); const runner = h.runner();
  await assert.rejects(runner.ensureFresh(), /Database unavailable/);
  assert.equal(h.records.length, 0); assert.equal(h.executions(), 0);
  await runner.stop();
});

test('the refresh endpoint requires the API secret and GET requests never start work', async () => {
  const h = harness(); h.seed(60000); const runner = h.runner();
  const app = new Hono(); app.onError(errorMiddleware); app.route('/pipeline', pipelineRoutes(runner, 'test-secret'));
  assert.equal((await app.request('/pipeline/refresh', { method: 'POST' })).status, 401);
  assert.equal((await app.request('/pipeline/refresh', { headers: { 'x-api-secret': 'test-secret' } })).status, 404);
  const response = await app.request('/pipeline/refresh', { method: 'POST', headers: { 'x-api-secret': 'test-secret' } });
  assert.equal(response.status, 200); assert.equal((await response.json()).reason, 'fresh');
  assert.equal(h.records.length, 1); assert.equal(h.executions(), 0);
  await runner.stop();
});
