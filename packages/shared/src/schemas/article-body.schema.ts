import { z } from 'zod';
import { webUrlSchema } from './source.schema.js';

export const inlineTextSchema = z.object({
  text: z.string().max(60000),
  marks: z.array(z.enum(['bold', 'italic', 'code', 'sup', 'sub', 'quote'])).default([]),
  href: webUrlSchema.optional(),
});
export type InlineText = z.infer<typeof inlineTextSchema>;
const content = z.array(inlineTextSchema).max(2000);

export type ArticleList = {
  type: 'list';
  ordered: boolean;
  start: number;
  items: { content: InlineText[]; children: ArticleList[] }[];
};
export const articleListSchema: z.ZodType<ArticleList> = z.lazy(() => z.object({
  type: z.literal('list'),
  ordered: z.boolean(),
  start: z.number().int().min(1).max(10000),
  items: z.array(z.object({
    content,
    children: z.array(articleListSchema).max(20),
  })).max(500),
}));

const standardArticleBlockSchema = z.union([
  z.object({ type: z.literal('paragraph'), content }),
  z.object({ type: z.literal('heading'), level: z.number().int().min(2).max(6), content }),
  z.object({ type: z.literal('quote'), paragraphs: z.array(content).max(100), attribution: content }),
  articleListSchema,
  z.object({
    type: z.literal('image'), src: z.url({ protocol: /^https$/ }).max(4096),
    alt: z.string().max(500), caption: content,
  }),
  z.object({
    type: z.literal('table'), caption: content,
    rows: z.array(z.array(z.object({
      content, header: z.boolean(),
      colSpan: z.number().int().min(1).max(50),
      rowSpan: z.number().int().min(1).max(500),
    })).max(50)).max(500),
  }),
  z.object({ type: z.literal('code'), text: z.string().max(60000) }),
  z.object({ type: z.literal('divider') }),
]);
export const articleBlockSchema = z.union([
  standardArticleBlockSchema,
  z.object({ type: z.literal('callout'), blocks: z.array(standardArticleBlockSchema).min(1).max(100) }),
]);
export type ArticleBlock = z.infer<typeof articleBlockSchema>;
export const articleBodySchema = z.array(articleBlockSchema).max(1500);

export function articleTextSegments(body: ArticleBlock[]) {
  return articleTextGroups(body).flat();
}

// Inline spans within a paragraph can change word order together in translation.
export function articleTextGroups(body: ArticleBlock[]) {
  const segments: InlineText[][] = [];
  function collect(block: ArticleBlock) {
    switch (block.type) {
      case 'callout':
        block.blocks.forEach(collect);
        break;
      case 'paragraph':
      case 'heading':
        segments.push(block.content);
        break;
      case 'quote':
        segments.push(...block.paragraphs, block.attribution);
        break;
      case 'list':
        for (const item of block.items) {
          segments.push(item.content);
          item.children.forEach(collect);
        }
        break;
      case 'image':
        segments.push(block.caption);
        break;
      case 'table':
        segments.push(block.caption, ...block.rows.flat().map((cell) => cell.content));
        break;
    }
  }
  body.forEach(collect);
  return segments;
}

export function articlePlainText(body: ArticleBlock[]): string[] {
  function text(runs: InlineText[]) { return runs.map((run) => run.text).join('').trim(); }
  return body.flatMap((block): string[] => {
    switch (block.type) {
      case 'callout': return articlePlainText(block.blocks);
      case 'paragraph':
      case 'heading': return [text(block.content)];
      case 'quote': return [...block.paragraphs.map(text), text(block.attribution)];
      case 'list': return block.items.flatMap((item) => [text(item.content), ...articlePlainText(item.children)]);
      case 'table': return [text(block.caption), ...block.rows.map((row) => row.map((cell) => text(cell.content)).join(' | '))];
      case 'image': return [text(block.caption)];
      case 'code': return [block.text];
      case 'divider': return [];
    }
  }).filter(Boolean);
}
