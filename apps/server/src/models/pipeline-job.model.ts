import { Schema, model } from 'mongoose';
import { pipelineStageSchema } from '@dorpon/shared';

const schema = new Schema({
  _id: { type: String, required: true },
  mode: { type: String, enum: ['trending', 'latest'], default: 'trending' },
  fallbackUsed: { type: Boolean, default: false },
  stage: { type: String, enum: pipelineStageSchema.options, required: true },
  startedAt: { type: Date, required: true },
  deadlineAt: { type: Date, required: true },
  nextRunAt: { type: Date, required: true },
  processed: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  saved: { type: Number, default: 0 },
  articleIds: { type: [String], default: [] },
  message: String,
  result: Schema.Types.Mixed,
}, { versionKey: false });
schema.index({ startedAt: -1 });
schema.index({ stage: 1, startedAt: -1 });
export const PipelineJobModel = model('PipelineJob', schema);
