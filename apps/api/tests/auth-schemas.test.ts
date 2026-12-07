import { describe, it, expect } from 'vitest';
import {
  SignupRequestSchema,
  LoginRequestSchema,
  UpdateProfileRequestSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
} from '@costpiolet/shared';

describe('Shared Auth Zod Schemas', () => {
  it('validates signup payload and strips unknown fields', () => {
    const parsed = SignupRequestSchema.parse({
      name: '  Harshal  ',
      email: 'harshal@example.com',
      password: 'Password123!',
      role: 'admin',
    });
    expect(parsed).toEqual({
      name: 'Harshal',
      email: 'harshal@example.com',
      password: 'Password123!',
    });
    expect((parsed as Record<string, unknown>).role).toBeUndefined();
  });

  it('enforces 72 UTF-8 byte cap in PasswordSchema', () => {
    // 18 x 4-byte emoji = 72 bytes (valid)
    const exact72 = '🚀'.repeat(18);
    expect(
      SignupRequestSchema.safeParse({
        name: 'User',
        email: 'user@example.com',
        password: exact72,
      }).success
    ).toBe(true);

    // 19 x 4-byte emoji = 76 bytes (invalid)
    const over72 = '🚀'.repeat(19);
    expect(
      SignupRequestSchema.safeParse({
        name: 'User',
        email: 'user@example.com',
        password: over72,
      }).success
    ).toBe(false);

    expect(
      LoginRequestSchema.safeParse({
        email: 'user@example.com',
        password: over72,
      }).success
    ).toBe(false);
  });

  it('restricts UpdateProfileRequestSchema to name only', () => {
    const parsed = UpdateProfileRequestSchema.parse({
      name: 'Updated Name',
      default_cache_threshold: 0.9,
    });
    expect(parsed).toEqual({ name: 'Updated Name' });
  });

  it('validates ChangePasswordRequestSchema and DeleteAccountRequestSchema', () => {
    expect(
      ChangePasswordRequestSchema.safeParse({
        current_password: 'oldPassword1',
        new_password: 'newPassword123',
      }).success
    ).toBe(true);

    expect(
      DeleteAccountRequestSchema.safeParse({ confirmation: 'NOPE' }).success
    ).toBe(false);
    expect(
      DeleteAccountRequestSchema.safeParse({ confirmation: 'DELETE' }).success
    ).toBe(true);
  });
});
