import { articleBodySchema, articleContentVersion, articlePlainText, articleTextSegments, coverImageSchema } from '@dorpon/shared';
import type { Article } from '@dorpon/shared';
import { ArticleModel } from '../models/article.model.js';
import { corrections, type Correction } from './edition-2026-12-12.js';

type Archived = Pick<Article, 'translation' | 'coverImages'> & { body?: Article['body'] };

function replaceDescriptions<K extends 'alt' | 'credit'>(items: Record<K, string>[], key: K, values: string[]) {
  const originals = [...new Set(items.map(item => item[key]).filter(Boolean))];
  if (values.length !== originals.length) throw new Error('Image descriptions changed');
  for (const item of items) {
    if (item[key]) item[key] = values[originals.indexOf(item[key])]!;
  }
}

export function correctArticle(article: Archived, correction: Correction, revision = correction.updatedAt) {
  const body = articleBodySchema.parse(article.body ?? []);
  const coverImages = coverImageSchema.array().parse(article.coverImages);
  const runs = body.length ? articleTextSegments(body) : article.translation.map(text => ({ text }));
  for (const [index, text] of Object.entries(correction.runs ?? {})) {
    const run = runs[Number(index)];
    if (!run) throw new Error('Article structure changed');
    run.text = text;
  }
  // The second pass edits text only. Distinct original captions can share a translation.
  if (revision !== correction.revisedAt) {
    replaceDescriptions([...coverImages, ...body.filter(block => block.type === 'image')], 'alt', correction.alt);
    replaceDescriptions(coverImages, 'credit', correction.credit);
  }
  const cleaned = body.filter(block => block.type !== 'paragraph' ||
    !/^\s*<iframe\b[^>]*><\/iframe>\s*$/i.test(block.content.map(run => run.text).join('')));
  const translation = cleaned.length ? articlePlainText(cleaned) : runs.map(run => run.text);
  return {
    ...(correction.title ? { title: correction.title } : {}),
    body: cleaned, coverImages, translation, summary: translation.slice(0, 3),
    translationVersion: articleContentVersion,
  };
}

// Both reads and writes match the reviewed revision. Later edits and restarts are safe.
export async function repairArchive() {
  const revisions = corrections.map(({ id, updatedAt, revisedAt }) => ({
    _id: id, updatedAt: { $in: revisedAt ? [new Date(updatedAt), new Date(revisedAt)] : [new Date(updatedAt)] },
  }));
  const articles = await ArticleModel.find({ $or: revisions })
    .select('_id updatedAt body translation coverImages').lean<(Archived & { _id: { toString(): string }; updatedAt: Date })[]>();
  for (const article of articles) {
    const index = corrections.findIndex(item => item.id === article._id.toString());
    try {
      await ArticleModel.updateOne({ _id: article._id.toString(), updatedAt: article.updatedAt }, { $set: correctArticle(article, corrections[index]!, article.updatedAt.toISOString()) }, { runValidators: true });
    } catch (error) {
      console.error('Archive correction failed', { id: article._id, errorType: error instanceof Error ? error.name : 'Unknown' });
    }
  }
}
