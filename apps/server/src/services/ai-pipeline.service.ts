import type { Types } from 'mongoose';
import type { Category, OriginalSource, CoverImage, ArticleBlock } from '@dorpon/shared';
import { activeCategories, approvedNewsSource, newsSources, articleContentVersion } from '@dorpon/shared';
import type { PipelineProgress, PipelineResult, PipelineMode } from '@dorpon/shared';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import { ArticleModel } from '../models/article.model.js';
import { createWorkersAI } from './workers-ai.service.js';
import type { GroupingEvidence } from './workers-ai.service.js';
import { createPipelineRunner } from './pipeline-job.service.js';
import { scrapeRecentArticles } from './scraper.service.js';
import type { ScrapedArticle } from './scraper.service.js';
import { readArticlePage } from './article-content.service.js';

type StoredStory = {
  _id: Types.ObjectId;
  evidenceTitle: string;
  evidenceSnippet: string;
  originalSources: OriginalSource[];
  publishedDate: Date;
  translation?: string[];
  translatedSource?: OriginalSource;
  title?: string;
  coverImages?: CoverImage[];
  body?: ArticleBlock[];
  translationVersion?: number;
};

type Evidence = (ScrapedArticle & { kind: 'fresh' }) | (StoredStory & { kind: 'stored' });
type SelectedStory = {
  fresh: ScrapedArticle[];
  stored: StoredStory | undefined;
  originalSources: OriginalSource[];
  sourceCount: number;
  publishedDate: Date;
};
type WorkersAI = ReturnType<typeof createWorkersAI>;
const RECONCILE_WINDOW = 3 * 24 * 60 * 60 * 1000;
const MAX_GROUPING_INPUTS = 80;

function isProviderUnavailable(error: unknown) {
  return error instanceof AppError && ['AI_QUOTA_EXHAUSTED', 'AI_ACCESS_DENIED'].includes(error.code);
}

function groupingEvidence(item: Evidence): GroupingEvidence {
  return {
    title: item.kind === 'fresh' ? item.title : item.evidenceTitle,
    snippet: item.kind === 'fresh' ? item.snippet : item.evidenceSnippet,
    date: item.publishedDate.toISOString(),
  };
}

function batches<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    result.push(items.slice(offset, offset + size));
  }
  return result;
}

