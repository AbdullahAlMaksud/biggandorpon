import { repairArchive } from './migrations/repair-archive.js';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { connectDatabase, databaseStartupHint, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';
import { createNewsPipeline } from './services/ai-pipeline.service.js';
import { schedulePipeline } from './services/cron.service.js';
import { seedDefaultSources } from './services/default-sources.service.js';

async function main() {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  await seedDefaultSources();
  await repairArchive();

  const pipeline = createNewsPipeline(env);
  const app = createApp(env, pipeline);
  const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, ({ address, port }) => {
    console.info('News server listening on %s:%d', address, port);
  });
  const cron = schedulePipeline(env, pipeline);

  let stopping = false;
  async function stop(exitCode: number) {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => process.exit(1), 25000);
    deadline.unref();
    cron.stop();
    server.close(() => undefined);
    try {
      await pipeline.stop();
      await disconnectDatabase();
      process.exitCode = exitCode;
    } catch {
      process.exitCode = 1;
    }
  }

  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error('HTTP server failed', { errorCode: error.code });
    void stop(1);
  });
  process.once('SIGTERM', () => void stop(0));
  process.once('SIGINT', () => void stop(0));
}

main().catch(async (error: unknown) => {
  const environmentError = error instanceof Error && error.message.startsWith('Invalid environment:');
  const message = environmentError
    ? error.message
    : databaseStartupHint(error) ?? 'Startup failed while initializing the database or server';
  console.error(message, {
    errorType: error instanceof Error ? error.name : 'Unknown',
  });
  await disconnectDatabase().catch(() => undefined);
  process.exitCode = 1;
});
