import { Prisma, ProviderKey } from '@prisma/client';
import {
  CreateProviderKeyRequest,
  ProviderKeyDto,
  ProviderName,
  ProviderTestResult,
  ProviderTestStatus,
  UpdateProviderKeyRequest,
} from '@costpiolet/shared';
import { decrypt, encrypt } from '../../lib/encryption.js';
import { ApiError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { providerKeysRepository } from './repository.js';

const PROVIDER_TEST_TIMEOUT_MS = 5_000;

const PROVIDER_TEST_ENDPOINTS: Record<
  ProviderName,
  { url: string; buildHeaders: (apiKey: string) => Record<string, string> }
> = {
  openai: {
    url: 'https://api.openai.com/v1/models',
    buildHeaders: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  },
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    buildHeaders: (apiKey) => ({ 'x-goog-api-key': apiKey }),
  },
  mistral: {
    url: 'https://api.mistral.ai/v1/models',
    buildHeaders: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  },
};

export const maskProviderApiKey = (plaintext: string): string => {
  if (plaintext.length >= 10) {
    return `${plaintext.slice(0, 4)}...${plaintext.slice(-4)}`;
  }
  return `${plaintext.slice(0, 2)}...${plaintext.slice(-2)}`;
};

const toProviderKeyDto = (row: ProviderKey): ProviderKeyDto => {
  const plaintext = decrypt(row.key_encrypted);
  return {
    id: row.id,
    provider: row.provider as ProviderName,
    key_masked: maskProviderApiKey(plaintext),
    priority: row.priority,
    is_active: row.is_active,
    last_tested_at: row.last_tested_at ? row.last_tested_at.toISOString() : null,
    last_test_status: (row.last_test_status as ProviderTestStatus | null) ?? null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
};

const sanitizeProviderHttpFailure = (status: number): string => {
  if (status === 401 || status === 403) {
    return `Provider returned ${status}. Check your API key.`;
  }
  if (status === 429) {
    return 'Provider rate limit reached during test.';
  }
  return `Provider returned HTTP ${status}.`;
};

export class ProviderKeysService {
  public async listProviders(userId: string): Promise<ProviderKeyDto[]> {
    const rows = await providerKeysRepository.listByUser(userId);
    return rows.map(toProviderKeyDto);
  }

  public async createProvider(
    userId: string,
    input: CreateProviderKeyRequest
  ): Promise<ProviderKeyDto> {
    const keyEncrypted = encrypt(input.api_key);

    try {
      const result = await providerKeysRepository.createWithPriority({
        userId,
        provider: input.provider,
        keyEncrypted,
        requestedPriority: input.priority,
      });

      if ('conflict' in result) {
        throw new ApiError(
          'INVALID_REQUEST',
          400,
          `A provider key for ${input.provider} already exists.`
        );
      }

      return toProviderKeyDto(result.created);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ApiError(
          'INVALID_REQUEST',
          400,
          `A provider key for ${input.provider} already exists.`
        );
      }
      throw err;
    }
  }

  public async updateProvider(
    userId: string,
    id: string,
    input: UpdateProviderKeyRequest
  ): Promise<ProviderKeyDto> {
    const keyEncrypted = input.api_key !== undefined ? encrypt(input.api_key) : undefined;

    const updated = await providerKeysRepository.updateWithPriority({
      id,
      userId,
      priority: input.priority,
      isActive: input.is_active,
      keyEncrypted,
    });

    if (!updated) {
      throw new ApiError('NOT_FOUND', 404, 'Provider key not found.');
    }

    return toProviderKeyDto(updated);
  }

  public async testProvider(userId: string, id: string): Promise<ProviderTestResult> {
    const row = await providerKeysRepository.findByIdForUser(id, userId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 404, 'Provider key not found.');
    }

    const provider = row.provider as ProviderName;
    const endpoint = PROVIDER_TEST_ENDPOINTS[provider];
    const apiKey = decrypt(row.key_encrypted);

    const start = performance.now();
    let status: ProviderTestStatus = 'failed';
    let sanitizedError: string | undefined;

    try {
      const response = await fetch(endpoint.url, {
        method: 'GET',
        headers: endpoint.buildHeaders(apiKey),
        redirect: 'manual',
        signal: AbortSignal.timeout(PROVIDER_TEST_TIMEOUT_MS),
      });

      if (response.ok) {
        status = 'ok';
      } else {
        sanitizedError = sanitizeProviderHttpFailure(response.status);
      }
    } catch (err) {
      logger.warn({
        msg: 'Provider connection test failed with network/timeout error',
        provider,
        providerKeyId: row.id,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      sanitizedError = 'Provider connection timed out or unreachable.';
    }

    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    const testedAt = new Date();

    const updated = await providerKeysRepository.recordTestResult({
      id: row.id,
      userId,
      status,
      testedAt,
    });

    if (!updated) {
      throw new ApiError('NOT_FOUND', 404, 'Provider key not found.');
    }

    return {
      id: updated.id,
      provider,
      status,
      latency_ms: latencyMs,
      ...(sanitizedError !== undefined ? { error: sanitizedError } : {}),
      tested_at: testedAt.toISOString(),
    };
  }

  public async deleteProvider(userId: string, id: string): Promise<{ id: string; deleted: true }> {
    const deleted = await providerKeysRepository.deleteByIdForUser(id, userId);
    if (!deleted) {
      throw new ApiError('NOT_FOUND', 404, 'Provider key not found.');
    }

    return { id, deleted: true };
  }
}

export const providerKeysService = new ProviderKeysService();
