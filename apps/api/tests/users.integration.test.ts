import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { encrypt } from '../src/lib/encryption.js';
import { hashApiKey } from '../src/lib/hashing.js';

const extractCookieHeader = (setCookieHeaders: string[] | string | undefined, name: string): string | null => {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const found = list.find((c) => c.startsWith(`${name}=`));
  if (!found) return null;
  return found.split(';')[0];
};

describe('Phase 3 Users Profile & Account Lifecycle Integration Tests', () => {
  const app = createApp();
  const testEmailPrefix = 'test-users-';

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('retrieves and updates user profile (name only) while never returning password_hash', async () => {
    const email = `${testEmailPrefix}profile-${Date.now()}@costpiolet.local`;
    const signup = await request(app).post('/api/v1/auth/signup').send({
      name: 'Original Name',
      email,
      password: 'Password123!',
    });
    const accessToken = signup.body.data.access_token as string;

    const getRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.name).toBe('Original Name');
    expect(getRes.body.data.password_hash).toBeUndefined();

    const patchRes = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Updated Name', default_cache_threshold: 0.9 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe('Updated Name');
    expect(patchRes.body.data.default_cache_threshold).toBeUndefined();
  });

  it('changes password and revokes all active refresh tokens', async () => {
    const email = `${testEmailPrefix}pwchange-${Date.now()}@costpiolet.local`;
    const oldPassword = 'OldPassword123!';
    const newPassword = 'NewPassword456!';

    const signup = await request(app).post('/api/v1/auth/signup').send({
      name: 'PW Change User',
      email,
      password: oldPassword,
    });
    const accessToken = signup.body.data.access_token as string;
    const refreshCookie = extractCookieHeader(signup.headers['set-cookie'], 'cp_refresh')!;

    // Wrong current password fails with 401
    const badChange = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ current_password: 'WrongPassword!', new_password: newPassword });
    expect(badChange.status).toBe(401);

    // Valid password change succeeds and revokes all refresh tokens
    const okChange = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ current_password: oldPassword, new_password: newPassword });
    expect(okChange.status).toBe(200);

    const refreshAfterChange = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie);
    expect(refreshAfterChange.status).toBe(401);

    // Login with old password fails, login with new password succeeds
    const oldLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: newPassword });
    expect(newLogin.status).toBe(200);
  });

  it('requires password + confirmation to delete email account and cascades across api_keys, usage_logs, and cache_entries', async () => {
    const email = `${testEmailPrefix}delete-${Date.now()}@costpiolet.local`;
    const password = 'DeleteMe123!';
    const signup = await request(app).post('/api/v1/auth/signup').send({
      name: 'Cascade Delete User',
      email,
      password,
    });
    const userId = signup.body.data.user.id as string;
    const accessToken = signup.body.data.access_token as string;

    // Seed dependent provider_key, api_key, usage_log, and cache_entry
    await prisma.providerKey.create({
      data: {
        user_id: userId,
        provider: 'gemini',
        key_encrypted: encrypt('AIzaTestKeyForDelete'),
        priority: 1,
      },
    });
    const rawKey = `cp_del_${Date.now()}abcdef`;
    const apiKey = await prisma.apiKey.create({
      data: {
        user_id: userId,
        name: 'Delete Test Key',
        key_hash: hashApiKey(rawKey),
        key_prefix: rawKey.slice(0, 12),
      },
    });
    await prisma.usageLog.create({
      data: {
        user_id: userId,
        api_key_id: apiKey.id,
        provider: 'gemini',
        model: 'gemini-1.5-flash',
        prompt_tokens: 10,
        completion_tokens: 10,
        total_tokens: 20,
        cost_usd: 0.0001,
        latency_ms: 100,
        cached: false,
        status: 'success',
      },
    });
    const vectorString = `[${Array.from({ length: 768 }, () => '0.0010').join(',')}]`;
    await prisma.$executeRawUnsafe(
      `INSERT INTO cache_entries (id, api_key_id, prompt_text, prompt_embedding, answer_text, model, tokens_saved_estimate)
       VALUES (gen_random_uuid(), $1::uuid, 'delete prompt', $2::vector, 'delete answer', 'gemini-1.5-flash', 10)`,
      apiKey.id,
      vectorString
    );

    // Missing password must fail with 400
    const missingPass = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ confirmation: 'DELETE' });
    expect(missingPass.status).toBe(400);

    // Wrong password must fail with 401
    const wrongPass = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ confirmation: 'DELETE', password: 'WrongPassword!' });
    expect(wrongPass.status).toBe(401);

    // Valid confirmation + password deletes user + all dependent records cleanly
    const deleteRes = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ confirmation: 'DELETE', password });
    expect(deleteRes.status).toBe(200);

    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(await prisma.apiKey.count({ where: { user_id: userId } })).toBe(0);
    expect(await prisma.usageLog.count({ where: { user_id: userId } })).toBe(0);
    expect(await prisma.cacheEntry.count({ where: { api_key_id: apiKey.id } })).toBe(0);
  });

  it('requires recent Google OAuth reauthentication cookie before deleting a Google account', async () => {
    const email = `${testEmailPrefix}google-del-${Date.now()}@costpiolet.local`;
    const user = await prisma.user.create({
      data: {
        email,
        name: 'Google Delete User',
        auth_provider: 'google',
        password_hash: null,
      },
    });

    const { signAccessToken } = await import('../src/lib/jwt.js');
    const accessToken = signAccessToken(user.id);

    // Without cp_google_reauth cookie -> 401
    const noReauth = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ confirmation: 'DELETE' });
    expect(noReauth.status).toBe(401);

    // Expired cp_google_reauth cookie -> 401
    const expiredReauth = encrypt(
      JSON.stringify({
        userId: user.id,
        reauthenticatedAt: Date.now() - 15 * 60 * 1000,
        exp: Date.now() - 5 * 60 * 1000,
      })
    );
    const expiredRes = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', `cp_google_reauth=${encodeURIComponent(expiredReauth)}`)
      .send({ confirmation: 'DELETE' });
    expect(expiredRes.status).toBe(401);

    // Wrong-user cp_google_reauth cookie -> 401
    const wrongUserReauth = encrypt(
      JSON.stringify({
        userId: '11111111-1111-4111-8111-111111111111',
        reauthenticatedAt: Date.now(),
        exp: Date.now() + 5 * 60 * 1000,
      })
    );
    const wrongUserRes = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', `cp_google_reauth=${encodeURIComponent(wrongUserReauth)}`)
      .send({ confirmation: 'DELETE' });
    expect(wrongUserRes.status).toBe(401);

    // Tampered cp_google_reauth cookie -> 401
    const tamperedRes = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', 'cp_google_reauth=tampered-ciphertext')
      .send({ confirmation: 'DELETE' });
    expect(tamperedRes.status).toBe(401);

    // With valid recent cp_google_reauth cookie -> 200
    const reauthCookieValue = encrypt(
      JSON.stringify({
        userId: user.id,
        reauthenticatedAt: Date.now(),
        exp: Date.now() + 5 * 60 * 1000,
      })
    );
    const okDelete = await request(app)
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', `cp_google_reauth=${encodeURIComponent(reauthCookieValue)}`)
      .send({ confirmation: 'DELETE' });
    expect(okDelete.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });
});
