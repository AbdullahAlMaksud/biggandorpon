'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { House, Moon, Search, Sun, X } from 'lucide-react';
import { activeCategories, categories } from '@dorpon/shared';
import { useReaderSettings } from '@/components/reader-settings-provider';
import { SourcesDropdown } from '@/components/sources-dropdown';
import { SavedStories } from '@/components/saved-stories';
import { formatNewsDate, newsHref } from '@/lib/news-format';

const shortDate = new Intl.DateTimeFormat('bn-BD', { day: 'numeric', month: 'long', timeZone: 'Asia/Dhaka' });
const weekday = new Intl.DateTimeFormat('bn-BD', { weekday: 'long', timeZone: 'Asia/Dhaka' });

export function EditionDate() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  return <div className="edition-date">
    <svg aria-hidden="true" viewBox="0 0 64 46" width="58" fill="none" stroke="currentColor" strokeWidth="1.5">
      {Array.from({ length: 19 }, (_, i) =>
        <path key={i} transform={'rotate(' + (i * 9 - 81) + ' 32 32)'} d={i % 2 ? 'M32 14V7' : 'M32 14V2'} />)}
      <path fill="currentColor" d="M18 32a14 14 0 0 1 28 0Z" />
      <path d="M1 32H63M8 36H56M16 40H48M25 44H39" />
    </svg>
    <div><strong suppressHydrationWarning>{weekday.format(now)}</strong>
      <span className="full-date" suppressHydrationWarning>{formatNewsDate(now.toISOString())}</span>
      <span className="short-date" suppressHydrationWarning>{shortDate.format(now)}</span>
    </div>
  </div>;
}

export function ThemeToggle() {
  const { settings, update } = useReaderSettings();
  const dark = settings.theme === 'dark' || settings.theme === 'slate';
  return <button type="button" className="theme-toggle" aria-label={dark ? 'হালকা থিম' : 'গাঢ় থিম'}
    onClick={() => update({ theme: dark ? 'light' : 'dark' })}>
    {dark ? <Sun size={19} /> : <Moon size={19} />}
  </button>;
}

export function Navigation() {
  const params = useSearchParams();
  const path = usePathname();
  const [searching, setSearching] = useState(false);
  const current = path === '/' && !params.get('q')
    ? params.get('category') || params.get('sort') || 'home' : '';
  useEffect(() => setSearching(false), [path, params]);

  return <>
    <nav className="paper-nav" aria-label="প্রধান নেভিগেশন">
      <Link href="/" aria-current={current === 'home' ? 'page' : undefined} aria-label="প্রথম পাতা">
        <House size={18} /><span className="hidden sm:inline">প্রথম পাতা</span>
      </Link>
      <Link href="/?sort=latest" aria-current={current === 'latest' ? 'page' : undefined}>সর্বশেষ</Link>
      {activeCategories.map(key => <Link key={key} href={newsHref(key)}
        aria-current={current === key ? 'page' : undefined}>{categories[key]}</Link>)}
      <SourcesDropdown />
      <div className="nav-tools">
        <button aria-label="খবর খুঁজুন" aria-expanded={searching} onClick={() => setSearching(!searching)}>
          {searching ? <X size={20} /> : <Search size={20} />}
          <span className="hidden md:inline">খুঁজুন</span>
        </button>
        <SavedStories />
      </div>
    </nav>
    {searching && <form action="/" role="search" className="paper-search"
      onKeyDown={event => { if (event.key === 'Escape') setSearching(false); }}>
      <Search size={19} />
      <input autoFocus required name="q" type="search" maxLength={100} aria-label="শিরোনাম খুঁজুন"
        placeholder="খবরের শিরোনাম খুঁজুন…" defaultValue={params.get('q') ?? ''} />
      <button>খুঁজুন</button>
    </form>}
  </>;
}
