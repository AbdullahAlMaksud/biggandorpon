import { articleIdSchema, newsQuerySchema } from '@dorpon/shared';
import { Hono } from 'hono';
import { AppError } from '../middleware/error.middleware.js';
import { findArticle, listNews } from '../services/news.service.js';

export const newsRoutes = new Hono();

newsRoutes.get('/', async (context) => {
  const { category, limit, page, sort, q } = context.req.query();
  const query = newsQuerySchema.safeParse({
    category, sort, q,
    limit: limit === undefined ? undefined : Number(limit),
    page: page === undefined ? undefined : Number(page),
  });
  if (!query.success) throw new AppError(400, 'INVALID_QUERY', 'Invalid news query');

  const news = await listNews(query.data);
  context.header('Cache-Control', 'no-store');
  return context.json(news);
});

newsRoutes.get('/:id', async (context) => {
  const id = articleIdSchema.safeParse(context.req.param('id'));
  if (!id.success) throw new AppError(404, 'ARTICLE_NOT_FOUND', 'Article not found');

  const article = await findArticle(id.data);
  context.header('Cache-Control', 'public, max-age=0, s-maxage=60');
  return context.json(article);
});
