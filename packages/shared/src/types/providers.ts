import { z } from 'zod';
import {
  CreateProviderKeyRequestSchema,
  DeleteProviderKeyResponseSchema,
  ProviderIdParamSchema,
  ProviderKeyDtoSchema,
  ProviderKeyListResponseSchema,
  ProviderKeyResponseSchema,
  ProviderNameSchema,
  ProviderTestResponseSchema,
  ProviderTestResultSchema,
  ProviderTestStatusSchema,
  UpdateProviderKeyRequestSchema,
} from '../schemas/providers.js';

export type ProviderName = z.infer<typeof ProviderNameSchema>;
export type ProviderTestStatus = z.infer<typeof ProviderTestStatusSchema>;
export type ProviderIdParam = z.infer<typeof ProviderIdParamSchema>;
export type CreateProviderKeyRequest = z.infer<typeof CreateProviderKeyRequestSchema>;
export type UpdateProviderKeyRequest = z.infer<typeof UpdateProviderKeyRequestSchema>;
export type ProviderKeyDto = z.infer<typeof ProviderKeyDtoSchema>;
export type ProviderKeyResponse = z.infer<typeof ProviderKeyResponseSchema>;
export type ProviderKeyListResponse = z.infer<typeof ProviderKeyListResponseSchema>;
export type ProviderTestResult = z.infer<typeof ProviderTestResultSchema>;
export type ProviderTestResponse = z.infer<typeof ProviderTestResponseSchema>;
export type DeleteProviderKeyResponse = z.infer<typeof DeleteProviderKeyResponseSchema>;
