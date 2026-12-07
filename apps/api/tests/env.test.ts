import { describe, it, expect } from 'vitest';
import { envSchema, isValidEncryptionKey } from '../src/config/env.js';

const baseValidEnv = {
  DATABASE_URL: 'postgresql://costpiolet:costpiolet@localhost:5432/costpiolet',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'valid_jwt_secret_at_least_32_characters_long',
  ENCRYPTION_KEY: 'dev_only_32byte_aes_gcm_key_0001',
  KEY_HASH_PEPPER: 'pepper_at_least_16_chars',
};

describe('Environment Variable Validation Rules', () => {
  it('Fails validation if DATABASE_URL or REDIS_URL are empty or whitespace-only', () => {
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        DATABASE_URL: '',
        REDIS_URL: '   ',
      }).success
    ).toBe(false);
  });

  it('Rejects weak or whitespace-only JWT_SECRET', () => {
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        JWT_SECRET: 'short',
      }).success
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        JWT_SECRET: ' '.repeat(32),
      }).success
    ).toBe(false);
  });

  it('Enforces exact 32 UTF-8 bytes or 64 valid hex chars for ENCRYPTION_KEY', () => {
    // Valid 32 UTF-8 byte string and valid 64 hex chars
    expect(isValidEncryptionKey('dev_only_32byte_aes_gcm_key_0001')).toBe(true);
    expect(isValidEncryptionKey('0123456789abcdef'.repeat(4))).toBe(true);
    expect(envSchema.safeParse(baseValidEnv).success).toBe(true);
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        ENCRYPTION_KEY: '0123456789abcdef'.repeat(4),
      }).success
    ).toBe(true);

    // Reject 51-character example value
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        ENCRYPTION_KEY: 'dev_encryption_key_32_bytes_long_secret_for_aes_gcm',
      }).success
    ).toBe(false);

    // Reject 32 spaces
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        ENCRYPTION_KEY: ' '.repeat(32),
      }).success
    ).toBe(false);

    // Reject invalid hex characters in 64-char string
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        ENCRYPTION_KEY: 'g'.repeat(64),
      }).success
    ).toBe(false);

    // Reject incorrect byte lengths (31 bytes, 33 bytes, empty, multi-byte UTF-8 > 32 bytes)
    for (const badKey of ['', 'a'.repeat(31), 'a'.repeat(33), '🔐'.repeat(16)]) {
      expect(
        envSchema.safeParse({
          ...baseValidEnv,
          ENCRYPTION_KEY: badKey,
        }).success
      ).toBe(false);
    }
  });

  it('Rejects whitespace-only Google OAuth env vars while keeping OAuth optional', () => {
    expect(envSchema.safeParse(baseValidEnv).success).toBe(true);
    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
      }).success
    ).toBe(true);

    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        GOOGLE_CLIENT_ID: '   ',
      }).success
    ).toBe(false);

    expect(
      envSchema.safeParse({
        ...baseValidEnv,
        GOOGLE_CLIENT_SECRET: '\t\n',
      }).success
    ).toBe(false);

    const trimmed = envSchema.parse({
      ...baseValidEnv,
      GOOGLE_CLIENT_ID: '  client-id-123  ',
      GOOGLE_CLIENT_SECRET: '  client-secret-456  ',
    });
    expect(trimmed.GOOGLE_CLIENT_ID).toBe('client-id-123');
    expect(trimmed.GOOGLE_CLIENT_SECRET).toBe('client-secret-456');
  });
});
