import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      DATABASE_URL: process.env.DATABASE_URL || 'postgresql://costpiolet:costpiolet@127.0.0.1:5433/costpiolet',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: process.env.JWT_SECRET || 'test_jwt_secret_must_be_at_least_32_characters_long',
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || 'e61fed157461901268d361fdc602544461956ae90edbcd34cd2eeefc7cd3d60a',
      KEY_HASH_PEPPER: process.env.KEY_HASH_PEPPER || 'cfa0d4e600d832c58bb14b0dcd1a101154f6bb44',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
