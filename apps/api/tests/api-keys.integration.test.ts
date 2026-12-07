import express from 'express';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { hashApiKey } from '../src/lib/hashing.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { apiKeyAuth } from '../src/middleware/api-key-auth.js';

describe('Phase 4B CostPiolet API Keys Integration Tests', () => {
  const app = createApp();
  const testEmailPrefix = 'test-apikeys-';

  const gatewayHarness = express();
  gatewayHarness.get('/v1/probe', apiKeyAuth, (req, res) => {
    res.status(200).json({ gatewayAuth: req.gatewayAuth, user: req.user ?? null });
  });
  gatewayHarness.use(errorHandler);

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: testEmailPrefix } },
      select: { id: true },
    });
    for (const user of users) {
      const keys = await prisma.apiKey.findMany({
        where: { user_id: user.id },
        select: { id: true },
      });
      if (keys.length > 0) {
        await prisma.cacheEntry.deleteMany({
          where: { api_key_id: { in: keys.map((k) => k.id) } },
        });
      }
      await prisma.usageLog.deleteMany({ where: { user_id: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await prisma.$disconnect();
  });

  const signupAndGetToken = async (suffix: string): Promise<{ userId: string; token: string }> => {
    const res = await request(app).post('/api/v1/auth/signup').send({
      name: `Keys User ${suffix}`,
      email: `${testEmailPrefix}${suffix}-${Date.now()}@costpiolet.local`,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    return {
      userId: res.body.data.user.id as string,
      token: res.body.data.access_token as string,
    };
  };

  it('rejects unauthenticated requests and cp_ gateway keys on /api/v1/keys', async () => {
    const noAuth = await request(app).get('/api/v1/keys');
    expect(noAuth.status).toBe(401);

    const cpRes = await request(app)
      .get('/api/v1/keys')
      .set('Authorization', 'Bearer cp_abcdefghijklmnopqrstuvwxyz1234567890abcdefg');
    expect(cpRes.status).toBe(401);
    expect(cpRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('creates key with single-display raw key, hash-only DB storage, and prefix-only GET listing', async () => {
    const { userId, token } = await signupAndGetToken('create');

    const createRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Prod App Key',
        daily_token_quota: 25000,
        cache_enabled: true,
        cache_threshold: 0.9,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.meta.warning).toBe('Copy this key now. You will not see it again.');

    const createdKey = createRes.body.data.key as string;
    const keyId = createRes.body.data.id as string;
    expect(createdKey).toMatch(/^cp_[A-Za-z0-9_-]{43}$/);
    expect(createRes.body.data.key_prefix).toBe(`cp_...${createdKey.slice(-4)}`);
    expect(createRes.body.data.allowed_models).toBeNull();
    expect(createRes.body.data.key_hash).toBeUndefined();

    // DB stores peppered SHA-256 hash only, never raw key; allowed_models is SQL NULL
    const dbRow = await prisma.apiKey.findUnique({ where: { id: keyId } });
    expect(dbRow).not.toBeNull();
    expect(dbRow!.user_id).toBe(userId);
    expect(dbRow!.key_hash).toBe(hashApiKey(createdKey));
    expect(dbRow!.key_hash).not.toBe(createdKey);

    const rawSqlNullCheck = await prisma.$queryRaw<Array<{ is_null: boolean }>>`
      SELECT (allowed_models IS NULL) AS is_null FROM api_keys WHERE id = ${keyId}::uuid
    `;
    expect(rawSqlNullCheck[0]?.is_null).toBe(true);

    // GET /api/v1/keys never reveals raw key or key_hash
    const listRes = await request(app)
      .get('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.meta).toEqual({ total: 1 });
    expect(listRes.body.data[0].key_prefix).toBe(`cp_...${createdKey.slice(-4)}`);
    expect(listRes.body.data[0].key).toBeUndefined();
    expect(listRes.body.data[0].key_hash).toBeUndefined();
    expect(JSON.stringify(listRes.body)).not.toContain(createdKey);
    expect(JSON.stringify(listRes.body)).not.toContain(dbRow!.key_hash);
  });

  it('validates quota, cache_threshold, and allowed_models boundaries including NULL vs allowlist', async () => {
    const { token } = await signupAndGetToken('config');

    // Empty allowed_models rejected
    const emptyModelsRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Empty Models', allowed_models: [] });
    expect(emptyModelsRes.status).toBe(400);
    expect(emptyModelsRes.body.error.code).toBe('INVALID_REQUEST');

    // Unsupported model rejected
    const unknownModelRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Model', allowed_models: ['unknown-llm-99'] });
    expect(unknownModelRes.status).toBe(400);
    expect(unknownModelRes.body.error.code).toBe('INVALID_REQUEST');

    // Quota & threshold bounds rejected
    const badQuotaRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Over Quota', daily_token_quota: 100_000_001 });
    expect(badQuotaRes.status).toBe(400);

    const badThresholdRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Threshold', cache_threshold: 0.79 });
    expect(badThresholdRes.status).toBe(400);

    // Valid allowlist creation + PATCH back to null (unrestricted)
    const createRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Scoped Key',
        daily_token_quota: 100_000_000,
        cache_threshold: 0.99,
        allowed_models: ['gpt-4o', 'gemini-2.0-flash', 'gpt-4o'],
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.allowed_models).toEqual(['gpt-4o', 'gemini-2.0-flash']);

    const keyId = createRes.body.data.id as string;
    const patchNullRes = await request(app)
      .patch(`/api/v1/keys/${keyId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Unrestricted Key',
        cache_enabled: false,
        cache_threshold: 0.8,
        allowed_models: null,
      });
    expect(patchNullRes.status).toBe(200);
    expect(patchNullRes.body.data).toMatchObject({
      id: keyId,
      name: 'Unrestricted Key',
      cache_enabled: false,
      cache_threshold: 0.8,
      allowed_models: null,
    });
    expect(patchNullRes.body.data.key).toBeUndefined();
  });

  it('regenerates key atomically preserving record ID and history, invalidating old key immediately', async () => {
    const { userId, token } = await signupAndGetToken('regen');

    const createRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Regenerate Me', allowed_models: ['mistral-small-latest'] });
    const keyId = createRes.body.data.id as string;
    const oldKey = createRes.body.data.key as string;

    // Seed a UsageLog referencing this key ID to verify history preservation
    const usage = await prisma.usageLog.create({
      data: {
        api_key_id: keyId,
        user_id: userId,
        provider: 'openai',
        model: 'gpt-4o',
        prompt_tokens: 10,
        completion_tokens: 20,
        total_tokens: 30,
        status: 'success',
      },
    });

    // Old key works before regeneration
    const beforeProbe = await request(gatewayHarness)
      .get('/v1/probe')
      .set('Authorization', `Bearer ${oldKey}`);
    expect(beforeProbe.status).toBe(200);
    expect(beforeProbe.body.gatewayAuth.apiKeyId).toBe(keyId);

    // Regenerate
    const regenRes = await request(app)
      .post(`/api/v1/keys/${keyId}/regenerate`)
      .set('Authorization', `Bearer ${token}`);
    expect(regenRes.status).toBe(200);
    expect(regenRes.body.meta.warning).toBe('Copy this key now. You will not see it again.');
    expect(regenRes.body.data.id).toBe(keyId);

    const newKey = regenRes.body.data.key as string;
    expect(newKey).toMatch(/^cp_[A-Za-z0-9_-]{43}$/);
    expect(newKey).not.toBe(oldKey);

    // Old key rejected immediately; new key works; UsageLog still attached to same keyId
    const oldAfterRegen = await request(gatewayHarness)
      .get('/v1/probe')
      .set('Authorization', `Bearer ${oldKey}`);
    expect(oldAfterRegen.status).toBe(401);
    expect(oldAfterRegen.body.error.code).toBe('INVALID_API_KEY');

    const newAfterRegen = await request(gatewayHarness)
      .get('/v1/probe')
      .set('Authorization', `Bearer ${newKey}`);
    expect(newAfterRegen.status).toBe(200);
    expect(newAfterRegen.body.gatewayAuth.apiKeyId).toBe(keyId);

    const preservedUsage = await prisma.usageLog.findUnique({ where: { id: usage.id } });
    expect(preservedUsage?.api_key_id).toBe(keyId);

    // Concurrent regenerate calls serialize cleanly without corrupting hash/ID
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/keys/${keyId}/regenerate`)
        .set('Authorization', `Bearer ${token}`),
      request(app)
        .post(`/api/v1/keys/${keyId}/regenerate`)
        .set('Authorization', `Bearer ${token}`),
    ]);
    expect([c1.status, c2.status]).toEqual([200, 200]);

    const dbAfterConcurrent = await prisma.apiKey.findUnique({ where: { id: keyId } });
    const issuedHashes = [
      hashApiKey(c1.body.data.key as string),
      hashApiKey(c2.body.data.key as string),
    ];
    expect(issuedHashes).toContain(dbAfterConcurrent!.key_hash);
  });

  it('revokes key idempotently, preserves record/history, blocks gateway auth, and enforces 404 IDOR isolation', async () => {
    const userA = await signupAndGetToken('revoke-a');
    const userB = await signupAndGetToken('revoke-b');

    const createRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'User B Key' });
    const keyId = createRes.body.data.id as string;
    const rawKey = createRes.body.data.key as string;

    // Cross-user 404 isolation
    const userAList = await request(app)
      .get('/api/v1/keys')
      .set('Authorization', `Bearer ${userA.token}`);
    expect(userAList.status).toBe(200);
    expect(userAList.body.data).toEqual([]);

    const userAPatch = await request(app)
      .patch(`/api/v1/keys/${keyId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Hacked' });
    expect(userAPatch.status).toBe(404);

    const userARegen = await request(app)
      .post(`/api/v1/keys/${keyId}/regenerate`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(userARegen.status).toBe(404);

    const userARevoke = await request(app)
      .post(`/api/v1/keys/${keyId}/revoke`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(userARevoke.status).toBe(404);

    // Owner revokes key (repeated calls are idempotent)
    const revoke1 = await request(app)
      .post(`/api/v1/keys/${keyId}/revoke`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(revoke1.status).toBe(200);
    expect(revoke1.body.data).toEqual({
      id: keyId,
      name: 'User B Key',
      is_active: false,
    });

    const revoke2 = await request(app)
      .post(`/api/v1/keys/${keyId}/revoke`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(revoke2.status).toBe(200);
    expect(revoke2.body.data.is_active).toBe(false);

    // Revoked key fails gateway auth immediately and cannot be regenerated
    const gatewayAfterRevoke = await request(gatewayHarness)
      .get('/v1/probe')
      .set('Authorization', `Bearer ${rawKey}`);
    expect(gatewayAfterRevoke.status).toBe(401);
    expect(gatewayAfterRevoke.body.error.code).toBe('INVALID_API_KEY');

    const regenAfterRevoke = await request(app)
      .post(`/api/v1/keys/${keyId}/regenerate`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(regenAfterRevoke.status).toBe(400);
    expect(regenAfterRevoke.body.error.code).toBe('INVALID_REQUEST');

    // DB record preserved
    const dbRow = await prisma.apiKey.findUnique({ where: { id: keyId } });
    expect(dbRow).not.toBeNull();
    expect(dbRow!.is_active).toBe(false);
  });

  it('keeps state consistent under concurrent regenerate and revoke', async () => {
    const { token } = await signupAndGetToken('conc-regen-revoke');
    const createRes = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Race Key' });
    const keyId = createRes.body.data.id as string;
    const originalKey = createRes.body.data.key as string;

    const [regenRes, revokeRes] = await Promise.all([
      request(app)
        .post(`/api/v1/keys/${keyId}/regenerate`)
        .set('Authorization', `Bearer ${token}`),
      request(app)
        .post(`/api/v1/keys/${keyId}/revoke`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect(revokeRes.status).toBe(200);
    expect([200, 400]).toContain(regenRes.status);

    const dbRow = await prisma.apiKey.findUnique({ where: { id: keyId } });
    expect(dbRow).not.toBeNull();
    expect(dbRow!.is_active).toBe(false);

    const originalProbe = await request(gatewayHarness)
      .get('/v1/probe')
      .set('Authorization', `Bearer ${originalKey}`);
    expect(originalProbe.status).toBe(401);

    if (regenRes.status === 200) {
      const regenProbe = await request(gatewayHarness)
        .get('/v1/probe')
        .set('Authorization', `Bearer ${regenRes.body.data.key as string}`);
      expect(regenProbe.status).toBe(401);
    }
  });
});
