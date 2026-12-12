import { activeCategories, articlePreviewSchema, articleSchema, newsListSchema, newsSources, approvedNewsSource } from '@dorpon/shared';
import type { NewsQuery, OriginalSource, CoverImage, ArticleBlock } from '@dorpon/shared';
import { ArticleModel } from '../models/article.model.js';
import { AppError } from '../middleware/error.middleware.js';

type NewsRow = {
  _id: { toString(): string };
  title: string;
  summary: string[];
  category: string;
  sourceCount: number;
  publishedDate: Date;
  updatedAt?: Date;
  originalSources: OriginalSource[];
  translation?: string[];
  translatedSource?: OriginalSource | null;
  coverImages?: CoverImage[];
  body?: ArticleBlock[];
};

const approvedArticlePattern = '^https?://(?:[a-z0-9-]+\\.)*(' +
  newsSources.map(({ domain }) => domain.replaceAll('.', '\\.')).join('|') + ')/';

function toPreview(article: NewsRow) {
  const paragraph = article.translation?.find((text) => /[\u0980-\u09ff]/u.test(text)) ??
    article.summary.find((text) => /[\u0980-\u09ff]/u.test(text)) ?? article.title;
  const excerpt = paragraph.length > 240
    ? paragraph.slice(0, 237).replace(/\s+\S*$/, '') + '…'
    : paragraph;

  return articlePreviewSchema.parse({
    id: article._id.toString(),
    title: article.title,
    excerpt,
    category: article.category,
    sourceCount: article.sourceCount,
    publishedDate: article.publishedDate.toISOString(),
    modifiedDate: article.updatedAt?.toISOString(),
    coverImages: article.coverImages ?? [],
  });
}

async function rankedRows({ category, limit, page, q, sort }: NewsQuery) {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  // Current coverage leads the feed. Older coverage remains available in the archive.
  const filter = {
    category: { $in: activeCategories.filter((key) => !category || key === category) },
    'translation.0': { $exists: true },
    'translatedSource.url': { $regex: approvedArticlePattern, $options: 'i' },
    ...(q ? { $expr: { $gte: [{ $indexOfCP: ['$title', { $literal: q }] }, 0] } } : {}),
  };
  return ArticleModel.aggregate<NewsRow>([
    { $match: filter },
    { $set: { originalSources: { $filter: {
      input: '$originalSources', as: 'source',
      cond: { $regexMatch: { input: '$$source.url', regex: filter['translatedSource.url'].$regex, options: 'i' } },
    } } } },
    { $set: { sourceCount: { $size: { $setUnion: [{ $map: {
      input: '$originalSources', as: 'source',
      in: { $let: {
        vars: { publisher: { $regexFind: { input: '$$source.url', regex: approvedArticlePattern, options: 'i' } } },
        in: { $toLower: { $arrayElemAt: ['$$publisher.captures', 0] } },
      } },
    } }, []] } } } },
    { $match: { $or: [{ sourceCount: { $gte: 2 } }, { selectionMode: 'latest', sourceCount: { $gte: 1 } }] } },
    { $addFields: { current: { $gte: ['$publishedDate', cutoff] } } },
    { $sort: sort === 'latest' ? { publishedDate: -1, _id: -1 } : { current: -1, sourceCount: -1, publishedDate: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit + 1 },
    { $project: { title: 1, summary: 1, category: 1, sourceCount: 1, publishedDate: 1, updatedAt: 1, originalSources: 1, translation: 1, translatedSource: 1, coverImages: 1, body: 1 } },
  ]);
}

export async function listNews(query: NewsQuery) {
  const { limit, page } = query;
  const rows = await rankedRows(query);
  return newsListSchema.parse({ articles: rows.slice(0, limit).map(toPreview), page, hasMore: rows.length > limit });
}

function toArticle(row: NewsRow) {
  return articleSchema.parse({
    ...toPreview(row), summary: row.summary, originalSources: row.originalSources,
    translation: row.translation ?? [], translatedSource: row.translatedSource ?? undefined,
    body: row.body ?? [],
  });
}

export async function getTrendingNews(category: NewsQuery['category'], limit: number) {
  const rows = await rankedRows({ category, limit, page: 1 });
  return { articles: rows.slice(0, limit).map(toArticle) };
}

export async function findArticle(id: string) {
  const article = await ArticleModel.findById(id).lean();
  if (!article || !activeCategories.includes(article.category) || !approvedNewsSource(article.translatedSource?.url ?? '')) {
    throw new AppError(404, 'ARTICLE_NOT_FOUND', 'Article not found');
  }
  const originalSources = article.originalSources.filter(({ url }) => approvedNewsSource(url));
  const sourceCount = new Set(originalSources.map(({ url }) => approvedNewsSource(url)?.domain)).size;
  if (sourceCount < 1 || (sourceCount < 2 && article.selectionMode !== 'latest')) {
    throw new AppError(404, 'ARTICLE_NOT_FOUND', 'Article not found');
  }
  return toArticle({ ...article, originalSources, sourceCount });
}
