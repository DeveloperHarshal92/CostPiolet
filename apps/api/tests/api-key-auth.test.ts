import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { hashApiKey } from '../src/lib/hashing.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { apiKeyAuth } from '../src/middleware/api-key-auth.js';
import { generateRawCostPioletKey } from '../src/modules/api-keys/service.js';
import { apiKeysRepository } from '../src/modules/api-keys/repository.js';

describe('CostPiolet Key Generation & apiKeyAuth Middleware', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const buildGatewayTestApp = () => {
    const app = express();
    app.get('/v1/test-gateway', apiKeyAuth, (req, res) => {
      res.status(200).json({
        gatewayAuth: req.gatewayAuth,
        user: req.user ?? null,
      });
    });
    app.use(errorHandler);
    return app;
  };

  it('generates cp_<43_base64url> keys with 256-bit entropy, cp_...last4 prefix, and peppered SHA-256 hash', () => {
    const first = generateRawCostPioletKey();
    const second = generateRawCostPioletKey();

    expect(first.rawKey).toMatch(/^cp_[A-Za-z0-9_-]{43}$/);
    expect(first.rawKey).toHaveLength(46);
    expect(first.keyPrefix).toBe(`cp_...${first.rawKey.slice(-4)}`);
    expect(first.keyPrefix.length).toBeLessThanOrEqual(12);
    expect(first.keyHash).toBe(hashApiKey(first.rawKey));
    expect(first.keyHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.rawKey).not.toBe(second.rawKey);
    expect(first.keyHash).not.toBe(second.keyHash);
  });

  it('rejects missing, malformed, excessively long, and Dashboard JWT credentials with 401 INVALID_API_KEY', async () => {
    const app = buildGatewayTestApp();
    const findSpy = vi.spyOn(apiKeysRepository, 'findByKeyHash');

    const missingRes = await request(app).get('/v1/test-gateway');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.error.code).toBe('INVALID_API_KEY');

    const malformedRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', 'Bearer not_a_cp_key_1234567890');
    expect(malformedRes.status).toBe(401);
    expect(malformedRes.body.error.code).toBe('INVALID_API_KEY');

    const tooShortRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer cp_${'a'.repeat(42)}`);
    expect(tooShortRes.status).toBe(401);
    expect(tooShortRes.body.error.code).toBe('INVALID_API_KEY');

    const tooLong47Res = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer cp_${'a'.repeat(44)}`);
    expect(tooLong47Res.status).toBe(401);
    expect(tooLong47Res.body.error.code).toBe('INVALID_API_KEY');

    const invalidCharRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer cp_${'a'.repeat(42)}$`);
    expect(invalidCharRes.status).toBe(401);
    expect(invalidCharRes.body.error.code).toBe('INVALID_API_KEY');

    const paddingCharRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer cp_${'a'.repeat(42)}=`);
    expect(paddingCharRes.status).toBe(401);
    expect(paddingCharRes.body.error.code).toBe('INVALID_API_KEY');

    const tooLongRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer cp_${'a'.repeat(130)}`);
    expect(tooLongRes.status).toBe(401);
    expect(tooLongRes.body.error.code).toBe('INVALID_API_KEY');

    const dashboardJwt = signAccessToken('11111111-1111-4111-8111-111111111111');
    const jwtRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer ${dashboardJwt}`);
    expect(jwtRes.status).toBe(401);
    expect(jwtRes.body.error.code).toBe('INVALID_API_KEY');

    expect(findSpy).not.toHaveBeenCalled();
  });

  it('rejects unknown or revoked cp_ keys and attaches req.gatewayAuth without setting req.user for active keys', async () => {
    const app = buildGatewayTestApp();
    const { rawKey, keyHash, keyPrefix } = generateRawCostPioletKey();

    vi.spyOn(apiKeysRepository, 'findByKeyHash').mockResolvedValueOnce(null);
    const unknownRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer ${rawKey}`);
    expect(unknownRes.status).toBe(401);
    expect(unknownRes.body.error.code).toBe('INVALID_API_KEY');

    vi.spyOn(apiKeysRepository, 'findByKeyHash').mockResolvedValueOnce({
      id: '22222222-2222-4222-8222-222222222222',
      user_id: '11111111-1111-4111-8111-111111111111',
      name: 'Revoked Key',
      key_hash: keyHash,
      key_prefix: keyPrefix,
      daily_token_quota: 10000,
      cache_enabled: true,
      cache_threshold: 0.92,
      allowed_models: [],
      is_active: false,
      created_at: new Date(),
      last_used_at: null,
      updated_at: new Date(),
    });
    const revokedRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer ${rawKey}`);
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error.code).toBe('INVALID_API_KEY');

    vi.spyOn(apiKeysRepository, 'findByKeyHash').mockResolvedValueOnce({
      id: '33333333-3333-4333-8333-333333333333',
      user_id: '11111111-1111-4111-8111-111111111111',
      name: 'Active Key',
      key_hash: keyHash,
      key_prefix: keyPrefix,
      daily_token_quota: 50000,
      cache_enabled: true,
      cache_threshold: 0.9,
      allowed_models: ['gpt-4o', 'gemini-2.0-flash'],
      is_active: true,
      created_at: new Date(),
      last_used_at: null,
      updated_at: new Date(),
    });
    const activeRes = await request(app)
      .get('/v1/test-gateway')
      .set('Authorization', `Bearer ${rawKey}`);

    expect(activeRes.status).toBe(200);
    expect(activeRes.body.user).toBeNull();
    expect(activeRes.body.gatewayAuth).toEqual({
      apiKeyId: '33333333-3333-4333-8333-333333333333',
      userId: '11111111-1111-4111-8111-111111111111',
      dailyTokenQuota: 50000,
      cacheEnabled: true,
      cacheThreshold: 0.9,
      allowedModels: ['gpt-4o', 'gemini-2.0-flash'],
    });
  });
});
