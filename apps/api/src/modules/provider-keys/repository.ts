import { Prisma, ProviderKey } from '@prisma/client';
import { ProviderName, ProviderTestStatus } from '@costpiolet/shared';
import { prisma } from '../../lib/prisma.js';

const VALID_PRIORITIES = [1, 2, 3] as const;

const lockUserForPriorityUpdate = async (
  tx: Prisma.TransactionClient,
  userId: string
): Promise<void> => {
  await tx.$queryRaw`
    SELECT id
    FROM users
    WHERE id = ${userId}::uuid
    FOR UPDATE
  `;
};

export const providerKeysRepository = {
  async listByUser(userId: string): Promise<ProviderKey[]> {
    return prisma.providerKey.findMany({
      where: { user_id: userId },
      orderBy: [{ priority: 'asc' }, { created_at: 'asc' }],
    });
  },

  async findByIdForUser(id: string, userId: string): Promise<ProviderKey | null> {
    return prisma.providerKey.findFirst({
      where: { id, user_id: userId },
    });
  },

  async createWithPriority(input: {
    userId: string;
    provider: ProviderName;
    keyEncrypted: string;
    requestedPriority?: number;
  }): Promise<{ created: ProviderKey } | { conflict: 'DUPLICATE_PROVIDER' }> {
    return prisma.$transaction<{ created: ProviderKey } | { conflict: 'DUPLICATE_PROVIDER' }>(
      async (tx: Prisma.TransactionClient) => {
        await lockUserForPriorityUpdate(tx, input.userId);

        const existing = await tx.providerKey.findMany({
          where: { user_id: input.userId },
          orderBy: [{ priority: 'asc' }, { created_at: 'asc' }],
        });

        if (existing.some((item) => item.provider === input.provider)) {
          return { conflict: 'DUPLICATE_PROVIDER' };
        }

        const usedPriorities = new Set(existing.map((item) => item.priority));
        const targetPriority =
          input.requestedPriority ??
          VALID_PRIORITIES.find((p) => !usedPriorities.has(p)) ??
          1;

        if (usedPriorities.has(targetPriority)) {
          const freeSlots = VALID_PRIORITIES.filter((p) => p !== targetPriority);
          for (let i = 0; i < existing.length; i++) {
            const nextPriority = freeSlots[i];
            if (nextPriority !== undefined && existing[i].priority !== nextPriority) {
              await tx.providerKey.update({
                where: { id: existing[i].id },
                data: { priority: nextPriority },
              });
            }
          }
        }

        const created = await tx.providerKey.create({
          data: {
            user_id: input.userId,
            provider: input.provider,
            key_encrypted: input.keyEncrypted,
            priority: targetPriority,
          },
        });

        return { created };
      }
    );
  },

  async updateWithPriority(input: {
    id: string;
    userId: string;
    priority?: number;
    isActive?: boolean;
    keyEncrypted?: string;
  }): Promise<ProviderKey | null> {
    return prisma.$transaction<ProviderKey | null>(async (tx: Prisma.TransactionClient) => {
      await lockUserForPriorityUpdate(tx, input.userId);

      const userKeys = await tx.providerKey.findMany({
        where: { user_id: input.userId },
        orderBy: [{ priority: 'asc' }, { created_at: 'asc' }],
      });

      const target = userKeys.find((item) => item.id === input.id);
      if (!target) {
        return null;
      }

      if (input.priority !== undefined && input.priority !== target.priority) {
        const occupant = userKeys.find(
          (item) => item.id !== target.id && item.priority === input.priority
        );
        if (occupant) {
          await tx.providerKey.update({
            where: { id: occupant.id },
            data: { priority: target.priority },
          });
        }
      }

      const data: Prisma.ProviderKeyUpdateInput = {};
      if (input.priority !== undefined) {
        data.priority = input.priority;
      }
      if (input.isActive !== undefined) {
        data.is_active = input.isActive;
      }
      if (input.keyEncrypted !== undefined) {
        data.key_encrypted = input.keyEncrypted;
        data.last_tested_at = null;
        data.last_test_status = null;
      }

      return tx.providerKey.update({
        where: { id: target.id },
        data,
      });
    });
  },

  async recordTestResult(input: {
    id: string;
    userId: string;
    status: ProviderTestStatus;
    testedAt: Date;
  }): Promise<ProviderKey | null> {
    const updated = await prisma.providerKey.updateMany({
      where: { id: input.id, user_id: input.userId },
      data: {
        last_tested_at: input.testedAt,
        last_test_status: input.status,
      },
    });

    if (updated.count === 0) {
      return null;
    }

    return prisma.providerKey.findFirst({
      where: { id: input.id, user_id: input.userId },
    });
  },

  async deleteByIdForUser(id: string, userId: string): Promise<boolean> {
    return prisma.$transaction<boolean>(async (tx: Prisma.TransactionClient) => {
      await lockUserForPriorityUpdate(tx, userId);

      const deleted = await tx.providerKey.deleteMany({
        where: { id, user_id: userId },
      });

      return deleted.count > 0;
    });
  },
};
