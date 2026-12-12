import Link from 'next/link';
import type { Metadata } from 'next';
import { activeCategories, categories, newsQuerySchema } from '@dorpon/shared';
import { NewsFeed } from '@/components/news-feed';
import { Button } from '@/components/ui/button';
import { fetchNews } from '@/lib/api-client';
import { banglaNumber, newsHref } from '@/lib/news-format';
import { JsonLd } from '@/components/json-ld';
import { siteDescription, siteHref, siteName, siteTitle, socialImage } from '@/lib/site-config';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const maxDuration = 120;

function edition(params: Awaited<Props['searchParams']>) {
  const page = newsQuerySchema.shape.page.safeParse(Number(params.page ?? 1)).data ?? 1;
  const category = activeCategories.find(key => key === params.category);
  const sort = params.sort === 'latest' ? 'latest' as const : undefined;
  const q = newsQuerySchema.shape.q.safeParse(params.q).data || undefined;
  const section = q ? 'অনুসন্ধান ফলাফল “' + q + '”' : category ? categories[category] : sort ? 'সর্বশেষ খবর' : undefined;
  const name = (section ?? 'সব খবর') + (page > 1 ? ' — পাতা ' + banglaNumber.format(page) : '');
  return { category, sort, page, q, section, name, url: siteHref(newsHref(category, page, sort, q)) };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { name, section, url, page, q } = edition(await searchParams);
  const title = section || page > 1 ? name + ' | ' + siteName : siteTitle;
  return {
    ...(q ? { robots: { index: false } } : {}),
    title: { absolute: title },
    alternates: { canonical: url, languages: { 'bn-BD': url } },
    openGraph: { type: 'website', locale: 'bn_BD', siteName, title, description: siteDescription, url, images: [socialImage] },
    twitter: { card: 'summary_large_image', title, description: siteDescription, images: [socialImage] },
  };
}

export default async function Home({ searchParams }: Props) {
  const { category, page, sort, q, section, name, url } = edition(await searchParams);
  const { articles, hasMore, limit } = await fetchNews(category, page, sort, q);

  return (
    <main id="main">
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Organization', '@id': siteHref('/#organization'), name: siteName, url: siteHref('/'), logo: { '@type': 'ImageObject', url: siteHref('/brand/logo-mark.png'), width: 512, height: 512 } },
          { '@type': 'WebSite', '@id': siteHref('/#website'), name: siteName, alternateName: 'dorpon', url: siteHref('/'), description: siteDescription, inLanguage: 'bn-BD', publisher: { '@id': siteHref('/#organization') } },
          {
            '@type': 'CollectionPage', '@id': url,
            name,
            description: siteDescription, inLanguage: 'bn-BD', isPartOf: { '@id': siteHref('/#website') },
            mainEntity: { '@type': 'ItemList', itemListElement: articles.map((article, index) => ({
              '@type': 'ListItem', position: (page - 1) * limit + index + 1, name: article.title,
              url: siteHref('/article/' + article.id),
            })) },
          },
        ],
      }} />
      <section className="site-container edition">
        {articles.length === 0 ? (
          <div className="py-14 text-center">
            <h1 className="text-2xl font-bold">{q ? 'এই শিরোনামে কোনো খবর পাওয়া যায়নি' : 'এই পাতায় কোনো খবর নেই'}</h1>
            <Link className="mt-4 inline-block underline" href="/">প্রথম পাতায় ফিরুন</Link>
          </div>
        ) : (
          <NewsFeed articles={articles} section={section || (page > 1 ? name : undefined)} />
        )}
        {(page > 1 || hasMore) && (
          <nav aria-label="খবরের পাতা" className="mt-8 flex items-center justify-center gap-4">
            {page > 1 && <Button asChild variant="outline"><Link href={newsHref(category, page - 1, sort, q)}>আগের পাতা</Link></Button>}
            <span aria-current="page" className="border border-foreground px-4 py-2 text-sm">পাতা {banglaNumber.format(page)}</span>
            {hasMore && page < 1000 && <Button asChild variant="outline"><Link href={newsHref(category, page + 1, sort, q)}>পরের পাতা</Link></Button>}
          </nav>
        )}
      </section>
    </main>
  );
}
