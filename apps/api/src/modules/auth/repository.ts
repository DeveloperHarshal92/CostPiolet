import { Prisma, RefreshToken, User } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

export type RefreshTokenWithUser = RefreshToken & { user: User };

export type RefreshRotationOutcome =
  | { status: 'NOT_FOUND' }
  | { status: 'EXPIRED'; userId: string }
  | { status: 'REUSED'; userId: string }
  | { status: 'CONCURRENT_RACE'; userId: string }
  | { status: 'ROTATED'; userId: string };

export const authRepository = {
  async findUserByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
    });
  },

  async findUserById(id: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  },

  async createEmailUser(input: {
    email: string;
    name: string;
    passwordHash: string;
  }): Promise<User> {
    return prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        auth_provider: 'email',
        password_hash: input.passwordHash,
      },
    });
  },

  async createGoogleUser(input: {
    email: string;
    name: string;
    avatarUrl: string | null;
  }): Promise<User> {
    return prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        avatar_url: input.avatarUrl,
        auth_provider: 'google',
        password_hash: null,
      },
    });
  },

  async updateAvatarIfEmpty(userId: string, avatarUrl: string): Promise<User> {
    return prisma.user.update({
      where: { id: userId },
      data: { avatar_url: avatarUrl },
    });
  },

  async createRefreshToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshToken> {
    return prisma.refreshToken.create({
      data: {
        user_id: input.userId,
        token_hash: input.tokenHash,
        expires_at: input.expiresAt,
      },
    });
  },

  async findRefreshTokenWithUser(tokenHash: string): Promise<RefreshTokenWithUser | null> {
    return prisma.refreshToken.findUnique({
      where: { token_hash: tokenHash },
      include: { user: true },
    });
  },

  /**
   * Serializes refresh-token rotation using a PostgreSQL row lock (SELECT ... FOR UPDATE).
   * Distinguishes a genuine subsequent replay (initial snapshot already revoked -> revoke all user sessions)
   * from an in-flight concurrent race (initial snapshot active, locked row revoked while waiting -> reject loser without revoking winner's replacement token).
   */
  async rotateRefreshTokenByHash(input: {
    tokenHash: string;
    newTokenHash: string;
    newExpiresAt: Date;
  }): Promise<RefreshRotationOutcome> {
    return prisma.$transaction<RefreshRotationOutcome>(async (tx: Prisma.TransactionClient): Promise<RefreshRotationOutcome> => {
      const initial = await tx.refreshToken.findUnique({
        where: { token_hash: input.tokenHash },
        select: { id: true, user_id: true, expires_at: true, revoked_at: true },
      });

      if (!initial) {
        return { status: 'NOT_FOUND' };
      }

      if (initial.revoked_at !== null) {
        await tx.refreshToken.updateMany({
          where: {
            user_id: initial.user_id,
            revoked_at: null,
          },
          data: { revoked_at: new Date() },
        });
        return { status: 'REUSED', userId: initial.user_id };
      }

      if (initial.expires_at <= new Date()) {
        return { status: 'EXPIRED', userId: initial.user_id };
      }

      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; user_id: string; expires_at: Date; revoked_at: Date | null }>
      >`
        SELECT id, user_id, expires_at, revoked_at
        FROM refresh_tokens
        WHERE id = ${initial.id}::uuid
        FOR UPDATE
      `;

      const locked = lockedRows[0];
      if (!locked) {
        return { status: 'NOT_FOUND' };
      }

      if (locked.revoked_at !== null) {
        return { status: 'CONCURRENT_RACE', userId: locked.user_id };
      }

      const now = new Date();
      if (locked.expires_at <= now) {
        return { status: 'EXPIRED', userId: locked.user_id };
      }

      await tx.refreshToken.update({
        where: { id: locked.id },
        data: { revoked_at: now },
      });

      await tx.refreshToken.create({
        data: {
          user_id: locked.user_id,
          token_hash: input.newTokenHash,
          expires_at: input.newExpiresAt,
        },
      });

      return { status: 'ROTATED', userId: locked.user_id };
    });
  },

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: {
        token_hash: tokenHash,
        revoked_at: null,
      },
      data: { revoked_at: new Date() },
    });
  },

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: {
        user_id: userId,
        revoked_at: null,
      },
      data: { revoked_at: new Date() },
    });
  },
};
