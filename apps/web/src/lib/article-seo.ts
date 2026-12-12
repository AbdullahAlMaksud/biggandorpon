import type { Article } from '@dorpon/shared';

export function articleDescription(article: Article) {
  const paragraphs = article.body.flatMap((block) => block.type === 'paragraph'
    ? [block.content.map(({ text }) => text).join('')] : []);
  const text = [...paragraphs, ...article.translation, ...article.summary]
    .map((value) => value.replace(/\s+/gu, ' ').trim())
    .find((value) => value.length >= 70) ?? article.excerpt;
  return text.length > 180 ? text.slice(0, 177).replace(/\s+\S*$/u, '') + '…' : text;
}
