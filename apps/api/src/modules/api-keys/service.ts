import crypto from 'node:crypto';
import { ApiKey } from '@prisma/client';
import {
  ApiKeyCreatedDto,
  ApiKeySummaryDto,
  CreateApiKeyRequest,
  SupportedModel,
  UpdateApiKeyRequest,
} from '@costpiolet/shared';
import { ApiError } from '../../lib/errors.js';
import { hashApiKey } from '../../lib/hashing.js';
import { apiKeysRepository } from './repository.js';

export const generateRawCostPioletKey = (): {
  rawKey: string;
  keyHash: string;
  keyPrefix: string;
} => {
  const randomBase64Url = crypto.randomBytes(32).toString('base64url');
  const rawKey = `cp_${randomBase64Url}`;
  const keyPrefix = `cp_...${rawKey.slice(-4)}`;
  const keyHash = hashApiKey(rawKey);

  return { rawKey, keyHash, keyPrefix };
};

export const toApiKeySummaryDto = (row: ApiKey): ApiKeySummaryDto => ({
  id: row.id,
  name: row.name,
  key_prefix: row.key_prefix,
  daily_token_quota: row.daily_token_quota,
  cache_enabled: row.cache_enabled,
  cache_threshold: Number(row.cache_threshold.toFixed(2)),
  allowed_models:
    row.allowed_models && row.allowed_models.length > 0
      ? (row.allowed_models as SupportedModel[])
      : null,
  is_active: row.is_active,
  last_used_at: row.last_used_at ? row.last_used_at.toISOString() : null,
  created_at: row.created_at.toISOString(),
  updated_at: row.updated_at.toISOString(),
});

export class ApiKeysService {
  public async listKeys(userId: string): Promise<ApiKeySummaryDto[]> {
    const rows = await apiKeysRepository.listByUser(userId);
    return rows.map(toApiKeySummaryDto);
  }

  public async createKey(
    userId: string,
    input: CreateApiKeyRequest
  ): Promise<ApiKeyCreatedDto> {
    const { rawKey, keyHash, keyPrefix } = generateRawCostPioletKey();

    const created = await apiKeysRepository.createKey({
      userId,
      name: input.name,
      keyHash,
      keyPrefix,
      dailyTokenQuota: input.daily_token_quota,
      cacheEnabled: input.cache_enabled,
      cacheThreshold: input.cache_threshold,
      allowedModels: input.allowed_models,
    });

    return {
      ...toApiKeySummaryDto(created),
      key: rawKey,
    };
  }

  public async updateKey(
    userId: string,
    id: string,
    input: UpdateApiKeyRequest
  ): Promise<ApiKeySummaryDto> {
    const updated = await apiKeysRepository.updateConfigForUser({
      id,
      userId,
      name: input.name,
      dailyTokenQuota: input.daily_token_quota,
      cacheEnabled: input.cache_enabled,
      cacheThreshold: input.cache_threshold,
      allowedModels: input.allowed_models,
    });

    if (!updated) {
      throw new ApiError('NOT_FOUND', 404, 'API key not found.');
    }

    return toApiKeySummaryDto(updated);
  }

  public async regenerateKey(userId: string, id: string): Promise<ApiKeyCreatedDto> {
    const { rawKey, keyHash, keyPrefix } = generateRawCostPioletKey();

    const outcome = await apiKeysRepository.regenerateKeyForUser({
      id,
      userId,
      newKeyHash: keyHash,
      newKeyPrefix: keyPrefix,
    });

    if (outcome.status === 'NOT_FOUND') {
      throw new ApiError('NOT_FOUND', 404, 'API key not found.');
    }

    if (outcome.status === 'REVOKED') {
      throw new ApiError(
        'INVALID_REQUEST',
        400,
        'Revoked API keys cannot be regenerated. Create a new key instead.'
      );
    }

    return {
      ...toApiKeySummaryDto(outcome.updated),
      key: rawKey,
    };
  }

  public async revokeKey(
    userId: string,
    id: string
  ): Promise<{ id: string; name: string; is_active: false }> {
    const revoked = await apiKeysRepository.revokeKeyForUser(id, userId);
    if (!revoked) {
      throw new ApiError('NOT_FOUND', 404, 'API key not found.');
    }

    return {
      id: revoked.id,
      name: revoked.name,
      is_active: false,
    };
  }
}

export const apiKeysService = new ApiKeysService();
