import { categoryKeys } from '@dorpon/shared';
import { Schema, model } from 'mongoose';

const originalSource = new Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
}, { _id: false });

const schema = new Schema({
  title: { type: String, required: true },
  summary: { type: [String], required: true },
  translation: { type: [String], default: [] },
  body: { type: [Schema.Types.Mixed], default: [] },
  translationVersion: { type: Number, default: 1 },
  coverImages: { type: [new Schema({
    src: { type: String, required: true },
    alt: { type: String, default: '' },
    credit: { type: String, default: '' },
  }, { _id: false })], default: [] },
  translatedSource: { type: originalSource, required: false },
  category: { type: String, enum: categoryKeys, required: true },
  sourceCount: { type: Number, required: true, min: 1 },
  originalSources: { type: [originalSource], required: true },
  publishedDate: { type: Date, required: true },
  evidenceTitle: { type: String, required: true },
  evidenceSnippet: { type: String, default: '' },
  selectionMode: { type: String, enum: ['trending', 'latest'], default: 'trending' },
}, { timestamps: true });

schema.index({ 'translatedSource.url': 1 }, {
  unique: true,
  partialFilterExpression: { 'translatedSource.url': { $type: 'string' } },
});
schema.index({ 'originalSources.url': 1 });
schema.index({ publishedDate: -1 });
schema.index({ sourceCount: -1, publishedDate: -1, _id: -1 });
schema.index({ category: 1, sourceCount: -1, publishedDate: -1, _id: -1 });

export const ArticleModel = model('Article', schema);
