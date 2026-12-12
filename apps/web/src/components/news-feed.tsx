'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LayoutGrid, List } from 'lucide-react';
import type { ArticlePreview } from '@dorpon/shared';
import { NewsCard } from '@/components/news-card';

type View = 'grid' | 'list';
const storageKey = 'dorpon-news-view';

export function NewsFeed({ articles, section }: { articles: ArticlePreview[]; section?: string }) {
  const [view, setView] = useState<View>('grid');
  useEffect(() => {
    try { if ((localStorage.getItem(storageKey) ?? localStorage.getItem('biggandorpon-news-view')) === 'list') setView('list'); } catch { /* Storage may be unavailable. */ }
  }, []);
  function changeView(next: View) {
    setView(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the selection for this visit. */ }
  }
  const lead = section ? undefined : articles[0];
  const latest = lead ? articles.slice(1).sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)).slice(0, 4) : [];
  const remaining = articles.filter(article => article !== lead && !latest.includes(article));
  const Heading = section ? 'h1' : 'h2';

  return <>
    {lead && <div className="front-page">
      <NewsCard key={lead.id} article={lead} variant="lead" />
      {latest.length > 0 && (
        <aside className="latest" aria-labelledby="latest-news">
          <div className="section-line">
            <h2 id="latest-news">সর্বশেষ</h2>
            <Link href="/?sort=latest">সব দেখুন <ArrowRight size={17} /></Link>
          </div>
          {latest.map(article => <NewsCard key={article.id} article={article} variant="brief" />)}
        </aside>
      )}
    </div>}
    {remaining.length > 0 && (
      <section aria-labelledby="archive-title" className="archive">
        <div className="section-line">
          <Heading id="archive-title">{section || 'আরও খবর'}</Heading>
          <div className="view-toggle" role="group" aria-label="খবর দেখার ধরন">
            <button aria-label="গ্রিড" aria-pressed={view === 'grid'} onClick={() => changeView('grid')}><LayoutGrid size={18} /></button>
            <button aria-label="তালিকা" aria-pressed={view === 'list'} onClick={() => changeView('list')}><List size={20} /></button>
          </div>
        </div>
        <div className="stories" data-news-view={view}>
          {remaining.map(article => <NewsCard key={article.id} article={article} />)}
        </div>
      </section>
    )}
  </>;
}
