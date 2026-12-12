import { webUrlSchema, newsSources, approvedNewsSource } from '@dorpon/shared';
import { load } from 'cheerio';
import Parser from 'rss-parser';
import { SourceModel } from '../models/source.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { fetchFeed } from './feed-http.js';

export type ScrapedArticle = {
  name: string;
  url: string;
  title: string;
  snippet: string;
  publishedDate: Date;
};

const parser = new Parser<Record<string, unknown>, { atomUpdated?: string }>({
  customFields: { item: [['a10:updated', 'atomUpdated']] },
});
const DAY = 24 * 60 * 60 * 1000;
const trackingParams = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i;

function cleanText(html: string) {
  const document = load(html, {}, false);
  document('script, style, iframe, noscript, template').remove();
  document('br').replaceWith(' ');
  document('p, div, li').append(' ');
  return document.root().text().replace(/\s+/g, ' ').trim();
}

function articleUrl(rawUrl: string, feedUrl: URL) {
  if (!URL.canParse(rawUrl, feedUrl)) return undefined;
  const url = new URL(rawUrl, feedUrl);
  if (!webUrlSchema.safeParse(url.href).success) return undefined;
  url.hash = '';

  for (const key of [...url.searchParams.keys()]) {
    if (trackingParams.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export async function scrapeRecentArticles(now: Date, signal: AbortSignal, latest = false) {
  const sources = await SourceModel.find({ isActive: true, url: { $in: newsSources.map(({ url }) => url) } }).sort({ _id: 1 }).lean();
  const articles = new Map<string, ScrapedArticle>();
  const failedSources: string[] = [];
  const oldest = latest ? Number.NEGATIVE_INFINITY : now.getTime() - DAY;

  for (let offset = 0; offset < sources.length; offset += 6) {
    signal.throwIfAborted();
    await Promise.all(sources.slice(offset, offset + 6).map(async (source) => {
      try {
        const { xml, url: feedUrl } = await fetchFeed(source.url, signal);
        const feed = await parser.parseString(xml);
        for (const item of feed.items) {
          if (!item.link || !item.title) continue;
          const publishedDate = new Date(item.isoDate ?? item.pubDate ?? item.atomUpdated ?? '');
          const timestamp = publishedDate.getTime();
          if (!Number.isFinite(timestamp) || timestamp < oldest || timestamp > now.getTime()) continue;

          const url = articleUrl(item.link, feedUrl);
          const title = cleanText(item.title).slice(0, 280);
          const outlet = url ? approvedNewsSource(url) : undefined;
          if (!url || !title || !outlet) continue;

          const article = {
            name: outlet.name,
            url,
            title,
            snippet: cleanText(item.content ?? item.contentSnippet ?? item.summary ?? '').slice(0, 1100),
            publishedDate,
          };

          const existing = articles.get(url);
          if (!existing || article.snippet.length > existing.snippet.length) articles.set(url, article);
        }
      } catch (error) {
        signal.throwIfAborted();
        failedSources.push(source.name);
        console.warn('RSS feed failed', {
          source: source.name,
          errorType: error instanceof Error ? error.name : 'Unknown',
        });
      }
    }));
  }

  if (sources.length > 0 && failedSources.length === sources.length) {
    throw new AppError(502, 'FEEDS_UNAVAILABLE', 'All active RSS feeds failed');
  }
  return {
    articles: [...articles.values()].sort((a, b) => a.url.localeCompare(b.url)),
    activeSources: sources.length,
    failedSources: failedSources.sort(),
  };
}