async function clusterEvidence(evidence: Evidence[], ai: WorkersAI, signal: AbortSignal) {
  const parents = evidence.map((_, index) => index);
  function root(index: number) {
    let parent = parents[index] ?? index;
    while (parent !== index) {
      index = parent;
      parent = parents[index] ?? index;
    }
    return index;
  }

  async function mergeGroups(indices: number[]) {
    const groups = await ai.group(indices.map((index) => groupingEvidence(evidence[index]!)), signal);
    for (const [first, ...rest] of groups) {
      if (first === undefined) continue;
      const target = root(indices[first]!);
      for (const member of rest) parents[root(indices[member]!)] = target;
    }
  }

  const storedUrls = new Map<string, number>();
  for (const [index, item] of evidence.entries()) {
    if (item.kind === 'stored') {
      for (const source of item.originalSources) storedUrls.set(source.url, index);
    }
  }
  for (const [index, item] of evidence.entries()) {
    if (item.kind === 'fresh') {
      const stored = storedUrls.get(item.url);
      if (stored !== undefined) parents[index] = stored;
    }
  }

  const indices = evidence.map((_, index) => index);
  if (indices.length <= MAX_GROUPING_INPUTS) {
    await mergeGroups(indices);
  } else {
    const size = MAX_GROUPING_INPUTS / 2;
    for (const batch of batches(indices, size)) await mergeGroups(batch);
    const representatives = [...new Set(indices.map(root))];
    const blocks = batches(representatives, size);
    for (const [index, block] of blocks.entries()) {
      for (const other of blocks.slice(index + 1)) {
        await mergeGroups([...block, ...other]);
      }
    }
  }

  const groups = new Map<number, Evidence[]>();
  for (const [index, item] of evidence.entries()) {
    const key = root(index);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return { groups: [...groups.values()], storedUrls };
}

function rankGroups(groups: Evidence[][], storedUrls: Map<string, number>, topLimit: number): SelectedStory[] {
  return groups.flatMap((group) => {
    const fresh = group.filter((item) => item.kind === 'fresh');
    if (fresh.length === 0) return [];
    const stored = group.filter((item) => item.kind === 'stored').sort((a, b) =>
      a.publishedDate.getTime() - b.publishedDate.getTime() ||
      a._id.toString().localeCompare(b._id.toString()),
    )[0];

    // Existing articles keep their public IDs and their previously published links.
    const sources = new Map(stored?.originalSources.filter((source) => approvedNewsSource(source.url)).map((source) => [source.url, source]));
    for (const item of fresh) {
      if (!storedUrls.has(item.url)) sources.set(item.url, { name: item.name, url: item.url });
    }
    const originalSources = [...sources.values()].sort((a, b) => a.name.localeCompare(b.name) || a.url.localeCompare(b.url));
    const sourceCount = new Set(originalSources.map(({ url }) => approvedNewsSource(url)?.domain).filter(Boolean)).size;
    if (new Set(fresh.map(({ url }) => approvedNewsSource(url)?.domain).filter(Boolean)).size < 2) return [];
    if (stored?.translationVersion === articleContentVersion && stored.body?.length && approvedNewsSource(stored.translatedSource?.url ?? '') && originalSources.length === stored.originalSources.length) return [];
    const publishedDate = new Date(Math.max(stored?.publishedDate.getTime() ?? 0, ...fresh.map((item) => item.publishedDate.getTime())));
    return [{ fresh, stored, originalSources, sourceCount, publishedDate }];
  }).sort((a, b) =>
    b.sourceCount - a.sourceCount ||
    b.publishedDate.getTime() - a.publishedDate.getTime() ||
    a.fresh[0]!.url.localeCompare(b.fresh[0]!.url),
  ).slice(0, Math.min(topLimit, 4));
}

export function createNewsPipeline(env: AppEnv) {
  const ai = createWorkersAI(env);

  async function latestCandidates(articles: ScrapedArticle[], category: Category) {
    const latest = newsSources.filter((source) => source.category === category).flatMap((source) => {
      const article = articles.filter(({ url }) => approvedNewsSource(url)?.domain === source.domain)
        .sort((a, b) => b.publishedDate.getTime() - a.publishedDate.getTime() || a.url.localeCompare(b.url))[0];
      return article ? [article] : [];
    });
    const stored = await ArticleModel.find({
      category, 'translatedSource.url': { $in: latest.map(({ url }) => url) },
    }).select('_id title originalSources publishedDate evidenceTitle evidenceSnippet translation translatedSource coverImages body translationVersion').lean<StoredStory[]>();
    return latest.map((article) => {
      const existing = stored.find(({ translatedSource }) => translatedSource?.url === article.url);
      const originalSources = existing?.originalSources.filter(({ url }) => approvedNewsSource(url)) ??
        [{ name: article.name, url: article.url }];
      return {
        fresh: [article], stored: existing, originalSources,
        sourceCount: new Set(originalSources.map(({ url }) => approvedNewsSource(url)?.domain)).size,
        publishedDate: article.publishedDate,
      };
    });
  }

  async function execute(signal: AbortSignal, report: (progress: PipelineProgress) => Promise<void>, mode: PipelineMode) {
    const now = new Date();
    const scrape = await scrapeRecentArticles(now, signal, mode === 'latest');
    const result: PipelineResult = {
      scrapedArticles: scrape.articles.length,
      activeSources: scrape.activeSources,
      failedSources: scrape.failedSources,
      selectedStories: 0,
      savedArticles: 0,
      insertedArticles: 0,
      updatedArticles: 0,
      unchangedArticles: 0,
      failedStories: 0,
      excludedArticles: 0,
      articleIds: [],
      unavailableSources: [],
    };

    if (scrape.articles.length === 0) {
      result.unavailableSources = newsSources.map(({ name }) => name);
      return result;
    }

    const selected = new Map<Category, ScrapedArticle[]>();
    await report({ stage: 'filtering' });
    for (const category of activeCategories) {
      const candidates = scrape.articles.filter(({ url }) => approvedNewsSource(url)?.category === category);
      const articles: ScrapedArticle[] = [];
      for (const batch of batches(candidates, 48)) {
        const ids = await ai.selectArticles(category, batch.map((item) => ({
          title: item.title.slice(0, 300), snippet: item.snippet.slice(0, 360), date: item.publishedDate.toISOString(),
        })), signal);
        articles.push(...ids.map((id) => batch[id]!));
      }
      result.excludedArticles += candidates.length - articles.length;
      if (articles.length) selected.set(category, articles);
    }
    if (!selected.size) {
      result.unavailableSources = newsSources.map(({ name }) => name);
      return result;
    }

    // Reconcile and group only within each section, then apply the run-wide limit.
    let ranked: (SelectedStory & { category: Category })[] = [];
    if (mode !== 'latest') await report({ stage: 'grouping' });
    for (const [category, articles] of selected) {
      if (mode === 'latest') {
        const latest = await latestCandidates(articles, category);
        ranked.push(...latest.map((story) => ({ ...story, category })));
        continue;
      }
      const existing = await ArticleModel.find({
        category,
        $or: [
          { publishedDate: { $gte: new Date(now.getTime() - RECONCILE_WINDOW) } },
          { 'originalSources.url': { $in: articles.map(({ url }) => url) } },
        ],
      }).select('_id originalSources publishedDate evidenceTitle evidenceSnippet translation translatedSource coverImages body translationVersion').lean<StoredStory[]>();
      const evidence: Evidence[] = [
        ...existing.map((item) => ({ ...item, kind: 'stored' as const })),
        ...articles.map((item) => ({ ...item, kind: 'fresh' as const })),
      ];
      const { groups, storedUrls } = await clusterEvidence(evidence, ai, signal);
      ranked.push(...rankGroups(groups, storedUrls, env.PIPELINE_TOP_LIMIT).map((story) => ({ ...story, category })));
    }
    if (mode === 'latest') {
      result.unavailableSources = newsSources.filter((source) => !ranked.some(({ fresh }) =>
        approvedNewsSource(fresh[0]!.url)?.domain === source.domain,
      )).map(({ name }) => name);
    } else {
      ranked = ranked.sort((a, b) => b.sourceCount - a.sourceCount ||
        b.publishedDate.getTime() - a.publishedDate.getTime()).slice(0, env.PIPELINE_TOP_LIMIT);
    }
    result.selectedStories = ranked.length;

    await report({ stage: 'translating', total: ranked.length });
    // Give every selected story a first attempt before retrying another publisher
    // for the same event. Otherwise a single slow story can consume the entire run.
    const pending = ranked.map(story => ({
      story,
      candidates: [...story.fresh].sort((a, b) => b.snippet.length - a.snippet.length),
    }));
    while (pending.length) {
      const task = pending.shift()!;
      const { category, stored, originalSources, sourceCount, publishedDate } = task.story;
      if (mode === 'latest' && stored?.translationVersion === articleContentVersion && stored.body?.length) {
        await ArticleModel.updateOne({ _id: stored._id }, { $set: { selectionMode: 'latest' } });
        result.articleIds.push(stored._id.toString());
        result.unchangedArticles++;
        await report({
          processed: result.articleIds.length + result.failedStories,
          saved: result.articleIds.length, articleIds: [...result.articleIds],
        });
        continue;
      }
      const representative = task.candidates.shift()!;
      try {
        let translated: { title?: string; translation: string[]; body: ArticleBlock[]; translationVersion: number; translatedSource?: OriginalSource; coverImages?: CoverImage[] } | undefined = stored?.translationVersion === articleContentVersion && stored.body?.length && approvedNewsSource(stored.translatedSource?.url ?? '') ? {
          translation: stored.translation ?? [], body: stored.body, translationVersion: articleContentVersion,
          translatedSource: stored.translatedSource, coverImages: stored.coverImages,
        } : undefined;
        if (!translated) {
          try {
            const { body, coverImages } = await readArticlePage(representative.url, signal);
            translated = {
              ...await ai.translateArticle(representative.title, body, signal, coverImages),
              translatedSource: { name: representative.name, url: representative.url },
            };
          } catch (error) {
            if (isProviderUnavailable(error)) throw error;
            signal.throwIfAborted();
            if (!task.candidates.length) throw error;
            pending.push(task);
            continue;
          }
        }
        signal.throwIfAborted();

        const update = {
          ...translated,
          summary: translated.translation.slice(0, 3),
          category,
          selectionMode: mode,
          originalSources,
          sourceCount,
          publishedDate,
          evidenceTitle: representative.title,
          evidenceSnippet: representative.snippet,
        };
        if (stored) {
          await ArticleModel.updateOne({ _id: stored._id }, { $set: update }, { runValidators: true });
          result.articleIds.push(stored._id.toString());
          result.updatedArticles++;
        } else {
          const created = await ArticleModel.create(update);
          result.articleIds.push(created._id.toString());
          result.insertedArticles++;
        }
        result.savedArticles++;
      } catch (error) {
        if (isProviderUnavailable(error)) throw error;
        signal.throwIfAborted();
        console.error('Could not publish a selected story', {
          errorType: error instanceof Error ? error.name : 'Unknown',
        });
        result.failedStories++;
        if (mode === 'latest') result.unavailableSources.push(representative.name);
      }
      await report({
        processed: result.articleIds.length + result.failedStories,
        saved: result.articleIds.length,
        articleIds: [...result.articleIds],
      });
      signal.throwIfAborted();
    }

    if (result.failedStories === result.selectedStories && result.selectedStories > 0) {
      throw new AppError(502, 'NO_STORIES_PUBLISHED', 'বাছাই করা প্রতিবেদনগুলোর পূর্ণ লেখা সংগ্রহ বা অনুবাদ করা যায়নি।');
    }
    return result;
  }

  return createPipelineRunner(env, execute);
}

export type NewsPipeline = ReturnType<typeof createNewsPipeline>;
