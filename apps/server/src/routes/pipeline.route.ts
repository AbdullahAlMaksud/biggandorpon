import { Hono } from 'hono';
import { requireApiSecret } from '../middleware/auth.middleware.js';
import type { NewsPipeline } from '../services/ai-pipeline.service.js';
import { z } from 'zod';
import { pipelineRequestSchema } from '@dorpon/shared';
import { AppError } from '../middleware/error.middleware.js';

export function pipelineRoutes(pipeline: NewsPipeline, secret: string) {
  const routes = new Hono();
  routes.use('*', requireApiSecret(secret));
  routes.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });
  routes.post('/jobs', async (context) => {
    const body = await context.req.text();
    let input: unknown = {};
    try {
      input = body ? JSON.parse(body) : {};
    } catch {
      throw new AppError(400, 'INVALID_REQUEST', 'রানের অপশন সঠিক নয়।');
    }
    const request = pipelineRequestSchema.safeParse(input);
    if (!request.success) throw new AppError(400, 'INVALID_REQUEST', 'রানের অপশন সঠিক নয়।');
    return context.json(await pipeline.start(request.data), 202);
  });
  routes.post('/refresh', async (context) => {
    const refresh = await pipeline.ensureFresh();
    return context.json(refresh, refresh.started ? 202 : 200);
  });
  routes.get('/jobs', async (context) => context.json({ job: await pipeline.status() }));
  routes.get('/jobs/:id', async (context) => {
    const id = z.uuid().safeParse(context.req.param('id'));
    if (!id.success) throw new AppError(404, 'JOB_NOT_FOUND', 'Run not found');
    const job = await pipeline.status(id.data);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Run not found');
    return context.json(job);
  });
  routes.post('/run', requireApiSecret(secret), async (context) => {
    context.header('Cache-Control', 'no-store');
    return context.json(await pipeline.run());
  });
  return routes;
}
