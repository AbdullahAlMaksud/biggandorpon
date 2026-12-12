import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { categories, articleIdSchema, looksUntranslated } from '@dorpon/shared';
import { fetchArticle } from '@/lib/api-client';
import { banglaNumber, formatNewsDate } from '@/lib/news-format';
import { Button } from '@/components/ui/button';
import { SaveButton } from '@/components/saved-stories';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CoverGallery } from '@/components/cover-gallery';
import { ArticleBody } from '@/components/article-body';
import { JsonLd } from '@/components/json-ld';
import { ReadingProgress } from '@/components/reading-progress';
import { siteHref, siteName, socialImage } from '@/lib/site-config';
import { articleDescription } from '@/lib/article-seo';

type Props = { params: Promise<{ id: string }> };

export const maxDuration = 120;

const loadArticle = cache(async (id: string) => {
  const parsed = articleIdSchema.safeParse(id);
  if (!parsed.success) notFound();
  const article = await fetchArticle(parsed.data);
  if (!article) notFound();
  return article;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = await loadArticle((await params).id);
  const url = siteHref('/article/' + article.id);
  const description = articleDescription(article);
  const images = article.coverImages.length > 0
    ? article.coverImages.map((image) => ({ url: image.src, alt: image.alt || article.title })) : [socialImage];
  return {
    title: article.title, description,
    alternates: { canonical: url, languages: { 'bn-BD': url } },
    openGraph: {
      type: 'article', locale: 'bn_BD', siteName, title: article.title, description,
      url, publishedTime: article.publishedDate, modifiedTime: article.modifiedDate ?? article.publishedDate, section: categories[article.category], images,
    },
    twitter: { card: 'summary_large_image', title: article.title, description, images },
  };
}

export default async function ArticlePage({ params }: Props) {
  const article = await loadArticle((await params).id);
  return (
    <main id="main" className="site-container article-reader pb-20 pt-8 sm:pt-12">
      <ReadingProgress />
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'NewsArticle', '@id': siteHref('/article/' + article.id + '#article'),
            headline: article.title, description: articleDescription(article), inLanguage: 'bn-BD', articleSection: categories[article.category],
            url: siteHref('/article/' + article.id), mainEntityOfPage: siteHref('/article/' + article.id),
            datePublished: article.publishedDate, isAccessibleForFree: true,
            dateModified: article.modifiedDate ?? article.publishedDate,
            image: article.coverImages.length > 0 ? article.coverImages.map(({ src }) => src) : [siteHref(socialImage.url)],
            publisher: { '@type': 'Organization', name: siteName, url: siteHref('/'), logo: { '@type': 'ImageObject', url: siteHref('/brand/logo-mark.png'), width: 512, height: 512 } },
            creditText: 'এই প্রতিবেদনটি কৃত্রিম বুদ্ধিমত্তার সহায়তায় বাংলায় অনূদিত। মূল প্রতিবেদনের সূত্র নিচে দেওয়া আছে।',
            translator: { '@type': 'Organization', name: siteName, url: siteHref('/') },
            citation: article.originalSources.map(({ url }) => url),
            ...(article.translatedSource ? {
              isBasedOn: article.translatedSource.url,
              translationOfWork: { '@type': 'NewsArticle', url: article.translatedSource.url, publisher: { '@type': 'Organization', name: article.translatedSource.name } },
            } : {}),
          },
          {
            '@type': 'BreadcrumbList', itemListElement: [
              { '@type': 'ListItem', position: 1, name: siteName, item: siteHref('/') },
              { '@type': 'ListItem', position: 2, name: article.title, item: siteHref('/article/' + article.id) },
            ],
          },
        ],
      }} />
      <article>
        <header>
          <div className="story-meta">
            <Link className="section-tag" href={'/?category=' + article.category}>{categories[article.category]}</Link>
            <time dateTime={article.publishedDate}>{formatNewsDate(article.publishedDate)}</time>
            <span>{banglaNumber.format(article.sourceCount)}টি সংবাদসূত্র</span>
            <SaveButton id={article.id} title={article.title} />
          </div>
          <h1 className="mt-3 text-[2rem] font-bold leading-snug sm:text-[2.75rem]">{article.title}</h1>
        </header>
        {article.coverImages.length > 0 && (
          <div className="mt-8">
            <CoverGallery priority images={article.coverImages} title={article.title} sourceName={article.translatedSource?.name} />
          </div>
        )}
        <Alert role="note" aria-label="অনুবাদ সম্পর্কে" className="mt-8 border-l-2 border-l-input bg-muted">
          <AlertDescription className="text-base leading-relaxed text-muted-foreground">
            {article.translation.length > 0
              ? 'এই প্রতিবেদনটি কৃত্রিম বুদ্ধিমত্তার সহায়তায় বাংলায় অনুবাদ করা হয়েছে। অনুবাদে ভুল বা অর্থগত অসংগতি থাকতে পারে।'
              : 'এই লেখাটি কৃত্রিম বুদ্ধিমত্তার সহায়তায় তৈরি বাংলা সারাংশ।'}
            {article.translation.some(looksUntranslated) && ' এই প্রতিবেদনের কিছু অংশ ইংরেজিতে রয়ে গেছে।'}
            {article.translatedSource && (
              <a className="text-link ml-1 text-foreground" href={article.translatedSource.url}>
                মূল প্রতিবেদন পড়ুন
              </a>
            )}
          </AlertDescription>
        </Alert>
        <ArticleBody body={article.body} fallback={article.translation.length > 0 ? article.translation : article.summary} />
        <Separator />
        <section aria-labelledby="sources" className="pt-7">
          <h2 id="sources" className="mb-4 text-xl font-semibold">মূল সংবাদসূত্র</h2>
          <ul className="flex flex-wrap gap-2">
            {article.originalSources.map((source) => (
              <li key={source.url}>
                <Button asChild variant="outline"><a href={source.url} lang="en">{source.name}</a></Button>
              </li>
            ))}
          </ul>
        </section>
      </article>
    </main>
  );
}
