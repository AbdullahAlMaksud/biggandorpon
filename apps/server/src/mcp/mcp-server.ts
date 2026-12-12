import { categorySchema, newsQuerySchema, sourceInputSchema } from '@dorpon/shared';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AppError } from '../middleware/error.middleware.js';
import type { NewsPipeline } from '../services/ai-pipeline.service.js';
import { getTrendingNews } from '../services/news.service.js';
import { addSource } from '../services/source.service.js';

async function toolResult(work: () => Promise<Record<string, unknown>>) {
  try {
    const data = await work();
    return { structuredContent: data, content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error('MCP tool failed', { errorType: error instanceof Error ? error.name : 'Unknown' });
    }
    const message = error instanceof AppError ? error.message : 'The tool request failed';
    return { isError: true, content: [{ type: 'text' as const, text: message }] };
  }
}

export function createMcpServer(pipeline: NewsPipeline, authorized: boolean) {
  const server = new McpServer({ name: 'dorpon', version: '1.0.0' });

  function ensureAuthorized() {
    if (!authorized) throw new AppError(401, 'UNAUTHORIZED', 'A valid x-api-secret header is required');
  }

  server.registerTool('get_trending_news', {
    description: 'Read ranked news with full Bangla AI translations, the translated source, and other coverage links.',
    inputSchema: {
      category: categorySchema.optional(),
      limit: newsQuerySchema.shape.limit,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ category, limit }) => toolResult(() => getTrendingNews(category, limit)));

  server.registerTool('trigger_news_pipeline', {
    description: 'Scrape active RSS feeds and publish translated top stories. Requires the x-api-secret request header.',
    inputSchema: {},
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, () => toolResult(async () => {
    ensureAuthorized();
    return pipeline.run();
  }));

  server.registerTool('add_news_source', {
    description: 'Register an active RSS or Atom feed. Requires the x-api-secret request header.',
    inputSchema: sourceInputSchema.shape,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (input) => toolResult(async () => {
    ensureAuthorized();
    return addSource(input);
  }));

  return server;
}
