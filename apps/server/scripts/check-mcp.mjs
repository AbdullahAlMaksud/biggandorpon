import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';

const base = new URL(process.argv[2] ?? 'http://localhost:4000');
const client = new Client({ name: 'dorpon-mcp-check', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(new URL('/mcp', base));

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    'add_news_source', 'get_trending_news', 'trigger_news_pipeline',
  ]);
  const news = await client.callTool({ name: 'get_trending_news', arguments: { limit: 3 } });
  assert.equal(news.isError ?? false, false);
  assert.ok(Array.isArray(news.structuredContent?.articles));
  const protectedTool = await client.callTool({ name: 'trigger_news_pipeline', arguments: {} });
  assert.equal(protectedTool.isError, true);
  console.info('MCP handshake, tool discovery, news lookup, and mutation authorization passed.');
} finally {
  await client.close();
}
