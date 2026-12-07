import { z } from 'zod';

export const SUPPORTED_MODELS = [
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4.1',
  'gpt-4.1-mini',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'mistral-small-latest',
  'mistral-medium-latest',
  'mistral-large-latest',
] as const;

export const MAX_DAILY_TOKEN_QUOTA = 100_000_000;

export const SupportedModelSchema = z.enum(SUPPORTED_MODELS);

export const ApiKeyIdParamSchema = z.object({
  id: z.string().uuid('API key ID must be a valid UUID.'),
});

export const AllowedModelsSchema = z
  .array(SupportedModelSchema)
  .min(1, 'allowed_models must not be empty; use null for unrestricted access.')
  .max(SUPPORTED_MODELS.length)
  .transform((models) => Array.from(new Set(models)))
  .nullable();

const ApiKeyNameSchema = z
  .string({ required_error: 'Name is required.' })
  .trim()
  .min(1, 'Name is required.')
  .max(100, 'Name must be at most 100 characters.');

const DailyTokenQuotaSchema = z
  .number({ invalid_type_error: 'daily_token_quota must be an integer.' })
  .int('daily_token_quota must be an integer.')
  .min(1, 'daily_token_quota must be at least 1.')
  .max(MAX_DAILY_TOKEN_QUOTA, `daily_token_quota must not exceed ${MAX_DAILY_TOKEN_QUOTA}.`);

const CacheThresholdSchema = z
  .number({ invalid_type_error: 'cache_threshold must be a number.' })
  .min(0.8, 'cache_threshold must be at least 0.80.')
  .max(0.99, 'cache_threshold must be at most 0.99.');

export const CreateApiKeyRequestSchema = z.object({
  name: ApiKeyNameSchema,
  daily_token_quota: DailyTokenQuotaSchema.optional(),
  cache_enabled: z.boolean().optional(),
  cache_threshold: CacheThresholdSchema.optional(),
  allowed_models: AllowedModelsSchema.optional(),
});

export const UpdateApiKeyRequestSchema = z
  .object({
    name: ApiKeyNameSchema.optional(),
    daily_token_quota: DailyTokenQuotaSchema.optional(),
    cache_enabled: z.boolean().optional(),
    cache_threshold: CacheThresholdSchema.optional(),
    allowed_models: AllowedModelsSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.daily_token_quota !== undefined ||
      data.cache_enabled !== undefined ||
      data.cache_threshold !== undefined ||
      data.allowed_models !== undefined,
    {
      message:
        'At least one of name, daily_token_quota, cache_enabled, cache_threshold, or allowed_models must be provided.',
    }
  );

export const ApiKeySummaryDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  key_prefix: z.string(),
  daily_token_quota: z.number().int(),
  cache_enabled: z.boolean(),
  cache_threshold: z.number(),
  allowed_models: z.array(SupportedModelSchema).nullable(),
  is_active: z.boolean(),
  last_used_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const ApiKeyCreatedDtoSchema = ApiKeySummaryDtoSchema.extend({
  key: z.string(),
});

export const ApiKeyCreatedResponseSchema = z.object({
  data: ApiKeyCreatedDtoSchema,
  meta: z.object({
    warning: z.string(),
  }),
});

export const ApiKeySummaryResponseSchema = z.object({
  data: ApiKeySummaryDtoSchema,
  meta: z.null(),
});

export const ApiKeyListResponseSchema = z.object({
  data: z.array(ApiKeySummaryDtoSchema),
  meta: z.object({
    total: z.number().int().nonnegative(),
  }),
});

export const ApiKeyRevokeResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    name: z.string(),
    is_active: z.literal(false),
  }),
  meta: z.null(),
});
