import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import type {
  DependencyCriticality,
  DependencyType,
  ServiceTier,
  UpstreamDependencyItem,
} from '../shared/types.ts';
import { ensureDBConnected, isDatabaseConnected } from './db.ts';
import { ChangeCheck, Dependency, Service } from './models.ts';
import { computeBlastRadius, wouldCreateCycle } from './impact.ts';
import {
  AppError,
  createChangeCheckSchema,
  createDependencySchema,
  createServiceSchema,
  errorHandler,
  normalizeSlug,
  notFoundHandler,
  serviceQuerySchema,
  validateObjectId,
} from './validation.ts';

export interface CreateAppOptions {
  clientOrigin?: string;
  mountNotFound?: boolean;
  isCombinedServer?: boolean;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

export function createApp({
  clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  mountNotFound = true,
  isCombinedServer = false,
}: CreateAppOptions = {}): Express {
  const app = express();

  const allowedOrigins = new Set(
    String(clientOrigin || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  );
  if (process.env.APP_URL) allowedOrigins.add(process.env.APP_URL.trim());
  if (process.env.NODE_ENV !== 'production') {
    allowedOrigins.add('http://localhost:5173');
    allowedOrigins.add('http://localhost:3000');
  }

  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new AppError(403, 'CORS_FORBIDDEN', 'Origin not allowed by CORS policy.'));
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  };

