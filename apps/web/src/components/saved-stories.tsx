'use client';

import { useState, useSyncExternalStore } from 'react';
import { Bookmark, BookmarkCheck, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { articlePreviewSchema } from '@dorpon/shared';
import type { ArticlePreview } from '@dorpon/shared';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

const key = 'dorpon-saved';
const savedSchema = articlePreviewSchema.pick({ id: true, title: true }).array();
type Story = Pick<ArticlePreview, 'id' | 'title'>;
let snapshot: Story[] = [];
let cached: string | null = null;
const empty: Story[] = [];

function readSaved() {
  try {
    const raw = localStorage.getItem(key);
    if (cached !== raw) {
      snapshot = savedSchema.parse(JSON.parse(raw ?? '[]'));
      cached = raw;
    }
  } catch { /* Use in-memory bookmarks if storage is unavailable. */ }
  return snapshot;
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(key, listener);
  };
}

function useSaved() {
  return useSyncExternalStore(subscribe, readSaved, () => empty);
}

function toggle({ id, title }: Story) {
  const current = readSaved();
  snapshot = current.some(item => item.id === id)
    ? current.filter(item => item.id !== id) : [{ id, title }, ...current];
  try {
    const value = JSON.stringify(snapshot);
    localStorage.setItem(key, value);
    cached = value;
  } catch { /* Remain available for this session. */ }
  window.dispatchEvent(new Event(key));
}

export function SaveButton({ id, title }: Story) {
  const saved = useSaved().some(item => item.id === id);
  const label = saved ? 'সংরক্ষণ থেকে সরান' : 'খবর সংরক্ষণ করুন';
  return <button className="save-button" aria-pressed={saved} title={label} aria-label={label}
    onClick={() => toggle({ id, title })}>
    {saved ? <BookmarkCheck size={20} /> : <Bookmark size={19} />}
  </button>;
}

export function SavedStories() {
  const saved = useSaved();
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger aria-label="সংরক্ষিত খবর">
      <Bookmark size={19} /><span className="hidden sm:inline">সংরক্ষিত</span>
    </DialogTrigger>
    <DialogContent className="max-h-[80dvh] w-[92vw] overflow-y-auto" data-lenis-prevent>
      <DialogTitle className="text-2xl">সংরক্ষিত খবর</DialogTitle>
      <DialogDescription>{saved.length ? 'এই ব্রাউজারে সংরক্ষিত প্রতিবেদন' : 'পরে পড়তে খবরের পাশের বুকমার্ক চিহ্নে চাপুন।'}</DialogDescription>
      <ul className="divide-y">{saved.map(item => <li key={item.id} className="flex items-center gap-4 py-4">
        <Link className="grow font-semibold hover:underline" onClick={() => setOpen(false)} href={'/article/' + item.id}>{item.title}</Link>
        <button aria-label="সরান" className="p-2" onClick={() => toggle(item)}><Trash2 size={18} /></button>
      </li>)}</ul>
    </DialogContent>
  </Dialog>;
}
