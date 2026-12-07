// Set fallback dummy env vars BEFORE importing app/config
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://costpiolet:costpiolet@localhost:5432/costpiolet';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_must_be_at_least_32_characters_long';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.KEY_HASH_PEPPER = process.env.KEY_HASH_PEPPER || 'test_key_hash_pepper_at_least_16_chars';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createApp } from '../src/app.js';
import { ApiError } from '../src/lib/errors.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { redis } from '../src/lib/redis.js';
import { prisma } from '../src/lib/prisma.js';

describe('Health and Middleware Integration', () => {
  const app = createApp();

  beforeEach(() => {
    vi.spyOn(redis, 'ping').mockResolvedValue('PONG');
    vi.spyOn(prisma, '$queryRaw').mockResolvedValue([{ 1: 1 }] as unknown as ReturnType<typeof prisma.$queryRaw>);
  });

  it('GET /health returns 200 with status ok and DB/Redis indicators', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.db).toBe('ok');
    expect(res.body.data.redis).toBe('ok');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /v1/health also returns 200', async () => {
    const res = await request(app).get('/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('GET /health returns degraded status (HTTP 200) when database or redis is down', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('DB connection failed'));
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.db).toBe('down');
    expect(res.body.data.redis).toBe('ok');
  });

  it('Formats ApiError instances into the standard error envelope', async () => {
    const router = express.Router();
    router.get('/test-error', () => {
      throw new ApiError('QUOTA_EXCEEDED', 429, 'Daily quota exceeded');
    });

    const testApp = express();
    testApp.use(router);
    testApp.use(errorHandler);

    const res = await request(testApp).get('/test-error');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      error: {
        code: 'QUOTA_EXCEEDED',
        message: 'Daily quota exceeded',
      },
    });
  });
});
