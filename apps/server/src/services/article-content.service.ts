import { load } from 'cheerio';
import { fetchPublicPage } from './feed-http.js';
import { articlePlainText, coverImageSchema } from '@dorpon/shared';
import type { CoverImage } from '@dorpon/shared';
import { extractArticleBody } from './article-body.service.js';
import { removeArticleJunk } from './article-cleanup.service.js';

export function extractArticleImages(html: string, articleUrl: string) {
  const document = load(html);
  removeArticleJunk(document);
  const images: CoverImage[] = [];
  function add(value: unknown, alt = '', credit = '') {
    if (images.length >= 6) return;
    if (Array.isArray(value)) {
      value.forEach((item) => add(item, alt, credit));
      return;
    }
    if (value && typeof value === 'object') {
      const image = value as Record<string, unknown>;
      add(image.contentUrl ?? image.url, typeof image.caption === 'string' ? image.caption : alt,
        typeof image.creditText === 'string' ? image.creditText : credit);
      return;
    }
    if (typeof value !== 'string' || !URL.canParse(value, articleUrl)) return;
    const src = new URL(value, articleUrl).href;
    const parsed = coverImageSchema.safeParse({ src, alt: alt.slice(0, 500), credit: credit.slice(0, 500) });
    if (parsed.success && !images.some((image) => image.src === src)) images.push(parsed.data);
  }
  document('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"]').each((_, element) => {
    add(document(element).attr('content'), document('meta[property="og:image:alt"]').attr('content') ?? '');
  });
  function inspect(value: unknown) {
    if (Array.isArray(value)) return value.forEach(inspect);
    if (!value || typeof value !== 'object') return;
    const object = value as Record<string, unknown>;
    const types = Array.isArray(object['@type']) ? object['@type'] : [object['@type']];
    if (types.some((type) => typeof type === 'string' && /Article|Posting/i.test(type))) add(object.image);
    if (object['@graph']) inspect(object['@graph']);
  }
  document('script[type="application/ld+json"]').each((_, element) => {
    let value: unknown;
    try { value = JSON.parse(document(element).text()); } catch { return; }
    inspect(value);
  });
  document('article figure img, [itemprop="articleBody"] img, .article-body figure img, .article__body figure img, .entry-content figure img').each((_, element) => {
    const image = document(element);
    const src = image.attr('data-src') ?? image.attr('src');
    if (src && !/logo|avatar|icon|tracking|pixel/i.test(src)) {
      add(src, image.attr('alt') ?? '', image.closest('figure').find('figcaption').text().trim());
    }
  });
  return images;
}

export function extractArticleParagraphs(html: string) {
  const document = load(html);
  const structuredBodies: string[] = [];

  function inspect(value: unknown) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(inspect);
      return;
    }
    const object = value as Record<string, unknown>;
    if (object.isAccessibleForFree === false || object.isAccessibleForFree === 'false') {
      throw new Error('The article requires publisher access');
    }
    if (typeof object.articleBody === 'string') structuredBodies.push(object.articleBody);
    if (object['@graph']) inspect(object['@graph']);
  }

  document('script[type="application/ld+json"]').each((_, element) => {
    let value: unknown;
    try {
      value = JSON.parse(document(element).text());
    } catch {
      return;
    }
    inspect(value);
  });

  removeArticleJunk(document);
  document('script, style, nav, aside, footer, form, figure, [hidden]').remove();
  let paragraphs: string[] = [];
  for (const selector of ['[itemprop="articleBody"]', '.article-body', '.article__body', '.article-content', '.entry-content', 'article', 'main']) {
    const root = document(selector).first();
    const candidate = root.find('p, h2, h3, li').toArray()
      .map((element) => document(element).text().replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (candidate.join(' ').length > paragraphs.join(' ').length) paragraphs = candidate;
    if (candidate.join(' ').length >= 1500) break;
  }
  const structured = structuredBodies.sort((a, b) => b.length - a.length)[0];
  if (structured && structured.length > paragraphs.join(' ').length) {
    paragraphs = structured.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  }
  const length = paragraphs.join(' ').length;
  if (length < 1500) throw new Error('A complete article body could not be extracted');
  if (length > 100000 || paragraphs.some((paragraph) => paragraph.length > 30000)) {
    throw new Error('The article exceeds the supported translation size');
  }
  return paragraphs;
}

export async function readArticleContent(url: string, signal: AbortSignal) {
  const { html } = await fetchPublicPage(url, signal);
  return extractArticleParagraphs(html);
}

export async function readArticlePage(url: string, signal: AbortSignal) {
  const { html } = await fetchPublicPage(url, signal);
  return parseArticlePage(html, url);
}

export function parseArticlePage(html: string, url: string) {
  const paragraphs = extractArticleParagraphs(html);
  const extracted = extractArticleBody(html, url);
  // Some publishers expose only an introduction in the visible article container.
  const extractedLength = articlePlainText(extracted).join(' ').length;
  const body = extractedLength >= paragraphs.join(' ').length * 0.85 ? extracted : paragraphs.map((text) => ({
    type: 'paragraph' as const, content: [{ text, marks: [] }],
  }));
  return { paragraphs, body, coverImages: extractArticleImages(html, url) };
}
