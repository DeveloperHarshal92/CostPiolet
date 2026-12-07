import { z } from 'zod';
import {
  ApiKeyCreatedDtoSchema,
  ApiKeyCreatedResponseSchema,
  ApiKeyIdParamSchema,
  ApiKeyListResponseSchema,
  ApiKeyRevokeResponseSchema,
  ApiKeySummaryDtoSchema,
  ApiKeySummaryResponseSchema,
  CreateApiKeyRequestSchema,
  SupportedModelSchema,
  UpdateApiKeyRequestSchema,
} from '../schemas/keys.js';

export type SupportedModel = z.infer<typeof SupportedModelSchema>;
export type ApiKeyIdParam = z.infer<typeof ApiKeyIdParamSchema>;
export type CreateApiKeyRequest = z.infer<typeof CreateApiKeyRequestSchema>;
export type UpdateApiKeyRequest = z.infer<typeof UpdateApiKeyRequestSchema>;
export type ApiKeySummaryDto = z.infer<typeof ApiKeySummaryDtoSchema>;
export type ApiKeyCreatedDto = z.infer<typeof ApiKeyCreatedDtoSchema>;
export type ApiKeyCreatedResponse = z.infer<typeof ApiKeyCreatedResponseSchema>;
export type ApiKeySummaryResponse = z.infer<typeof ApiKeySummaryResponseSchema>;
export type ApiKeyListResponse = z.infer<typeof ApiKeyListResponseSchema>;
export type ApiKeyRevokeResponse = z.infer<typeof ApiKeyRevokeResponseSchema>;
