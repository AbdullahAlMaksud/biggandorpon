import { load } from 'cheerio';
import type { Cheerio } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { articleBodySchema, articlePlainText, coverImageSchema, webUrlSchema } from '@dorpon/shared';
import type { ArticleBlock, ArticleList, InlineText } from '@dorpon/shared';
import { articleCalloutSelector, removeArticleJunk } from './article-cleanup.service.js';

export function extractArticleBody(html: string, articleUrl: string): ArticleBlock[] {
  const document = load(html);
  removeArticleJunk(document);
  document('script, style, nav, form, [hidden]').remove();
  document('aside').filter((_, element) => !document(element).is(articleCalloutSelector) && document(element).find('.post__aside__pullquote, blockquote, ' + articleCalloutSelector).length === 0).remove();
  document('footer').filter((_, element) => document(element).closest('blockquote').length === 0).remove();
  let root: Cheerio<AnyNode> = document('article').first();
  for (const selector of ['[itemprop="articleBody"]', '.article-body', '.article__body', '.article-content', '.entry-content', '.article-main', 'article', 'main']) {
    const candidate = document(selector).first();
    if (candidate.text().trim().length >= 1500) { root = candidate; break; }
  }
  // Quanta interleaves separate text sections and figures rather than exposing one article element.
  const quantaSections = document('.post__content.wysiwyg');
  const contentNodes = new URL(articleUrl).hostname.endsWith('quantamagazine.org') && quantaSections.length > 0
    ? document('.post__content.wysiwyg, .has-tombstone > figure:not(.acf--code)').toArray()
    : root.contents().toArray();

  function inline(nodes: AnyNode[], marks: InlineText['marks'] = [], href?: string): InlineText[] {
    return nodes.flatMap((node): InlineText[] => {
      if (node.type === 'text') return [{ text: node.data.replace(/\s+/g, ' '), marks, ...(href ? { href } : {}) }];
      if (node.type !== 'tag') return [];
      if (node.name === 'br') return [{ text: '\n', marks }];
      if (['ul', 'ol', 'figure', 'table'].includes(node.name)) return [];
      if (['cite', 'footer'].includes(node.name) && document(node).closest('blockquote, .post__aside__pullquote').length > 0) return [];
      const added = { strong: 'bold', b: 'bold', em: 'italic', i: 'italic', cite: 'italic', q: 'quote', code: 'code', sup: 'sup', sub: 'sub' } as const;
      const mark = added[node.name as keyof typeof added];
      let link = href;
      if (node.name === 'a' && node.attribs.href && URL.canParse(node.attribs.href, articleUrl)) {
        const parsed = webUrlSchema.safeParse(new URL(node.attribs.href, articleUrl).href);
        if (parsed.success) link = parsed.data;
      }
      return inline(node.children, mark ? [...marks, mark] : marks, link);
    }).filter((run) => run.text.length > 0);
  }

  function list(element: Element, depth = 0): ArticleList {
    if (depth > 6) throw new Error('Article list nesting exceeds the supported depth');
    return {
      type: 'list', ordered: element.name === 'ol',
      start: Math.max(1, Math.min(10000, Number(element.attribs.start) || 1)),
      items: document(element).children('li').toArray().map((item) => ({
        content: inline(item.children),
        children: document(item).children('ul, ol').toArray().map((child) => list(child, depth + 1)),
      })),
    };
  }

  const blocks: ArticleBlock[] = [];
  function walk(nodes: AnyNode[], insideCallout = false) {
    for (const node of nodes) {
      if (node.type !== 'tag') {
        if (node.type === 'text' && node.data.trim()) blocks.push({ type: 'paragraph', content: inline([node]) });
        continue;
      }
      const element = document(node);
      const content = () => inline(node.children);
      if (!insideCallout && element.is(articleCalloutSelector)) {
        const start = blocks.length;
        walk(node.children, true);
        const children = blocks.splice(start).filter((block): block is Exclude<ArticleBlock, { type: 'callout' }> => block.type !== 'callout');
        if (children.length > 0) blocks.push({ type: 'callout', blocks: children });
        continue;
      }
      switch (node.name) {
        case 'h1': break;
        case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
          if (element.text().trim()) blocks.push({ type: 'heading', level: Number(node.name[1]), content: content() });
          break;
        case 'p':
          if (element.text().trim()) blocks.push({ type: 'paragraph', content: content() });
          break;
        case 'aside':
          walk(node.children, insideCallout);
          break;
        case 'blockquote': {
          const paragraphs = element.find('p').filter((_, child) => document(child).closest('cite, footer').length === 0)
            .toArray().map((child) => inline(child.children));
          blocks.push({
            type: 'quote', paragraphs: paragraphs.length ? paragraphs : [content()],
            attribution: inline((element.find('cite').length ? element.find('cite') : element.find('footer')).first().contents().toArray()),
          });
          break;
        }
        case 'ul': case 'ol': blocks.push(list(node)); break;
        case 'pre': blocks.push({ type: 'code', text: element.text() }); break;
        case 'hr': blocks.push({ type: 'divider' }); break;
        case 'figure': {
          const image = element.find('img').first();
          const raw = image.attr('data-src') ?? image.attr('src');
          const parsed = raw && URL.canParse(raw, articleUrl)
            ? coverImageSchema.safeParse({ src: new URL(raw, articleUrl).href }) : null;
          if (parsed?.success) blocks.push({
            type: 'image', src: parsed.data.src, alt: image.attr('alt')?.slice(0, 500) ?? '',
            caption: inline(element.find('figcaption').first().contents().toArray()),
          });
          break;
        }
        case 'table':
          blocks.push({
            type: 'table', caption: inline(element.children('caption').contents().toArray()),
            rows: element.find('tr').toArray().map((row) => document(row).children('th, td').toArray().map((cell) => ({
              content: inline(cell.children), header: cell.name === 'th',
              colSpan: Math.min(50, Math.max(1, Number(cell.attribs.colspan) || 1)),
              rowSpan: Math.min(500, Math.max(1, Number(cell.attribs.rowspan) || 1)),
            }))),
          });
          break;
        default:
          if (element.hasClass('post__aside__pullquote')) {
            blocks.push({
              type: 'quote',
              paragraphs: element.find('.pullquote p').toArray().map((child) => inline(child.children)),
              attribution: inline(element.find('cite').first().contents().toArray()),
            });
          } else {
            walk(node.children, insideCallout);
          }
      }
    }
  }
  walk(contentNodes);
  const parsed = articleBodySchema.parse(blocks);
  if (articlePlainText(parsed).join(' ').length < 1500) return [];
  return parsed;
}
