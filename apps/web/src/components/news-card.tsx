import Link from 'next/link';
import { Clock3 } from 'lucide-react';
import { categories, type ArticlePreview } from '@dorpon/shared';
import { banglaNumber, formatNewsDate } from '@/lib/news-format';
import { CoverGallery } from '@/components/cover-gallery';
import { SaveButton } from '@/components/saved-stories';

type Props = { article: ArticlePreview; variant?: 'lead' | 'brief' | 'standard' };

export function NewsCard({ article, variant = 'standard' }: Props) {
  const { id, title, coverImages, excerpt, publishedDate, category, sourceCount } = article;
  const lead = variant === 'lead';
  const brief = variant === 'brief';
  const Heading = lead ? 'h1' : brief ? 'h3' : 'h2';
  return (
    <article className={'story ' + variant}>
      {coverImages.length > 0 && (
        <div className="story-photo">
          <CoverGallery images={coverImages} title={title} compact priority={lead} />
        </div>
      )}
      <div className="story-text">
        <div className="story-meta">
          {!brief && <span className="section-tag">{categories[category]}</span>}
          <time dateTime={publishedDate}>{brief && <Clock3 size={14} />}{formatNewsDate(publishedDate)}</time>
          {lead && sourceCount > 1 && <span>{banglaNumber.format(sourceCount)}টি সংবাদসূত্র</span>}
          {!brief && <SaveButton id={id} title={title} />}
        </div>
        <Heading><Link href={'/article/' + id}>{title}</Link></Heading>
        {!brief && <p>{excerpt}</p>}
      </div>
    </article>
  );
}
