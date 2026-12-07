import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { validateRequest } from '../src/middleware/validate.js';
import { requireAuth } from '../src/middleware/auth.js';
import { createRateLimiter } from '../src/middleware/rate-limit.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { redis } from '../src/lib/redis.js';

describe('Phase 3 Auth Middleware', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('validateRequest', () => {
    const app = express();
    app.use(express.json());
    app.post(
      '/test',
      validateRequest({
        body: z.object({
          email: z.string().email('Invalid email'),
          name: z.string().min(1, 'Name required'),
        }),
      }),
      (req, res) => {
        res.status(200).json({ data: req.body });
      }
    );
    app.use(errorHandler);

    it('returns 400 INVALID_REQUEST with details array on validation failure', async () => {
      const res = await request(app).post('/test').send({ email: 'bad', name: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_REQUEST');
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([
          { field: 'email', issue: 'Invalid email' },
          { field: 'name', issue: 'Name required' },
        ])
      );
    });

    it('strips unknown fields on valid request', async () => {
      const res = await request(app)
        .post('/test')
        .send({ email: 'a@b.com', name: 'Alice', extraField: 'ignored' });
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ email: 'a@b.com', name: 'Alice' });
    });
  });

  describe('requireAuth', () => {
    const app = express();
    app.get('/protected', requireAuth, (req, res) => {
      res.status(200).json({ userId: req.user?.id });
    });
    app.use(errorHandler);

    it('rejects missing, invalid, and cp_ gateway API key tokens with 401 UNAUTHORIZED', async () => {
      const noHeader = await request(app).get('/protected');
      expect(noHeader.status).toBe(401);
      expect(noHeader.body.error.code).toBe('UNAUTHORIZED');

      const apiKeyAttempt = await request(app)
        .get('/protected')
        .set('Authorization', 'Bearer cp_devdemo1234567890abcdef1234');
      expect(apiKeyAttempt.status).toBe(401);
      expect(apiKeyAttempt.body.error.code).toBe('UNAUTHORIZED');

      const badJwt = await request(app)
        .get('/protected')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(badJwt.status).toBe(401);
      expect(badJwt.body.error.code).toBe('UNAUTHORIZED');
    });

    it('attaches req.user.id for a valid JWT access token', async () => {
      const userId = '22222222-2222-4222-8222-222222222222';
      const token = signAccessToken(userId);
      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ userId });
    });
  });

  describe('createRateLimiter', () => {
    beforeEach(() => {
      vi.restoreAllMocks();
    });

    it('enforces limit and sets rate limit headers when Redis is ready', async () => {
      vi.spyOn(redis, 'status', 'get').mockReturnValue('ready');
      const evalMock = vi
        .spyOn(redis, 'eval')
        .mockResolvedValueOnce([1, 60])
        .mockResolvedValueOnce([3, 45]);

      const app = express();
      app.post(
        '/limited',
        createRateLimiter({ windowSeconds: 60, maxRequests: 2, keyPrefix: 'test' }),
        (_req, res) => res.status(200).json({ ok: true })
      );
      app.use(errorHandler);

      const first = await request(app).post('/limited');
      expect(first.status).toBe(200);
      expect(first.headers['x-ratelimit-limit']).toBe('2');
      expect(first.headers['x-ratelimit-remaining']).toBe('1');

      const blocked = await request(app).post('/limited');
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBe('45');
      expect(evalMock).toHaveBeenCalledTimes(2);
    });

    it('degrades gracefully (fails open) when Redis is unavailable', async () => {
      vi.spyOn(redis, 'status', 'get').mockReturnValue('reconnecting');

      const app = express();
      app.post(
        '/limited',
        createRateLimiter({ windowSeconds: 60, maxRequests: 2, keyPrefix: 'test' }),
        (_req, res) => res.status(200).json({ ok: true })
      );
      app.use(errorHandler);

      const res = await request(app).post('/limited');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    });
  });
});
