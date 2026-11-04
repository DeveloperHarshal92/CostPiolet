import { z } from 'zod';
import {
  ApiErrorCodeSchema,
  ApiErrorResponseSchema,
  ErrorDetailSchema,
  HealthResponseSchema,
} from '../schemas/common.js';

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;
export type ErrorDetail = z.infer<typeof ErrorDetailSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

