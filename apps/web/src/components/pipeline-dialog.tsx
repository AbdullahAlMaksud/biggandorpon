'use client';

import { useState } from 'react';
import { PipelinePanel } from '@/components/pipeline-panel';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

export function PipelineDialog({ canCollect }: { canCollect: boolean }) {
  if (!canCollect) return (
    <Button asChild className="ml-1 h-10 px-2 text-sm font-medium sm:px-4 sm:text-base">
      <a href="/?sort=latest" title="সর্বশেষ প্রকাশিত খবর দেখুন">নতুন খবর</a>
    </Button>
  );
  return <CollectionDialog />;
}

function CollectionDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="ml-1 h-10 px-2 text-sm font-medium sm:px-4 sm:text-base">নতুন খবর</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl gap-0 overflow-y-auto p-0" data-lenis-prevent>
        <DialogHeader className="border-b p-5 pr-12 text-left sm:px-6">
          <DialogTitle className="text-xl">নতুন খবর আনতে চান?</DialogTitle>
          <DialogDescription className="text-base">অনুমোদিত সংবাদমাধ্যম থেকে প্রতিবেদন সংগ্রহ ও বাংলায় অনুবাদ করুন।</DialogDescription>
        </DialogHeader>
        <p className="bg-muted px-5 py-4 text-base leading-relaxed sm:px-6">
          গত ২৪ ঘণ্টায় খবর সংগ্রহ না হলে প্রথম ভিজিটেই কাজ শুরু হয়। নতুন খবর আনতে কয়েক মিনিট লাগতে পারে। এই উইন্ডো বন্ধ করলেও কাজ চলবে।
        </p>
        {open && <PipelinePanel onArticleOpen={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
