'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { pipelineJobSchema, articlePreviewSchema } from '@dorpon/shared';
import type { PipelineJob, ArticlePreview, PipelineMode } from '@dorpon/shared';
import { banglaNumber } from '@/lib/news-format';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription } from '@/components/ui/alert';

const steps = [
  { key: 'scraping', label: 'খবর সংগ্রহ' },
  { key: 'filtering', label: 'খবর বাছাই' },
  { key: 'grouping', label: 'একই ঘটনার খবর মেলানো' },
  { key: 'translating', label: 'পূর্ণ বাংলা অনুবাদ' },
];
const activeStages = new Set(steps.map(({ key }) => key));

export function PipelinePanel({ onArticleOpen }: { onArticleOpen?: () => void }) {
  const router = useRouter();
  const [job, setJob] = useState<PipelineJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [articles, setArticles] = useState<ArticlePreview[]>([]);
  const [now, setNow] = useState(Date.now());
  const saved = useRef(0);
  const running = job !== null && activeStages.has(job.stage);
  const remaining = job ? Math.max(0, Math.ceil((Date.parse(job.nextRunAt) - now) / 1000)) : 0;
  const displayedSteps = job?.mode === 'latest' ? steps.filter(({ key }) => key !== 'grouping') : steps;
  const activeStep = displayedSteps.findIndex(({ key }) => key === job?.stage);
  const fallbackAvailable = job?.mode === 'trending' && !job.fallbackUsed &&
    ['completed', 'failed', 'timed-out'].includes(job.stage) && job.saved < 4;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch('/api/pipeline', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message ?? 'অগ্রগতি দেখা যাচ্ছে না।');
        const next = data.job ? pipelineJobSchema.parse(data.job) : null;
        if (cancelled) return;
        setMessage('');
        setJob((current) => current && next && Date.parse(current.startedAt) > Date.parse(next.startedAt) ? current : next);
        setArticles((data.articles ?? []).map((article: unknown) => articlePreviewSchema.parse(article)));
        if (next && next.saved !== saved.current) {
          saved.current = next.saved;
          router.refresh();
        }
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : 'সংযোগ করা যায়নি।');
      } finally {
        if (!cancelled) timer = setTimeout(poll, 2500);
      }
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [router]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function start(mode: PipelineMode = 'trending') {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, ...(mode === 'latest' && job ? { parentJobId: job.id } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? 'খবর সংগ্রহ শুরু করা যায়নি।');
      const next = pipelineJobSchema.parse(data);
      saved.current = 0;
      setJob(next);
      setArticles([]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'রান শুরু করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  const progress = job?.stage === 'completed' ? 100
    : job?.stage === 'translating' ? 50 + (job.total > 0 ? job.processed / job.total * 50 : 0)
    : Math.max(0, activeStep) * 15;

  return (
    <Card className="border-0">
      <CardContent className="p-5 sm:p-6">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-semibold">নতুন খবর আনুন</h2>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-muted-foreground">
              গত ২৪ ঘণ্টায় একাধিক সংবাদমাধ্যমে প্রকাশিত সর্বোচ্চ ৪টি খবর, সম্পূর্ণ বাংলায়।
            </p>
          </div>
          <Button type="button" onClick={() => void start()}
            disabled={busy || running || remaining > 0} className="h-11 shrink-0 border border-foreground px-5 text-base">
            {(busy || running) && <Loader2 className="animate-spin" aria-hidden="true" />}
            {busy ? 'শুরু হচ্ছে…' : running ? 'খবর তৈরি হচ্ছে…' : 'সংগ্রহ ও অনুবাদ শুরু করুন'}
          </Button>
        </div>

        {job && (
          <div className="mt-5">
            <Separator className="mb-5" />
            <ol aria-label="খবর সংগ্রহের ধাপ" className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
              {displayedSteps.map((step, index) => {
                const complete = (job.stage === 'completed' && (step.key !== 'translating' || job.total > 0)) || (activeStep > index);
                const current = step.key === job.stage;
                return (
                  <li key={step.key} aria-current={current ? 'step' : undefined}
                    className={'flex items-center gap-2 ' + (current ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                    {complete && <Check className="size-3.5" aria-hidden="true" />}
                    {step.label}
                  </li>
                );
              })}
            </ol>
            {running && <Progress value={progress} aria-label="খবর তৈরির অগ্রগতি" className="mt-4 h-1" />}
            <div role="status" aria-live="polite" className="mt-4 text-base leading-relaxed">
              {running && (job.stage === 'translating'
                ? banglaNumber.format(job.processed) + '/' + banglaNumber.format(job.total) + 'টি খবরের কাজ শেষ। অনুবাদ চলছে…'
                : 'ধাপে ধাপে কাজ চলছে। প্রস্তুত হলেই খবরগুলো নিচে দেখা যাবে।')}
              {job.stage === 'completed' && job.mode === 'trending' && (
                job.total < 4
                  ? 'একাধিক পোর্টালে প্রকাশিত ৪টি যোগ্য নতুন খবর পাওয়া যায়নি। পাওয়া গেছে ' + banglaNumber.format(job.total) +
                    'টি, প্রস্তুত হয়েছে ' + banglaNumber.format(job.saved) + 'টি।'
                  : banglaNumber.format(job.saved) + 'টি খবর প্রস্তুত।' +
                    (job.saved < 4 ? ' কিছু প্রতিবেদনের পূর্ণ লেখা সংগ্রহ বা অনুবাদ করা যায়নি।' : ' নিচের তালিকায় পড়ুন।')
              )}
              {job.stage === 'completed' && job.mode === 'latest' && (
                banglaNumber.format(job.saved) + 'টি সর্বশেষ খবর পড়ার জন্য প্রস্তুত।' +
                (job.saved < 6 ? ' ছয়টি পোর্টালের সবগুলো থেকে সম্পূর্ণ খবর প্রস্তুত করা যায়নি।' : '') +
                ((job.result?.unchangedArticles ?? 0) > 0 ? ' আগে অনুবাদ করা খবরও এই তালিকায় আছে।' : '')
              )}
              {(job.stage === 'failed' || job.stage === 'timed-out') && (job.message === 'সার্ভার বন্ধ হচ্ছে।'
                ? 'সার্ভার পুনরায় চালু করার সময় সংগ্রহ থেমে গেছে। আবার চেষ্টা করুন।' : job.message)}
            </div>

            {fallbackAvailable && (
              <Alert role="note" className="mt-4">
                <AlertDescription className="text-base leading-relaxed text-muted-foreground">
                  একাধিক পোর্টাল ও ২৪ ঘণ্টার শর্ত বাদ দিয়ে প্রতি পোর্টালের সর্বশেষ একটি করে প্রতিবেদন নিতে পারেন।
                </AlertDescription>
                <Button type="button" variant="outline" disabled={busy || running} onClick={() => void start('latest')}
                  className="mt-4 h-auto min-h-11 whitespace-normal py-2 text-base">
                  {busy ? 'শুরু হচ্ছে…' : 'প্রতি পোর্টাল থেকে সর্বশেষ খবর নিন'}
                </Button>
              </Alert>
            )}
            {job.mode === 'latest' && (job.result?.unavailableSources.length ?? 0) > 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                যেসব উৎসের সর্বশেষ খবর প্রস্তুত করা যায়নি — {job.result?.unavailableSources.join(', ')}।
              </p>
            )}
            {!running && remaining > 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                আবার খবর সংগ্রহ করা যাবে {banglaNumber.format(Math.floor(remaining / 60))} মিনিট {banglaNumber.format(remaining % 60)} সেকেন্ড পরে।
              </p>
            )}
            {articles.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="text-link w-fit cursor-pointer">
                  এবারের {banglaNumber.format(articles.length)}টি খবর
                </summary>
                <ul className="mt-3 space-y-2 text-base">
                  {articles.map((article) => (
                    <li key={article.id}>
                      <Link className="text-link" href={'/article/' + article.id} onClick={onArticleOpen}>{article.title}</Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {message && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription className="text-base">{message}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
