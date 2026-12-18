import type { NextFunction, Request, Response } from 'express';
import { ZodError, z } from 'zod';
import type { ApiErrorDetail } from '../shared/types.ts';

export const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export function normalizeSlug(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const safeRunbookUrlSchema = z
  .string()
  .trim()
  .max(300, 'Runbook URL must be 300 characters or fewer')
  .refine(
    (value) => {
      if (value === '') return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Runbook URL must be a valid http:// or https:// URL' }
  );

const safeEmailSchema = z
  .string()
  .trim()
  .lowercase()
  .max(120, 'Owner email must be 120 characters or fewer')
  .refine((value) => value === '' || z.string().email().safeParse(value).success, {
    message: 'Owner email must be a valid email address',
  });

export const createServiceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Service name must be at least 2 characters')
      .max(80, 'Service name must be 80 characters or fewer'),
    slug: z.string().trim().max(80, 'Slug must be 80 characters or fewer').optional(),
    tier: z.enum(['critical', 'standard', 'internal']).default('standard'),
    ownerName: z
      .string()
      .trim()
      .max(80, 'Owner name must be 80 characters or fewer')
      .optional()
      .default(''),
    ownerEmail: safeEmailSchema.optional().default(''),
    runbookUrl: safeRunbookUrlSchema.optional().default(''),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be 500 characters or fewer')
      .optional()
      .default(''),
    envKeys: z.array(z.string().trim().min(1).max(80)).max(50).optional().default([]),
  })
  .strict();

export const createDependencySchema = z
  .object({
    fromServiceId: z
      .string()
      .regex(OBJECT_ID_REGEX, 'fromServiceId must be a valid 24-character ObjectId'),
    toServiceId: z
      .string()
      .regex(OBJECT_ID_REGEX, 'toServiceId must be a valid 24-character ObjectId'),
    type: z.enum(['http', 'queue', 'db', 'env']),
    criticality: z.enum(['hard', 'soft']).default('hard'),
  })
  .strict();

export const createChangeCheckSchema = z
  .object({
    summary: z
      .string()
      .trim()
      .min(3, 'Change summary must be at least 3 characters')
      .max(280, 'Change summary must be 280 characters or fewer'),
    status: z.enum(['pending', 'approved', 'blocked']).default('pending'),
  })
  .strict();

export const serviceQuerySchema = z
  .object({
    tier: z.enum(['critical', 'standard', 'internal']).optional(),
    q: z.string().trim().max(100).optional(),
    missingRunbook: z.enum(['true', 'false']).optional(),
  })
  .strict();

export class AppError extends Error {
  statusCode: number;
  code: string;
  details: ApiErrorDetail[];

  constructor(statusCode: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function validateObjectId(paramName = 'id') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const raw = req.params[paramName];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value || !OBJECT_ID_REGEX.test(value)) {
      return next(
        new AppError(
          400,
          'INVALID_OBJECT_ID',
          `Parameter '${paramName}' must be a valid 24-character MongoDB ObjectId.`
        )
      );
    }
    return next();
  };
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} was not found.`));
}

interface MongoLikeError {
  name?: string;
  code?: number;
  type?: string;
  message?: string;
  keyPattern?: Record<string, unknown>;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          field: issue.path.join('.') || 'body',
          message: issue.message,
        })),
      },
    });
  }

  const errObj = (err && typeof err === 'object' ? err : {}) as MongoLikeError;

  if (errObj.name === 'CastError') {
    return res.status(400).json({
      error: { code: 'INVALID_OBJECT_ID', message: 'Invalid identifier format.', details: [] },
    });
  }

  if (errObj.code === 11000) {
    const keys = Object.keys(errObj.keyPattern || {});
    const label = keys.length > 0 ? keys.join(', ') : 'resource';
    return res.status(409).json({
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: `A record with this ${label} already exists.`,
        details: keys.map((field) => ({ field, message: 'Already exists' })),
      },
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details || [] },
    });
  }

  if (errObj.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'Malformed JSON request payload.', details: [] },
    });
  }

  if (errObj.type === 'entity.too.large' || (err as { status?: number })?.status === 413) {
    return res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds the 100kb limit.', details: [] },
    });
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    console.error('[BlastRadius] Unhandled error:', err);
  }

  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProd
        ? 'An unexpected internal server error occurred.'
        : errObj.message || 'An unexpected internal server error occurred.',
      details: [],
    },
  });
}
