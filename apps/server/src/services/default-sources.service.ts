import { newsSources } from '@dorpon/shared';
import { SourceModel } from '../models/source.model.js';

export async function seedDefaultSources() {
  await SourceModel.updateMany({ url: { $nin: newsSources.map(({ url }) => url) }, isActive: true }, { $set: { isActive: false } });
  const now = new Date();
  const operations = newsSources.map(({ name, url }) => {
    return {
      updateOne: {
        filter: { url },
        update: { $set: { name }, $setOnInsert: { isActive: true, createdAt: now, updatedAt: now } },
        upsert: true,
      },
    };
  });

  const { upsertedCount, matchedCount } = await SourceModel.bulkWrite(operations, { timestamps: false });
  console.info('RSS sources ready. Added %d, already present %d.', upsertedCount, matchedCount);
}
