import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'PROMPT_BLOCKED',
  'UNAUTHORIZED',
  'INVALID_API_KEY',
  'FORBIDDEN',
  'NOT_FOUND',
  'QUOTA_EXCEEDED',
  'RATE_LIMITED',
  'ALL_PROVIDERS_FAILED',
  'GATEWAY_TIMEOUT',
  'INTERNAL_ERROR',
]);

export const ErrorDetailSchema = z.object({
  field: z.string(),
  issue: z.string(),
});

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(),
    details: z.array(ErrorDetailSchema).optional(),
  }),
});

export const HealthResponseSchema = z.object({
  data: z.object({
    status: z.enum(['ok', 'degraded']),
    db: z.enum(['ok', 'down']),
    redis: z.enum(['ok', 'down']),
    timestamp: z.string(),
  }),
  meta: z.null().optional(),
});

