import { Fragment, type ReactNode } from 'react';
import type { ArticleBlock, InlineText } from '@dorpon/shared';
import { CoverGallery } from '@/components/cover-gallery';

function InlineContent({ content }: { content: InlineText[] }) {
  return content.map((run, index) => {
    let node: ReactNode = run.text.split('\n').map((line, lineIndex) => (
      <Fragment key={lineIndex}>{lineIndex > 0 && <br />}{line}</Fragment>
    ));
    for (const mark of run.marks) {
      switch (mark) {
        case 'bold': node = <strong>{node}</strong>; break;
        case 'italic': node = <em>{node}</em>; break;
        case 'code': node = <code>{node}</code>; break;
        case 'sup': node = <sup>{node}</sup>; break;
        case 'sub': node = <sub>{node}</sub>; break;
        case 'quote': node = <q>{node}</q>; break;
      }
    }
    return <span key={index}>{run.href ? <a href={run.href}>{node}</a> : node}</span>;
  });
}

function BodyBlock({ block }: { block: ArticleBlock }) {
  switch (block.type) {
    case 'callout':
      return <aside className="article-callout" role="note" aria-label="বিশেষ তথ্য">{block.blocks.map((child, index) => <BodyBlock key={index} block={child} />)}</aside>;
    case 'heading': {
      const Heading = ('h' + block.level) as 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      return <Heading><InlineContent content={block.content} /></Heading>;
    }
    case 'paragraph':
      return <p><InlineContent content={block.content} /></p>;
    case 'quote':
      return (
        <blockquote>
          {block.paragraphs.map((paragraph, index) => <p key={index}><InlineContent content={paragraph} /></p>)}
          {block.attribution.length > 0 && <cite><InlineContent content={block.attribution} /></cite>}
        </blockquote>
      );
    case 'list': {
      const items = block.items.map((item, index) => (
        <li key={index}>
          <InlineContent content={item.content} />
          {item.children.map((child, childIndex) => <BodyBlock key={childIndex} block={child} />)}
        </li>
      ));
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case 'image':
      return (
        <div className="my-8">
          <CoverGallery images={[{ src: block.src, alt: block.alt, credit: '' }]} title={block.alt} hideCaption />
          {block.caption.length > 0 && (
            <p className="!mt-3 !text-base text-muted-foreground"><InlineContent content={block.caption} /></p>
          )}
        </div>
      );
    case 'table':
      return (
        <div className="my-8 overflow-x-auto">
          <table>
            {block.caption.length > 0 && <caption><InlineContent content={block.caption} /></caption>}
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, cellIndex) => {
                    const Cell = cell.header ? 'th' : 'td';
                    return <Cell key={cellIndex} colSpan={cell.colSpan} rowSpan={cell.rowSpan}><InlineContent content={cell.content} /></Cell>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'code':
      return <pre><code>{block.text}</code></pre>;
    case 'divider':
      return <hr />;
  }
}

export function ArticleBody({ body, fallback }: { body: ArticleBlock[]; fallback: string[] }) {
  return (
    <div className="article-body py-10" data-reading-body>
      {body.length > 0
        ? body.map((block, index) => <BodyBlock key={index} block={block} />)
        : fallback.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>
  );
}
