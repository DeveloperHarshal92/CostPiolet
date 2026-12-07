import {
  ChangePasswordRequest,
  DeleteAccountRequest,
  PublicUser,
  UpdateProfileRequest,
} from '@costpiolet/shared';
import { ApiError } from '../../lib/errors.js';
import { decrypt } from '../../lib/encryption.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { GoogleReauthPayloadSchema, toPublicUser } from '../auth/index.js';
import { usersRepository } from './repository.js';

const MAX_GOOGLE_REAUTH_AGE_MS = 10 * 60 * 1000;

export class UsersService {
  public async getMe(userId: string): Promise<PublicUser> {
    const user = await usersRepository.findById(userId);
    if (!user) {
      throw new ApiError('NOT_FOUND', 404, 'User not found.');
    }
    return toPublicUser(user);
  }

  public async updateMe(userId: string, input: UpdateProfileRequest): Promise<PublicUser> {
    const existing = await usersRepository.findById(userId);
    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'User not found.');
    }

    const updated = await usersRepository.updateName(userId, input.name.trim());
    return toPublicUser(updated);
  }

  public async changePassword(userId: string, input: ChangePasswordRequest): Promise<void> {
    const user = await usersRepository.findById(userId);
    if (!user) {
      throw new ApiError('NOT_FOUND', 404, 'User not found.');
    }

    if (user.auth_provider !== 'email' || !user.password_hash) {
      throw new ApiError(
        'INVALID_REQUEST',
        400,
        'Password change is only available for email/password accounts.'
      );
    }

    const isCurrentValid = await verifyPassword(input.current_password, user.password_hash);
    if (!isCurrentValid) {
      throw new ApiError('UNAUTHORIZED', 401, 'Current password is incorrect.');
    }

    const newHash = await hashPassword(input.new_password);
    await usersRepository.updatePasswordAndRevokeSessions(userId, newHash);
  }

  public async deleteMe(
    userId: string,
    input: DeleteAccountRequest,
    encryptedGoogleReauthCookie?: string
  ): Promise<void> {
    const user = await usersRepository.findById(userId);
    if (!user) {
      throw new ApiError('NOT_FOUND', 404, 'User not found.');
    }

    if (user.auth_provider === 'email' && user.password_hash) {
      if (!input.password) {
        throw new ApiError(
          'INVALID_REQUEST',
          400,
          'Current password is required to delete your account.'
        );
      }

      const isPasswordValid = await verifyPassword(input.password, user.password_hash);
      if (!isPasswordValid) {
        throw new ApiError('UNAUTHORIZED', 401, 'Invalid password.');
      }
    } else {
      // Google-authenticated accounts require recent OAuth reauthentication
      if (!encryptedGoogleReauthCookie) {
        throw new ApiError(
          'UNAUTHORIZED',
          401,
          'Recent Google reauthentication is required before deleting your account.'
        );
      }

      try {
        const decrypted = decrypt(encryptedGoogleReauthCookie);
        const reauth = GoogleReauthPayloadSchema.parse(JSON.parse(decrypted));
        const now = Date.now();
        if (
          reauth.userId !== userId ||
          reauth.exp <= now ||
          now - reauth.reauthenticatedAt > MAX_GOOGLE_REAUTH_AGE_MS
        ) {
          throw new Error('Expired or mismatched Google reauthentication');
        }
      } catch {
        throw new ApiError(
          'UNAUTHORIZED',
          401,
          'Recent Google reauthentication is required before deleting your account.'
        );
      }
    }

    await usersRepository.deleteAccountCascadeTransactional(userId);
  }
}

export const usersService = new UsersService();
