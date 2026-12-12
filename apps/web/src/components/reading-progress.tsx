'use client';

import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { banglaNumber } from '@/lib/news-format';

export function ReadingProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const body = document.querySelector<HTMLElement>('[data-reading-body]');
    if (!body) return;
    let frame = 0;
    function update() {
      frame = 0;
      const rect = body!.getBoundingClientRect();
      const distance = Math.max(1, rect.height - window.innerHeight + 88);
      setProgress(Math.round(Math.min(1, Math.max(0, (88 - rect.top) / distance)) * 100));
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    const observer = new ResizeObserver(schedule);
    observer.observe(body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); };
  }, []);
  return <>
    <div className="pointer-events-none fixed inset-x-0 top-0 z-30 h-0.5 bg-transparent" aria-hidden="true"><div className="h-full origin-left bg-[var(--red)]" style={{ transform: 'scaleX(' + progress / 100 + ')' }} /></div>
    <div role="progressbar" aria-label="পড়ার অগ্রগতি" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="pointer-events-none fixed bottom-4 right-4 z-30 hidden lg:flex items-center gap-2 border bg-card px-3 py-2 text-sm text-muted-foreground"><BookOpen className="size-4" aria-hidden="true" />পড়েছেন {banglaNumber.format(progress)}%</div>
  </>;
}
