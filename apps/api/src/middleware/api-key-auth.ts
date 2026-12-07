import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import { SupportedModel } from '@costpiolet/shared';
import { ApiError } from '../lib/errors.js';
import { hashApiKey } from '../lib/hashing.js';
import { apiKeysRepository } from '../modules/api-keys/repository.js';
import { extractBearerToken } from './auth.js';

const CANONICAL_API_KEY_LENGTH = 46;
const GATEWAY_KEY_PATTERN = /^cp_[A-Za-z0-9_-]{43}$/;

export interface GatewayAuthContext {
  apiKeyId: string;
  userId: string;
  dailyTokenQuota: number;
  cacheEnabled: boolean;
  cacheThreshold: number;
  allowedModels: SupportedModel[] | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    gatewayAuth?: GatewayAuthContext;
  }
}

const constantTimeHexEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Enforces CostPiolet Gateway API Key Bearer authentication and attaches req.gatewayAuth.
 * Rejects Dashboard JWTs and malformed/revoked credentials with 401 INVALID_API_KEY.
 * Never sets or overwrites req.user.
 */
export const apiKeyAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const rawToken = extractBearerToken(req.headers.authorization);
  if (
    !rawToken ||
    rawToken.length !== CANONICAL_API_KEY_LENGTH ||
    !GATEWAY_KEY_PATTERN.test(rawToken)
  ) {
    next(new ApiError('INVALID_API_KEY', 401, 'Invalid or revoked API key.'));
    return;
  }

  try {
    const keyHash = hashApiKey(rawToken);
    const record = await apiKeysRepository.findByKeyHash(keyHash);

    if (!record || !record.is_active || !constantTimeHexEqual(record.key_hash, keyHash)) {
      next(new ApiError('INVALID_API_KEY', 401, 'Invalid or revoked API key.'));
      return;
    }

    req.gatewayAuth = {
      apiKeyId: record.id,
      userId: record.user_id,
      dailyTokenQuota: record.daily_token_quota,
      cacheEnabled: record.cache_enabled,
      cacheThreshold: record.cache_threshold,
      allowedModels:
        record.allowed_models && record.allowed_models.length > 0
          ? (record.allowed_models as SupportedModel[])
          : null,
    };
    next();
  } catch (err) {
    next(err);
  }
};
