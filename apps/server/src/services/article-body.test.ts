import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArticlePage } from './article-content.service.js';
import { articlePlainText, articleTextSegments } from '@dorpon/shared';
import { extractArticleBody } from './article-body.service.js';

const reporting = 'Researchers measured the signal carefully and reported the uncertainty. '.repeat(25);
const articleUrl = 'https://www.example.com/science/report';

test('keeps source heading levels, emphasis, links, quotations and attribution', () => {
  const body = extractArticleBody(`<article>
    <h1>Source title</h1><p>${reporting}</p><h2>Discovery</h2><h3>Evidence</h3>
    <p>A <strong>strong</strong> result with <em>uncertainty</em> and
      <a href="/research">research</a>.<br>Next line.</p>
    <blockquote><p>First quotation.</p><p>Second quotation.</p><footer>Researcher</footer></blockquote>
  </article>`, articleUrl);
  assert.deepEqual(body.filter((block) => block.type === 'heading').map((block) => block.level), [2, 3]);
  const paragraph = body.find((block) => block.type === 'paragraph' && block.content.some((run) => run.marks.includes('bold')));
  assert.ok(paragraph?.type === 'paragraph');
  assert.ok(paragraph.content.some((run) => run.marks.includes('italic')));
  assert.ok(paragraph.content.some((run) => run.href === 'https://www.example.com/research'));
  assert.ok(paragraph.content.some((run) => run.text === '\n'));
  const quote = body.find((block) => block.type === 'quote');
  assert.ok(quote?.type === 'quote');
  assert.equal(quote.paragraphs.length, 2);
  assert.equal(quote.attribution.map((run) => run.text).join(''), 'Researcher');
  assert.equal(quote.paragraphs.flat().some((run) => run.text.includes('Researcher')), false);
});

test('retains nested list numbering, figures, tables and source code', () => {
  const body = extractArticleBody(`<article><p>${reporting}</p>
    <ol start="3"><li>First<ul><li>Nested</li></ul></li><li>Second</li></ol>
    <figure><img src="/image.jpg" alt="Experiment"><figcaption>Image credit</figcaption></figure>
    <table><caption>Measurements</caption><tr><th colspan="2">Signal</th></tr><tr><td>1</td><td>2</td></tr></table>
    <pre><code>const sample = 42;</code></pre><hr>
  </article>`, articleUrl);
  const list = body.find((block) => block.type === 'list');
  assert.ok(list?.type === 'list');
  assert.equal(list.start, 3);
  assert.equal(list.items[0]?.children[0]?.ordered, false);
  assert.equal(list.items[0]?.content.map((run) => run.text).join(''), 'First');
  assert.ok(body.some((block) => block.type === 'image' && block.src === 'https://www.example.com/image.jpg'));
  const table = body.find((block) => block.type === 'table');
  assert.ok(table?.type === 'table' && table.rows[0]?.[0]?.header);
  assert.equal(table.rows[0]?.[0]?.colSpan, 2);
  assert.ok(body.some((block) => block.type === 'code' && block.text === 'const sample = 42;'));
  assert.ok(body.some((block) => block.type === 'divider'));
});

test('excludes publisher utility controls, adverts, author cards and related stories', () => {
  const body = extractArticleBody(`<main><p>Outside the report</p><article><div class="article__body">
    <div id="utility-bar"><h2>Share controls</h2></div><p>${reporting}</p>
    <div class="content-widget"><h3>Unrelated award</h3></div>
    <div class="related-list"><h2>Other stories</h2></div>
    <div class="author-card"><p>Author biography</p></div>
    <h2>Actual findings</h2></div></article></main>`, articleUrl);
  const text = articlePlainText(body).join(' ');
  assert.ok(text.includes('Actual findings'));
  for (const unwanted of ['Outside the report', 'Share controls', 'Unrelated award', 'Other stories', 'Author biography']) {
    assert.equal(text.includes(unwanted), false);
  }
});

test('collects interleaved Quanta sections and pull quotes in source order', () => {
  const body = extractArticleBody(`<main><h2>Share</h2><div class="has-tombstone">
    <div class="acf-content"><div class="post__content wysiwyg"><p>${reporting}</p><h2>First section</h2></div></div>
    <figure><img src="/figure.jpg"><figcaption>Caption</figcaption></figure>
    <div class="acf-content"><div class="post__content wysiwyg"><h2>Second section</h2>
      <aside><div class="post__aside__pullquote"><div class="pullquote"><p>Original quotation.</p></div>
        <cite><p>Scientist</p></cite></div></aside><p>Conclusion.</p></div></div>
    <div class="post__footer"><h2>Comments</h2></div></div></main>`, 'https://www.quantamagazine.org/report/');
  assert.deepEqual(body.map((block) => block.type), ['paragraph', 'heading', 'image', 'heading', 'quote', 'paragraph']);
  const text = articlePlainText(body).join(' ');
  assert.ok(text.includes('Original quotation.') && text.includes('Scientist'));
  assert.equal(text.includes('Comments') || text.includes('Share'), false);
});

test('preserves fact boxes as callouts while excluding video carousels and ads', () => {
  const body = extractArticleBody(`<article><p>${reporting}</p>
    <div class="boxout fancy-box"><div class="boxout__title">QUICK FACTS</div>
      <div class="boxout__body"><p><strong>Name:</strong> Ancient sculpture</p><ul><li>Stone</li></ul></div></div>
    <div data-jwp-carousel><p>Latest Videos From</p><p>Live Science</p><p>Watch full video here:</p></div>
    <div class="video-player"><p>Sponsored video</p><video></video></div>
    <div class="ad-container"><p>Advertisement</p></div>
    <p>Researchers analyzed the video recording of the experiment.</p>
  </article>`, articleUrl);
  const callout = body.find((block) => block.type === 'callout');
  assert.ok(callout?.type === 'callout');
  assert.deepEqual(callout.blocks.map((block) => block.type), ['paragraph', 'paragraph', 'list']);
  assert.ok(articleTextSegments([callout]).some((run) => run.text.includes('Ancient sculpture')));
  const text = articlePlainText(body).join(' ');
  for (const unwanted of ['Latest Videos', 'Live Science', 'Watch full', 'Sponsored video', 'Advertisement']) assert.equal(text.includes(unwanted), false);
  assert.ok(text.includes('video recording of the experiment'));
});


test('uses full publisher text when the rich article stops early', () => {
  const full = reporting + reporting + 'The final sentence.';
  const html = '<article><p>' + reporting + '</p></article><script type="application/ld+json">' +
    JSON.stringify({ articleBody: full }) + '</script>';
  assert.deepEqual(articlePlainText(parseArticlePage(html, articleUrl).body), [full]);
});

test('removes escaped iframe markup before translation', () => {
  const html = '<article><p>' + reporting + '</p><p>&lt;iframe src="abc"&gt;&lt;/iframe&gt;</p></article>';
  assert.equal(articlePlainText(parseArticlePage(html, articleUrl).body).length, 1);
});
