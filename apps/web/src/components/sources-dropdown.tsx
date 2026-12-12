'use client';

import { Newspaper, ChevronDown } from 'lucide-react';
import { newsSources } from '@dorpon/shared';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export function SourcesDropdown() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" aria-label="সংবাদসূত্র" className="h-10 px-0 text-base hover:bg-transparent">
          <Newspaper className="!size-5 sm:hidden" aria-hidden="true" /><span className="hidden sm:inline">সংবাদসূত্র</span><ChevronDown className="hidden sm:block" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" data-lenis-prevent>
        <DropdownMenuLabel className="text-base">মূল সংবাদমাধ্যম</DropdownMenuLabel><DropdownMenuSeparator />
        {newsSources.map((source) => <DropdownMenuItem key={source.domain} asChild><a lang="en" className="min-h-10 cursor-pointer text-sm" href={'https://' + source.domain} target="_blank" rel="noopener noreferrer">{source.name}</a></DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
