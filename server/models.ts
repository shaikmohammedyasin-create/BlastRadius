import mongoose, { type InferSchemaType, type Model } from 'mongoose';

const serviceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    tier: {
      type: String,
      enum: ['critical', 'standard', 'internal'],
      default: 'standard',
      index: true,
    },
    ownerName: { type: String, trim: true, default: '', maxlength: 80 },
    ownerEmail: { type: String, trim: true, lowercase: true, default: '', maxlength: 120 },
    runbookUrl: { type: String, trim: true, default: '', maxlength: 300 },
    description: { type: String, trim: true, default: '', maxlength: 500 },
    envKeys: { type: [String], default: [] },
  },
  { timestamps: true, versionKey: false }
);

const dependencySchema = new mongoose.Schema(
  {
    fromServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
      index: true,
    },
    toServiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
      index: true,
    },
    type: { type: String, enum: ['http', 'queue', 'db', 'env'], required: true },
    criticality: { type: String, enum: ['hard', 'soft'], default: 'hard', required: true },
  },
  { timestamps: true, versionKey: false }
);

dependencySchema.index({ fromServiceId: 1, toServiceId: 1 }, { unique: true });

const changeCheckSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
      index: true,
    },
    summary: { type: String, required: true, trim: true, minlength: 3, maxlength: 280 },
    affectedCount: { type: Number, required: true, min: 0 },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    riskLevel: { type: String, enum: ['low', 'medium', 'high'], required: true },
    missingOwners: { type: [String], default: [] },
    status: { type: String, enum: ['pending', 'approved', 'blocked'], default: 'pending' },
  },
  { timestamps: true, versionKey: false }
);

changeCheckSchema.index({ serviceId: 1, createdAt: -1 });

export type ServiceDocument = InferSchemaType<typeof serviceSchema> & {
  _id: mongoose.Types.ObjectId;
};
export type DependencyDocument = InferSchemaType<typeof dependencySchema> & {
  _id: mongoose.Types.ObjectId;
};
export type ChangeCheckDocument = InferSchemaType<typeof changeCheckSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Service: Model<ServiceDocument> =
  (mongoose.models.Service as Model<ServiceDocument>) ||
  mongoose.model<ServiceDocument>('Service', serviceSchema);

export const Dependency: Model<DependencyDocument> =
  (mongoose.models.Dependency as Model<DependencyDocument>) ||
  mongoose.model<DependencyDocument>('Dependency', dependencySchema);

export const ChangeCheck: Model<ChangeCheckDocument> =
  (mongoose.models.ChangeCheck as Model<ChangeCheckDocument>) ||
  mongoose.model<ChangeCheckDocument>('ChangeCheck', changeCheckSchema);
