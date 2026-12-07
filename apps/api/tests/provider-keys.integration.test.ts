import { Writable } from 'node:stream';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { decrypt } from '../src/lib/encryption.js';
import { maskProviderApiKey } from '../src/modules/provider-keys/service.js';

describe('Phase 4A Provider Keys Integration Tests', () => {
  const app = createApp();
  const testEmailPrefix = 'test-providers-';

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { startsWith: testEmailPrefix } },
    });
    await prisma.$disconnect();
  });

  const signupAndGetToken = async (suffix: string): Promise<{ userId: string; token: string }> => {
    const res = await request(app).post('/api/v1/auth/signup').send({
      name: `Provider User ${suffix}`,
      email: `${testEmailPrefix}${suffix}-${Date.now()}@costpiolet.local`,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    return {
      userId: res.body.data.user.id as string,
      token: res.body.data.access_token as string,
    };
  };

  it('rejects unauthenticated requests and cp_ gateway keys on /api/v1/providers', async () => {
    const noAuth = await request(app).get('/api/v1/providers');
    expect(noAuth.status).toBe(401);

    const cpKeyRes = await request(app)
      .get('/api/v1/providers')
      .set('Authorization', 'Bearer cp_abcdefghijklmnopqrstuvwxyz1234567890abcdefg');
    expect(cpKeyRes.status).toBe(401);
    expect(cpKeyRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('creates encrypted v1 provider keys, returns masked output only, and rejects duplicate provider per user', async () => {
    const { userId, token } = await signupAndGetToken('create');
    const rawOpenAiKey = 'sk-proj-secret-openai-999988887777';

    const createRes = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        provider: 'openai',
        api_key: rawOpenAiKey,
        priority: 1,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.meta).toBeNull();
    expect(createRes.body.data).toMatchObject({
      provider: 'openai',
      key_masked: maskProviderApiKey(rawOpenAiKey),
      priority: 1,
      is_active: true,
      last_tested_at: null,
      last_test_status: null,
    });
    expect(createRes.body.data.key_encrypted).toBeUndefined();
    expect(createRes.body.data.api_key).toBeUndefined();
    expect(JSON.stringify(createRes.body)).not.toContain(rawOpenAiKey);

    // Verify DB stores v1 AES-256-GCM ciphertext, not plaintext
    const dbRow = await prisma.providerKey.findUnique({
      where: { user_id_provider: { user_id: userId, provider: 'openai' } },
    });
    expect(dbRow).not.toBeNull();
    expect(dbRow!.key_encrypted.startsWith('v1:')).toBe(true);
    expect(dbRow!.key_encrypted).not.toContain(rawOpenAiKey);
    expect(decrypt(dbRow!.key_encrypted)).toBe(rawOpenAiKey);

    // Duplicate provider for same user must fail with 400 INVALID_REQUEST
    const dupRes = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        provider: 'openai',
        api_key: 'sk-proj-another-key-1234567890',
        priority: 2,
      });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.error.code).toBe('INVALID_REQUEST');

    // GET /api/v1/providers returns masked list only
    const listRes = await request(app)
      .get('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.meta).toEqual({ total: 1 });
    expect(listRes.body.data[0].key_masked).toBe('sk-p...7777');
    expect(JSON.stringify(listRes.body)).not.toContain(rawOpenAiKey);
  });

  it('replaces provider api_key via PATCH without exposing raw secret, resets test status, and swaps priority atomically', async () => {
    const { userId, token } = await signupAndGetToken('patch');

    const openaiRes = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'openai', api_key: 'sk-openai-initial-11112222', priority: 1 });
    const geminiRes = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'gemini', api_key: 'AIzaSyInitialGeminiKey3333', priority: 2 });

    const openaiId = openaiRes.body.data.id as string;
    const geminiId = geminiRes.body.data.id as string;

    // Seed last_tested_at / last_test_status via mocked test
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
    );
    const testRes = await request(app)
      .post(`/api/v1/providers/${openaiId}/test`)
      .set('Authorization', `Bearer ${token}`);
    expect(testRes.status).toBe(200);
    expect(testRes.body.data.status).toBe('ok');

    // Replace api_key + change priority to 2 (swaps with gemini) + toggle is_active
    const replacementKey = 'sk-openai-rotated-99990000';
    const patchRes = await request(app)
      .patch(`/api/v1/providers/${openaiId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        api_key: replacementKey,
        priority: 2,
        is_active: false,
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data).toMatchObject({
      id: openaiId,
      provider: 'openai',
      key_masked: 'sk-o...0000',
      priority: 2,
      is_active: false,
      last_tested_at: null,
      last_test_status: null,
    });
    expect(JSON.stringify(patchRes.body)).not.toContain(replacementKey);

    const dbRows = await prisma.providerKey.findMany({
      where: { user_id: userId },
      orderBy: { priority: 'asc' },
    });
    expect(dbRows.map((r) => ({ id: r.id, priority: r.priority }))).toEqual([
      { id: geminiId, priority: 1 },
      { id: openaiId, priority: 2 },
    ]);
    expect(decrypt(dbRows[1].key_encrypted)).toBe(replacementKey);
  });

  it('maintains unique priorities 1..3 under concurrent creation and priority swaps', async () => {
    const { userId, token } = await signupAndGetToken('concurrency');

    const [r1, r2, r3] = await Promise.all([
      request(app)
        .post('/api/v1/providers')
        .set('Authorization', `Bearer ${token}`)
        .send({ provider: 'openai', api_key: 'sk-concurrent-openai-1111', priority: 1 }),
      request(app)
        .post('/api/v1/providers')
        .set('Authorization', `Bearer ${token}`)
        .send({ provider: 'gemini', api_key: 'AIzaConcurrentGemini2222', priority: 1 }),
      request(app)
        .post('/api/v1/providers')
        .set('Authorization', `Bearer ${token}`)
        .send({ provider: 'mistral', api_key: 'mistral-concurrent-3333', priority: 1 }),
    ]);

    expect([r1.status, r2.status, r3.status]).toEqual([201, 201, 201]);

    const id1 = r1.body.data.id as string;
    const id2 = r2.body.data.id as string;
    const id3 = r3.body.data.id as string;

    const [p1, p2, p3] = await Promise.all([
      request(app)
        .patch(`/api/v1/providers/${id1}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ priority: 3 }),
      request(app)
        .patch(`/api/v1/providers/${id2}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ priority: 1 }),
      request(app)
        .patch(`/api/v1/providers/${id3}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ priority: 2 }),
    ]);

    expect([p1.status, p2.status, p3.status]).toEqual([200, 200, 200]);

    const dbRows = await prisma.providerKey.findMany({
      where: { user_id: userId },
      orderBy: { priority: 'asc' },
    });
    expect(dbRows.map((r) => r.priority)).toEqual([1, 2, 3]);
  });

  it('tests provider connections against hardcoded endpoints and sanitizes failures', async () => {
    const { token } = await signupAndGetToken('test-conn');
    const geminiSecret = 'AIzaTestGeminiHeaderOnly1234';

    const createRes = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'gemini', api_key: geminiSecret });
    const providerId = createRes.body.data.id as string;

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: `bad ${geminiSecret}` } }), {
        status: 401,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const failRes = await request(app)
      .post(`/api/v1/providers/${providerId}/test`)
      .set('Authorization', `Bearer ${token}`);

    expect(failRes.status).toBe(200);
    expect(failRes.body.data).toMatchObject({
      id: providerId,
      provider: 'gemini',
      status: 'failed',
      error: 'Provider returned 401. Check your API key.',
    });
    expect(JSON.stringify(failRes.body)).not.toContain(geminiSecret);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(calledUrl).not.toContain(geminiSecret);
    expect(calledInit.redirect).toBe('manual');
    expect((calledInit.headers as Record<string, string>)['x-goog-api-key']).toBe(geminiSecret);

    // Timeout / network failure path
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('Aborted', 'TimeoutError');
      })
    );
    const timeoutRes = await request(app)
      .post(`/api/v1/providers/${providerId}/test`)
      .set('Authorization', `Bearer ${token}`);
    expect(timeoutRes.status).toBe(200);
    expect(timeoutRes.body.data.status).toBe('failed');
    expect(timeoutRes.body.data.error).toBe('Provider connection timed out or unreachable.');
  });

  it('enforces cross-user 404 isolation and allows owner deletion', async () => {
    const userA = await signupAndGetToken('idor-a');
    const userB = await signupAndGetToken('idor-b');

    const createdByB = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ provider: 'mistral', api_key: 'mistral-user-b-secret-key-5555' });
    const bProviderId = createdByB.body.data.id as string;

    // User A list must not contain User B's key
    const listA = await request(app)
      .get('/api/v1/providers')
      .set('Authorization', `Bearer ${userA.token}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data).toEqual([]);

    // User A PATCH, TEST, DELETE on User B's key -> 404 NOT_FOUND
    const patchAttempt = await request(app)
      .patch(`/api/v1/providers/${bProviderId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ is_active: false });
    expect(patchAttempt.status).toBe(404);
    expect(patchAttempt.body.error.code).toBe('NOT_FOUND');

    const testAttempt = await request(app)
      .post(`/api/v1/providers/${bProviderId}/test`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(testAttempt.status).toBe(404);

    const deleteAttempt = await request(app)
      .delete(`/api/v1/providers/${bProviderId}`)
      .set('Authorization', `Bearer ${userA.token}`);
    expect(deleteAttempt.status).toBe(404);

    // Owner User B can delete their key
    const ownerDelete = await request(app)
      .delete(`/api/v1/providers/${bProviderId}`)
      .set('Authorization', `Bearer ${userB.token}`);
    expect(ownerDelete.status).toBe(200);
    expect(ownerDelete.body.data).toEqual({ id: bProviderId, deleted: true });
  });

  it('maintains consistent priorities under concurrent DELETE and PATCH/POST operations', async () => {
    const { userId, token } = await signupAndGetToken('conc-del-patch');

    const r1 = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'openai', api_key: 'sk-conc-del-openai-1111', priority: 1 });
    const r2 = await request(app)
      .post('/api/v1/providers')
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'gemini', api_key: 'AIzaConcDelGemini-2222', priority: 2 });

    const id1 = r1.body.data.id as string;
    const id2 = r2.body.data.id as string;

    const [delRes, patchRes, postRes] = await Promise.all([
      request(app)
        .delete(`/api/v1/providers/${id1}`)
        .set('Authorization', `Bearer ${token}`),
      request(app)
        .patch(`/api/v1/providers/${id2}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ priority: 1 }),
      request(app)
        .post('/api/v1/providers')
        .set('Authorization', `Bearer ${token}`)
        .send({ provider: 'mistral', api_key: 'mistral-conc-del-3333', priority: 1 }),
    ]);

    expect(delRes.status).toBe(200);
    expect([200, 404]).toContain(patchRes.status);
    expect(postRes.status).toBe(201);

    const remaining = await prisma.providerKey.findMany({
      where: { user_id: userId },
      orderBy: { priority: 'asc' },
    });
    expect(remaining).toHaveLength(2);
    const priorities = remaining.map((r) => r.priority);
    expect(new Set(priorities).size).toBe(2);
    for (const p of priorities) {
      expect(p).toBeGreaterThanOrEqual(1);
      expect(p).toBeLessThanOrEqual(3);
    }
  });

  it('redacts raw secret fields in Pino logs while keeping key_masked and key_prefix visible', () => {
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });

    const testLogger = pino(
      {
        redact: {
          paths: ['api_key', '*.api_key', 'key', '*.key', 'key_encrypted', '*.key_encrypted'],
          censor: '[REDACTED]',
        },
      },
      sink
    );

    testLogger.info({
      api_key: 'sk-raw-secret-1234',
      key: 'cp_raw-key-1234',
      key_encrypted: 'v1:aa:bb:cc',
      key_masked: 'sk-r...1234',
      key_prefix: 'cp_...1234',
    });

    const parsed = JSON.parse(chunks.join('')) as Record<string, string>;
    expect(parsed.api_key).toBe('[REDACTED]');
    expect(parsed.key).toBe('[REDACTED]');
    expect(parsed.key_encrypted).toBe('[REDACTED]');
    expect(parsed.key_masked).toBe('sk-r...1234');
    expect(parsed.key_prefix).toBe('cp_...1234');
  });
});
