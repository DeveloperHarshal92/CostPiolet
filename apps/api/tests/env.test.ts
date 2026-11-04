import { describe, it, expect } from 'vitest';
import { z } from 'zod';

describe('Environment Variable Validation Rules', () => {
  const envTestSchema = z.object({
    PORT: z.coerce.number().default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY must be at least 32 characters'),
    KEY_HASH_PEPPER: z.string().min(16, 'KEY_HASH_PEPPER must be at least 16 characters'),
  });

  it('Fails validation if DATABASE_URL or REDIS_URL are empty', () => {
    const invalidConfig = {
      DATABASE_URL: '',
      REDIS_URL: '',
      JWT_SECRET: 'short',
      ENCRYPTION_KEY: 'short',
      KEY_HASH_PEPPER: 'short',
    };
    const result = envTestSchema.safeParse(invalidConfig);
    expect(result.success).toBe(false);
  });

  it('Succeeds validation when all required secrets meet length requirements', () => {
    const validConfig = {
      DATABASE_URL: 'postgresql://costpiolet:costpiolet@localhost:5432/costpiolet',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'jwt_secret_at_least_16_characters',
      ENCRYPTION_KEY: 'encryption_key_at_least_32_characters_long!',
      KEY_HASH_PEPPER: 'pepper_at_least_16_chars',
    };
    const result = envTestSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.PORT).toBe(3000);
    }
  });
});

