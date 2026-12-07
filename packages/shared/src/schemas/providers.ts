import { z } from 'zod';

export const ProviderNameSchema = z.enum(['openai', 'gemini', 'mistral']);
export const ProviderTestStatusSchema = z.enum(['ok', 'failed']);

export const ProviderIdParamSchema = z.object({
  id: z.string().uuid('Provider key ID must be a valid UUID.'),
});

export const ProviderApiKeyValueSchema = z
  .string({ required_error: 'API key is required.' })
  .trim()
  .min(8, 'API key must be at least 8 characters.')
  .max(512, 'API key must be at most 512 characters.')
  .refine((val) => !/\s/.test(val), 'API key must not contain whitespace.');

export const CreateProviderKeyRequestSchema = z.object({
  provider: ProviderNameSchema,
  api_key: ProviderApiKeyValueSchema,
  priority: z
    .number({ invalid_type_error: 'Priority must be an integer between 1 and 3.' })
    .int('Priority must be an integer between 1 and 3.')
    .min(1, 'Priority must be between 1 and 3.')
    .max(3, 'Priority must be between 1 and 3.')
    .optional(),
});

export const UpdateProviderKeyRequestSchema = z
  .object({
    priority: z
      .number({ invalid_type_error: 'Priority must be an integer between 1 and 3.' })
      .int('Priority must be an integer between 1 and 3.')
      .min(1, 'Priority must be between 1 and 3.')
      .max(3, 'Priority must be between 1 and 3.')
      .optional(),
    is_active: z.boolean().optional(),
    api_key: ProviderApiKeyValueSchema.optional(),
  })
  .refine(
    (data) =>
      data.priority !== undefined || data.is_active !== undefined || data.api_key !== undefined,
    {
      message: 'At least one of priority, is_active, or api_key must be provided.',
    }
  );

export const ProviderKeyDtoSchema = z.object({
  id: z.string().uuid(),
  provider: ProviderNameSchema,
  key_masked: z.string(),
  priority: z.number().int().min(1).max(3),
  is_active: z.boolean(),
  last_tested_at: z.string().nullable(),
  last_test_status: ProviderTestStatusSchema.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const ProviderKeyResponseSchema = z.object({
  data: ProviderKeyDtoSchema,
  meta: z.null(),
});

export const ProviderKeyListResponseSchema = z.object({
  data: z.array(ProviderKeyDtoSchema),
  meta: z.object({
    total: z.number().int().nonnegative(),
  }),
});

export const ProviderTestResultSchema = z.object({
  id: z.string().uuid(),
  provider: ProviderNameSchema,
  status: ProviderTestStatusSchema,
  latency_ms: z.number().int().nonnegative(),
  error: z.string().optional(),
  tested_at: z.string(),
});

export const ProviderTestResponseSchema = z.object({
  data: ProviderTestResultSchema,
  meta: z.null(),
});

export const DeleteProviderKeyResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    deleted: z.literal(true),
  }),
  meta: z.null(),
});
