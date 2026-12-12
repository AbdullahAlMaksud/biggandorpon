import type { Category } from './categories.js';

type Feed = { name: string; domain: string; url: string; category: Category };

export const newsSources: readonly Feed[] = [
  { category: 'science', name: 'ScienceAlert', domain: 'sciencealert.com', url: 'https://www.sciencealert.com/feed' },
  { category: 'science', name: 'Live Science', domain: 'livescience.com', url: 'https://www.livescience.com/feeds.xml' },
  { category: 'science', name: 'BBC Science Focus', domain: 'sciencefocus.com', url: 'https://feeds.purplemanager.com/193c804a-a673-47bd-b09b-11baf4822a17/complete-rss-feed-for-science-focus' },
  { category: 'science', name: 'Popular Science', domain: 'popsci.com', url: 'https://www.popsci.com/feed/' },
  { category: 'science', name: 'Quanta Magazine', domain: 'quantamagazine.org', url: 'https://www.quantamagazine.org/feed/' },
  { category: 'science', name: 'Phys.org', domain: 'phys.org', url: 'https://phys.org/rss-feed/' },
];

export const activeCategories = [...new Set(newsSources.map(({ category }) => category))];

export function approvedNewsSource(value: string) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return undefined;
    return newsSources.find((source) => url.hostname === source.domain || url.hostname.endsWith('.' + source.domain));
  } catch {
    return undefined;
  }
}

export function isApprovedFetchUrl(value: string) {
  return Boolean(approvedNewsSource(value)) || newsSources.some((source) => source.url === value);
}
