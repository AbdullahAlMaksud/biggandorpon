import { randomUUID } from 'node:crypto';
import { pipelineJobSchema } from '@dorpon/shared';
import type { PipelineJob, PipelineProgress, PipelineResult, PipelineMode, PipelineRequest, PipelineRefresh } from '@dorpon/shared';
import type { AppEnv } from '../config/env.js';
import { PipelineJobModel } from '../models/pipeline-job.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { withPipelineLease } from './pipeline-lease.service.js';

type Report = (progress: PipelineProgress) => Promise<void>;
const runningStages: PipelineJob['stage'][] = ['scraping', 'filtering', 'grouping', 'translating'];

export function createPipelineRunner(
  env: Pick<AppEnv, 'PIPELINE_MAX_SECONDS' | 'PIPELINE_COOLDOWN_SECONDS' | 'PIPELINE_LEASE_SECONDS'>,
  execute: (signal: AbortSignal, report: Report, mode: PipelineMode) => Promise<PipelineResult>,
  dependencies: { jobs?: typeof PipelineJobModel; lease?: typeof withPipelineLease; now?: () => number } = {},
) {
  const jobs = dependencies.jobs ?? PipelineJobModel;
  const lease = dependencies.lease ?? withPipelineLease;
  const now = dependencies.now ?? Date.now;
  const shutdown = new AbortController();
  let active: Promise<PipelineResult> | undefined;

  async function status(id?: string): Promise<PipelineJob | null> {
    const job = id
      ? await jobs.findById(id).lean()
      : await jobs.findOne().sort({ startedAt: -1 }).lean();
    if (!job) return null;
    if (runningStages.includes(job.stage) && job.deadlineAt.getTime() < now()) {
      await jobs.updateOne({ _id: job._id, stage: { $in: runningStages } }, {
        $set: { stage: 'timed-out', message: 'রানের সময়সীমা শেষ হয়েছে। তৈরি হওয়া খবরগুলো পড়তে পারবেন।' },
      });
      job.stage = 'timed-out';
      job.message = 'রানের সময়সীমা শেষ হয়েছে। তৈরি হওয়া খবরগুলো পড়তে পারবেন।';
    }
    return pipelineJobSchema.parse({
      ...job, id: job._id,
      startedAt: job.startedAt.toISOString(),
      deadlineAt: job.deadlineAt.toISOString(),
      nextRunAt: job.nextRunAt.toISOString(),
    });
  }

  async function begin(request: PipelineRequest, onlyIfStale = false) {
    if (active) throw new AppError(409, 'PIPELINE_RUNNING', 'একটি রান ইতিমধ্যে চলছে।');
    let ready!: (job: PipelineJob) => void;
    let rejectReady!: (error: unknown) => void;
    const started = new Promise<PipelineJob>((resolve, reject) => { ready = resolve; rejectReady = reject; });
    const work = lease(env.PIPELINE_LEASE_SECONDS, shutdown.signal, async (leaseSignal) => {
      // Check inside the shared MongoDB lease so visitors across instances cannot race.
      if (onlyIfStale && await jobs.exists({
        stage: 'completed', startedAt: { $gt: new Date(now() - 24 * 60 * 60 * 1000) },
      })) throw new AppError(409, 'PIPELINE_FRESH', 'গত ২৪ ঘণ্টায় খবর হালনাগাদ করা হয়েছে।');
      const latest = await jobs.findOne().sort({ startedAt: -1 }).lean();
      const fallback = latest !== null && request.mode === 'latest' && latest._id === request.parentJobId &&
        !latest.fallbackUsed &&
        (latest.mode ?? 'trending') === 'trending' && ['completed', 'failed', 'timed-out'].includes(latest.stage) &&
        Number(latest.result?.savedArticles ?? latest.saved) < 4;
      if (!fallback && latest && latest.nextRunAt.getTime() > now()) {
        throw new AppError(429, 'PIPELINE_COOLDOWN', 'পরের রান শুরু করতে নির্ধারিত বিরতি শেষ হওয়া পর্যন্ত অপেক্ষা করুন।');
      }
      const id = randomUUID();
      const startedAt = new Date(Math.max(now(), (latest?.startedAt.getTime() ?? 0) + 1));
      const deadlineAt = new Date(startedAt.getTime() + env.PIPELINE_MAX_SECONDS * 1000);
      const nextRunAt = new Date(deadlineAt.getTime() + env.PIPELINE_COOLDOWN_SECONDS * 1000);
      const job = await jobs.create({
        _id: id, mode: request.mode, stage: 'scraping', startedAt, deadlineAt, nextRunAt,
      });
      if (fallback && latest) {
        await jobs.updateOne({ _id: latest._id }, { $set: { fallbackUsed: true } });
      }
      ready(pipelineJobSchema.parse({
        ...job.toObject(), id, startedAt: startedAt.toISOString(),
        deadlineAt: deadlineAt.toISOString(), nextRunAt: nextRunAt.toISOString(),
      }));
      const deadline = AbortSignal.timeout(env.PIPELINE_MAX_SECONDS * 1000);
      const signal = AbortSignal.any([leaseSignal, deadline]);
      const report: Report = async (progress) => {
        await jobs.updateOne({ _id: id, stage: { $in: runningStages } }, { $set: progress });
        signal.throwIfAborted();
      };
      try {
        const result = await execute(signal, report, request.mode);
        signal.throwIfAborted();
        await jobs.updateOne({ _id: id }, { $set: {
          stage: 'completed', result, saved: result.articleIds.length, articleIds: result.articleIds,
          nextRunAt: new Date(now() + env.PIPELINE_COOLDOWN_SECONDS * 1000),
        } });
        return result;
      } catch (error) {
        const timedOut = deadline.aborted;
        await jobs.updateOne({ _id: id }, { $set: {
          stage: timedOut ? 'timed-out' : 'failed',
          message: timedOut
            ? 'সময়সীমা শেষ হয়েছে। সম্পূর্ণ তৈরি হওয়া খবরগুলো পড়তে পারবেন।'
            : error instanceof AppError ? error.message : 'রান শেষ করা যায়নি। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
          nextRunAt: new Date(now() + env.PIPELINE_COOLDOWN_SECONDS * 1000),
        } });
        throw error;
      }
    });
    active = work;
    void work.catch(rejectReady).finally(() => { if (active === work) active = undefined; });
    return { job: await started, work };
  }

  return {
    async ensureFresh(): Promise<PipelineRefresh> {
      try {
        return { started: true, reason: 'started', job: (await begin({ mode: 'trending' }, true)).job };
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        const reason = error.code === 'PIPELINE_FRESH' ? 'fresh'
          : error.code === 'PIPELINE_RUNNING' ? 'running'
          : error.code === 'PIPELINE_COOLDOWN' ? 'cooldown' : undefined;
        if (!reason) throw error;
        return { started: false, reason, job: await status() };
      }
    },
    async start(request: PipelineRequest = { mode: 'trending' }) { return (await begin(request)).job; },
    async run() { return (await begin({ mode: 'trending' })).work; },
    status,
    async stop() {
      shutdown.abort(new AppError(503, 'SERVER_STOPPING', 'সার্ভার বন্ধ হচ্ছে।'));
      await active?.catch(() => undefined);
    },
  };
}
