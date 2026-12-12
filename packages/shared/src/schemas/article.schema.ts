import { z } from 'zod';
import { categoryKeys } from '../constants/categories.js';
import { originalSourceSchema } from './source.schema.js';
import { articleBodySchema } from './article-body.schema.js';

export const categorySchema = z.enum(categoryKeys);
export const articleIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const banglaText = z.string().trim().regex(/[\u0980-\u09ff]/u, 'Text must contain Bangla');

export const coverImageSchema = z.object({
  src: z.url({ protocol: /^https$/ }).max(4096).refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.port && url.hostname.includes('.') &&
      !/^[\d.]+$/.test(url.hostname) && !/\.(local|internal|localhost)$/i.test(url.hostname);
  }, 'Use a public HTTPS image URL'),
  alt: z.string().max(500).default(''),
  credit: z.string().max(500).default(''),
});
export type CoverImage = z.infer<typeof coverImageSchema>;

export const banglaStorySchema = z.strictObject({
  title: banglaText.min(8).max(180),
  summary: z.array(z.string().trim().min(1).max(60000)).min(1).max(1500),
  category: categorySchema,
});

// Apply the editorial limit to new headlines without breaking historical readers.
export const newsHeadlineSchema = banglaStorySchema.shape.title.refine((title) => {
  const words = title.split(/\s+/u).length;
  return words >= 10 && words <= 20;
}, 'Headline must contain 10–20 words');

export const articlePreviewSchema = z.object({
  id: articleIdSchema,
  title: banglaStorySchema.shape.title,
  excerpt: banglaText.min(1).max(320),
  category: categorySchema,
  sourceCount: z.number().int().min(1),
  publishedDate: z.iso.datetime(),
  modifiedDate: z.iso.datetime().optional(),
  coverImages: z.array(coverImageSchema).max(6).default([]),
});

export const articleSchema = articlePreviewSchema.extend({
  summary: banglaStorySchema.shape.summary,
  translation: z.array(z.string().trim().min(1).max(60000)).max(1500).default([]),
  body: articleBodySchema.default([]),
  translatedSource: originalSourceSchema.optional(),
  originalSources: z.array(originalSourceSchema).min(1),
});

export const translatedParagraphsSchema = z.strictObject({
  paragraphs: z.array(banglaText.min(1).max(60000)).min(1),
});

export const newsQuerySchema = z.object({
  category: categorySchema.optional(),
  sort: z.enum(['latest', 'ranked']).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(50).default(24),
  page: z.number().int().min(1).max(1000).default(1),
});

export const newsListSchema = z.object({
  articles: z.array(articlePreviewSchema),
  page: z.number().int().min(1),
  hasMore: z.boolean(),
});

export type BanglaStory = z.infer<typeof banglaStorySchema>;
export type ArticlePreview = z.infer<typeof articlePreviewSchema>;
export type Article = z.infer<typeof articleSchema>;
export type NewsQuery = z.output<typeof newsQuerySchema>;
export type NewsList = z.infer<typeof newsListSchema>;
