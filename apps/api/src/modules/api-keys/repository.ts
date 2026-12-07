import { ApiKey, Prisma } from '@prisma/client';
import { SupportedModel } from '@costpiolet/shared';
import { prisma } from '../../lib/prisma.js';

export type RegenerateOutcome =
  | { status: 'NOT_FOUND' }
  | { status: 'REVOKED' }
  | { status: 'REGENERATED'; updated: ApiKey };

export const apiKeysRepository = {
  async listByUser(userId: string): Promise<ApiKey[]> {
    return prisma.apiKey.findMany({
      where: { user_id: userId },
      orderBy: [{ created_at: 'desc' }],
    });
  },

  async findByIdForUser(id: string, userId: string): Promise<ApiKey | null> {
    return prisma.apiKey.findFirst({
      where: { id, user_id: userId },
    });
  },

  async findByKeyHash(keyHash: string): Promise<ApiKey | null> {
    return prisma.apiKey.findUnique({
      where: { key_hash: keyHash },
    });
  },

  async createKey(input: {
    userId: string;
    name: string;
    keyHash: string;
    keyPrefix: string;
    dailyTokenQuota?: number;
    cacheEnabled?: boolean;
    cacheThreshold?: number;
    allowedModels?: SupportedModel[] | null;
  }): Promise<ApiKey> {
    const data: Prisma.ApiKeyUncheckedCreateInput = {
      user_id: input.userId,
      name: input.name,
      key_hash: input.keyHash,
      key_prefix: input.keyPrefix,
      ...(input.dailyTokenQuota !== undefined
        ? { daily_token_quota: input.dailyTokenQuota }
        : {}),
      ...(input.cacheEnabled !== undefined ? { cache_enabled: input.cacheEnabled } : {}),
      ...(input.cacheThreshold !== undefined ? { cache_threshold: input.cacheThreshold } : {}),
      ...(Array.isArray(input.allowedModels) ? { allowed_models: input.allowedModels } : {}),
    };

    return prisma.apiKey.create({ data });
  },

  async updateConfigForUser(input: {
    id: string;
    userId: string;
    name?: string;
    dailyTokenQuota?: number;
    cacheEnabled?: boolean;
    cacheThreshold?: number;
    allowedModels?: SupportedModel[] | null;
  }): Promise<ApiKey | null> {
    return prisma.$transaction<ApiKey | null>(async (tx: Prisma.TransactionClient) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM api_keys
        WHERE id = ${input.id}::uuid AND user_id = ${input.userId}::uuid
        FOR UPDATE
      `;

      if (locked.length === 0) {
        return null;
      }

      const data: Prisma.ApiKeyUpdateInput = {};
      if (input.name !== undefined) {
        data.name = input.name;
      }
      if (input.dailyTokenQuota !== undefined) {
        data.daily_token_quota = input.dailyTokenQuota;
      }
      if (input.cacheEnabled !== undefined) {
        data.cache_enabled = input.cacheEnabled;
      }
      if (input.cacheThreshold !== undefined) {
        data.cache_threshold = input.cacheThreshold;
      }
      if (Array.isArray(input.allowedModels)) {
        data.allowed_models = input.allowedModels;
      }

      if (Object.keys(data).length > 0) {
        await tx.apiKey.update({
          where: { id: input.id },
          data,
        });
      }

      if (input.allowedModels === null) {
        await tx.$executeRaw`
          UPDATE api_keys
          SET allowed_models = NULL, updated_at = NOW()
          WHERE id = ${input.id}::uuid AND user_id = ${input.userId}::uuid
        `;
      }

      return tx.apiKey.findFirst({
        where: { id: input.id, user_id: input.userId },
      });
    });
  },

  async regenerateKeyForUser(input: {
    id: string;
    userId: string;
    newKeyHash: string;
    newKeyPrefix: string;
  }): Promise<RegenerateOutcome> {
    return prisma.$transaction<RegenerateOutcome>(async (tx: Prisma.TransactionClient) => {
      const locked = await tx.$queryRaw<Array<{ id: string; is_active: boolean }>>`
        SELECT id, is_active
        FROM api_keys
        WHERE id = ${input.id}::uuid AND user_id = ${input.userId}::uuid
        FOR UPDATE
      `;

      const row = locked[0];
      if (!row) {
        return { status: 'NOT_FOUND' };
      }

      if (!row.is_active) {
        return { status: 'REVOKED' };
      }

      const updated = await tx.apiKey.update({
        where: { id: row.id },
        data: {
          key_hash: input.newKeyHash,
          key_prefix: input.newKeyPrefix,
        },
      });

      return { status: 'REGENERATED', updated };
    });
  },

  async revokeKeyForUser(id: string, userId: string): Promise<ApiKey | null> {
    return prisma.$transaction<ApiKey | null>(async (tx: Prisma.TransactionClient) => {
      const locked = await tx.$queryRaw<Array<{ id: string; is_active: boolean }>>`
        SELECT id, is_active
        FROM api_keys
        WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `;

      const row = locked[0];
      if (!row) {
        return null;
      }

      if (!row.is_active) {
        return tx.apiKey.findFirst({ where: { id: row.id, user_id: userId } });
      }

      return tx.apiKey.update({
        where: { id: row.id },
        data: { is_active: false },
      });
    });
  },
};
