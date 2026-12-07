import { Prisma, User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export const usersRepository = {
  async findById(userId: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id: userId },
    });
  },

  async updateName(userId: string, name: string): Promise<User> {
    return prisma.user.update({
      where: { id: userId },
      data: { name },
    });
  },

  async updatePasswordAndRevokeSessions(userId: string, passwordHash: string): Promise<void> {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.user.update({
        where: { id: userId },
        data: { password_hash: passwordHash },
      });

      await tx.refreshToken.updateMany({
        where: {
          user_id: userId,
          revoked_at: null,
        },
        data: { revoked_at: new Date() },
      });
    });
  },

  /**
   * Deletes dependent cache_entries and usage_logs before deleting the user row
   * to respect ON DELETE RESTRICT foreign keys referencing api_keys.
   */
  async deleteAccountCascadeTransactional(userId: string): Promise<void> {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const apiKeys = await tx.apiKey.findMany({
        where: { user_id: userId },
        select: { id: true },
      });
      const apiKeyIds = apiKeys.map((key) => key.id);

      if (apiKeyIds.length > 0) {
        await tx.cacheEntry.deleteMany({
          where: { api_key_id: { in: apiKeyIds } },
        });
      }

      await tx.usageLog.deleteMany({
        where: { user_id: userId },
      });

      await tx.user.delete({
        where: { id: userId },
      });
    });
  },
};
