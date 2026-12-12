import { sourceSchema, newsSources } from '@dorpon/shared';
import type { SourceInput } from '@dorpon/shared';
import { SourceModel } from '../models/source.model.js';
import { AppError, isDuplicateKey } from '../middleware/error.middleware.js';
import { normalizeFeedUrl } from './feed-http.js';

export async function addSource(input: SourceInput) {
  let url: string;
  try {
    url = normalizeFeedUrl(input.url);
  } catch {
    throw new AppError(400, 'INVALID_FEED_URL', 'Use a public feed hostname and the default HTTP(S) port');
  }

  const approved = newsSources.find((source) => source.url === url);
  if (!approved) throw new AppError(400, 'SOURCE_NOT_ALLOWED', 'Only approved feeds can be registered.');
  try {
    const source = await SourceModel.create({ name: approved.name, url, isActive: true });
    return sourceSchema.parse({ id: source.id, name: source.name, url: source.url, isActive: source.isActive });
  } catch (error) {
    if (isDuplicateKey(error)) throw new AppError(409, 'SOURCE_EXISTS', 'This feed URL is already registered');
    throw error;
  }
}