  app.use(isCombinedServer ? '/api' : '/', helmet());
  app.use('/api', cors(corsOptions));
  app.use('/api', express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        error: { code: 'DATABASE_DISCONNECTED', message: 'MongoDB is not connected.', details: [] },
      });
    }
    return res.status(200).json({
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', async (_req, _res, next) => {
    if (_req.path === '/health') {
      return next();
    }
    try {
      await ensureDBConnected();
      return next();
    } catch {
      return next(
        new AppError(
          503,
          'DATABASE_DISCONNECTED',
          'MongoDB is not connected. Configure MONGODB_URI and restart the server.'
        )
      );
    }
  });

  app.get('/api/services', async (req, res, next) => {
    try {
      const parsed = serviceQuerySchema.safeParse(req.query);
      if (!parsed.success) throw parsed.error;

      const { tier, q, missingRunbook } = parsed.data;
      const match: Record<string, unknown> = {};
      if (tier) match.tier = tier;
      if (missingRunbook === 'true') match.runbookUrl = '';
      else if (missingRunbook === 'false') match.runbookUrl = { $ne: '' };

      if (q) {
        const pattern = new RegExp(escapeRegex(q), 'i');
        match.$or = [{ name: pattern }, { slug: pattern }, { ownerName: pattern }];
      }

      const [services, totalServices, criticalCount, missingRunbooksCount, recentChangeChecksCount] =
        await Promise.all([
          Service.aggregate([
            { $match: match },
            {
              $lookup: {
                from: Dependency.collection.name,
                localField: '_id',
                foreignField: 'toServiceId',
                as: 'upstreamEdges',
              },
            },
            {
              $lookup: {
                from: Dependency.collection.name,
                localField: '_id',
                foreignField: 'fromServiceId',
                as: 'downstreamEdges',
              },
            },
            {
              $addFields: {
                upstreamCount: { $size: '$upstreamEdges' },
                downstreamCount: { $size: '$downstreamEdges' },
              },
            },
            { $project: { upstreamEdges: 0, downstreamEdges: 0 } },
            { $sort: { tier: 1, name: 1 } },
          ]),
          Service.countDocuments(),
          Service.countDocuments({ tier: 'critical' }),
          Service.countDocuments({ runbookUrl: '' }),
          ChangeCheck.countDocuments(),
        ]);

      return res.status(200).json({
        services,
        summary: {
          totalServices,
          criticalCount,
          missingRunbooksCount,
          recentChangeChecksCount,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/services', async (req, res, next) => {
    try {
      const parsed = createServiceSchema.safeParse(req.body);
      if (!parsed.success) throw parsed.error;

      const data = parsed.data;
      const slug = normalizeSlug(data.slug || data.name);
      if (!slug || slug.length < 2) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Service slug must contain at least 2 alphanumeric characters.',
          [{ field: 'slug', message: 'Invalid slug' }]
        );
      }

      const envKeys = Array.from(
        new Set(data.envKeys.map((k) => k.trim().toUpperCase()).filter(Boolean))
      );

      const service = await Service.create({
        name: data.name,
        slug,
        tier: data.tier,
        ownerName: data.ownerName,
        ownerEmail: data.ownerEmail,
        runbookUrl: data.runbookUrl,
        description: data.description,
        envKeys,
      });

      return res.status(201).json({ service });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/services/:id', validateObjectId('id'), async (req, res, next) => {
    try {
      const id = getParamId(req);
      const [service, upstreamCount, downstreamCount] = await Promise.all([
        Service.findById(id).lean(),
        Dependency.countDocuments({ toServiceId: id }),
        Dependency.countDocuments({ fromServiceId: id }),
      ]);

      if (!service) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      return res.status(200).json({
        service: { ...service, upstreamCount, downstreamCount },
      });
    } catch (err) {
      return next(err);
    }
  });

  app.delete('/api/services/:id', validateObjectId('id'), async (req, res, next) => {
    try {
      const id = getParamId(req);
      const service = await Service.findById(id);
      if (!service) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      await Promise.all([
        Dependency.deleteMany({ $or: [{ fromServiceId: id }, { toServiceId: id }] }),
        ChangeCheck.deleteMany({ serviceId: id }),
      ]);
      await Service.deleteOne({ _id: id });

      return res.status(200).json({ deletedId: id });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/services/:id/impact', validateObjectId('id'), async (req, res, next) => {
    try {
      const id = getParamId(req);
      const [service, allServices, allDependencies, recentChangeChecks] = await Promise.all([
        Service.findById(id).lean(),
        Service.find().lean(),
        Dependency.find().lean(),
        ChangeCheck.find({ serviceId: id }).sort({ createdAt: -1 }).limit(10).lean(),
      ]);

      if (!service) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      const report = computeBlastRadius(allServices, allDependencies, id);
      if (!report) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      const serviceById = new Map(allServices.map((s) => [String(s._id), s]));
      const upstream: UpstreamDependencyItem[] = allDependencies
        .filter((dep) => String(dep.toServiceId) === String(id))
        .map((dep): UpstreamDependencyItem | null => {
          const fromSvc = serviceById.get(String(dep.fromServiceId));
          if (!fromSvc) return null;
          return {
            dependencyId: String(dep._id),
            serviceId: String(fromSvc._id),
            name: fromSvc.name,
            slug: fromSvc.slug,
            tier: fromSvc.tier as ServiceTier,
            ownerName: fromSvc.ownerName || '',
            runbookUrl: fromSvc.runbookUrl || '',
            type: dep.type as DependencyType,
            criticality: dep.criticality as DependencyCriticality,
          };
        })
        .filter((item): item is UpstreamDependencyItem => item !== null)
        .sort((a, b) => a.name.localeCompare(b.name));

      return res.status(200).json({
        service,
        ...report,
        upstream,
        recentChangeChecks,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/services/:id/change-checks', validateObjectId('id'), async (req, res, next) => {
    try {
      const id = getParamId(req);
      const parsed = createChangeCheckSchema.safeParse(req.body);
      if (!parsed.success) throw parsed.error;

      const [service, allServices, allDependencies] = await Promise.all([
        Service.findById(id).lean(),
        Service.find().lean(),
        Dependency.find().lean(),
      ]);

      if (!service) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      const report = computeBlastRadius(allServices, allDependencies, id);
      if (!report) throw new AppError(404, 'NOT_FOUND', 'Service not found.');

      const changeCheck = await ChangeCheck.create({
        serviceId: id,
        summary: parsed.data.summary,
        affectedCount: report.affectedCount,
        riskScore: report.riskScore,
        riskLevel: report.riskLevel,
        missingOwners: report.missingOwners,
        status: parsed.data.status,
      });

      return res.status(201).json({ changeCheck });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/dependencies', async (_req, res, next) => {
    try {
      const dependencies = await Dependency.find()
        .select('_id fromServiceId toServiceId type criticality createdAt')
        .lean();
      return res.status(200).json({ dependencies });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/dependencies', async (req, res, next) => {
    try {
      const parsed = createDependencySchema.safeParse(req.body);
      if (!parsed.success) throw parsed.error;

      const { fromServiceId, toServiceId, type, criticality } = parsed.data;

      if (fromServiceId === toServiceId) {
        throw new AppError(
          409,
          'SELF_LOOP_DEPENDENCY',
          'A service cannot depend on itself (self-loop rejected).'
        );
      }

      const [fromService, toService] = await Promise.all([
        Service.findById(fromServiceId).lean(),
        Service.findById(toServiceId).lean(),
      ]);

      if (!fromService || !toService) {
        throw new AppError(
          404,
          'NOT_FOUND',
          'Both upstream and downstream services must exist before linking.'
        );
      }

      const [allServices, existingEdges] = await Promise.all([
        Service.find().select('_id slug').lean(),
        Dependency.find().select('fromServiceId toServiceId').lean(),
      ]);

      const slugById = new Map(allServices.map((s) => [String(s._id), s.slug]));
      const cycleResult = wouldCreateCycle(existingEdges, fromServiceId, toServiceId, slugById);

      if (cycleResult.cycle) {
        throw new AppError(
          409,
          'CIRCULAR_DEPENDENCY',
          `Adding this dependency creates a circular dependency cycle (${cycleResult.cyclePath.join(' -> ')}).`,
          [
            {
              field: 'toServiceId',
              message: cycleResult.cyclePath.join(' -> '),
              cyclePath: cycleResult.cyclePath,
            },
          ]
        );
      }

      const dependency = await Dependency.create({ fromServiceId, toServiceId, type, criticality });
      return res.status(201).json({ dependency });
    } catch (err) {
      return next(err);
    }
  });

  app.delete('/api/dependencies/:id', validateObjectId('id'), async (req, res, next) => {
    try {
      const id = getParamId(req);
      const deleted = await Dependency.findByIdAndDelete(id);
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Dependency edge not found.');
      return res.status(200).json({ deletedId: id });
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api', notFoundHandler);
  app.use('/api', errorHandler);

  if (mountNotFound) {
    app.use(notFoundHandler);
    app.use(errorHandler);
  }

  return app;
}
