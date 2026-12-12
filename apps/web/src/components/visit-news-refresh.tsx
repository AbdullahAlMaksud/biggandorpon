'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, X } from 'lucide-react';
import { pipelineJobSchema, pipelineRefreshSchema, type PipelineJob, type PipelineRefresh } from '@dorpon/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { banglaNumber } from '@/lib/news-format';

const activeStages = new Set(['scraping', 'filtering', 'grouping', 'translating']);

export function VisitNewsRefresh() {
  const router = useRouter();
  const [job, setJob] = useState<PipelineJob | null>(null);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function pause(ms: number) {
      return new Promise<void>((resolve, reject) => {
        signal.throwIfAborted();
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
        function abort() { clearTimeout(timer); reject(signal.reason); }
        signal.addEventListener('abort', abort, { once: true });
      });
    }
    async function read(path: string, method = 'GET') {
      const response = await fetch(path, { method, cache: 'no-store', signal });
      if (!response.ok) throw new Error('News refresh unavailable');
      return response.json() as Promise<unknown>;
    }
    async function refresh() {
      let result: PipelineRefresh | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { result = pipelineRefreshSchema.parse(await read('/api/news-refresh', 'POST')); break; }
        catch (cause) { signal.throwIfAborted(); if (attempt === 1) throw cause; await pause(10000); }
      }
      if (!result || result.reason === 'fresh' || result.reason === 'cooldown') return;
      let current = result.job;
      // A lease can be held by a freshness check or a new job not yet visible in MongoDB.
      const waitingForJob = () => !current || (result.reason === 'running' && !activeStages.has(current.stage));
      for (let attempt = 0; waitingForJob() && attempt < 3; attempt++) {
        await pause(2500);
        const latest = await read('/api/pipeline') as { job: unknown };
        current = latest.job ? pipelineJobSchema.parse(latest.job) : null;
      }
      if (!current || waitingForJob()) return;
      setJob(current);
      let saved = current.saved;
      let failures = 0;
      const pollLimit = Math.ceil(Math.max(0, Date.parse(current.deadlineAt) - Date.now()) / 2500) + 24;
      for (let poll = 0; activeStages.has(current.stage) && poll < pollLimit; poll++) {
        await pause(2500);
        try {
          current = pipelineJobSchema.parse(await read('/api/pipeline?id=' + current.id));
          failures = 0;
        } catch (cause) { signal.throwIfAborted(); if (++failures >= 3) throw cause; continue; }
        setJob(current);
        if (current.saved !== saved) { saved = current.saved; router.refresh(); }
      }
      if (activeStages.has(current.stage)) throw new Error('News refresh status timed out');
      router.refresh();
    }
    void refresh().catch(() => {
      if (!signal.aborted) setError('স্বয়ংক্রিয় আপডেটের সঙ্গে সংযোগ করা যায়নি। নতুন খবর বাটন থেকে অগ্রগতি দেখুন বা আবার চেষ্টা করুন।');
    });
    return () => controller.abort();
  }, [router]);

  if (dismissed || (!job && !error)) return null;
  const running = job !== null && activeStages.has(job.stage);
  const progress = job?.stage === 'translating' ? 50 + (job.total ? job.processed / job.total * 50 : 0)
    : job?.stage === 'grouping' ? 35 : job?.stage === 'filtering' ? 20 : 5;
  return <div className="site-container pt-4">
    <Alert role="status" aria-live="polite" className="pr-12">
      <Button variant="ghost" size="icon" aria-label="আপডেট বার্তা বন্ধ করুন" onClick={() => setDismissed(true)} className="absolute right-2 top-2"><X aria-hidden="true" /></Button>
      <AlertDescription className="text-base leading-relaxed">
        {running ? <span className="flex items-center gap-2"><Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />নতুন খবর সংগ্রহ ও অনুবাদ চলছে… {job.total > 0 && banglaNumber.format(job.processed) + '/' + banglaNumber.format(job.total) + 'টির কাজ শেষ। প্রকাশিত ' + banglaNumber.format(job.saved) + 'টি।'}</span>
          : job?.stage === 'completed' ? 'স্বয়ংক্রিয় আপডেট শেষ। ' + banglaNumber.format(job.saved) + 'টি খবর পড়ার জন্য প্রস্তুত।' + (job.mode === 'trending' && job.total < 4 ? ' একাধিক পোর্টালে প্রকাশিত চারটি যোগ্য নতুন খবর পাওয়া যায়নি। বিকল্পের জন্য নতুন খবর বাটন খুলুন।' : '')
          : job?.message}
        {running && <Progress value={progress} aria-label="স্বয়ংক্রিয় খবর তৈরির অগ্রগতি" className="mt-3 h-1" />}
        {error && <p className="mt-2">{error}</p>}
      </AlertDescription>
    </Alert>
  </div>;
}
