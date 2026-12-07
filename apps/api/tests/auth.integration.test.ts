import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { OAuth2Client } from 'google-auth-library';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { redis } from '../src/lib/redis.js';
import { env } from '../src/config/index.js';
import { hashRefreshToken } from '../src/lib/hashing.js';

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

describe('Phase 3 Auth Integration Tests', () => {
  const app = createApp();
  let sharedServer: http.Server;
  const testEmailPrefix = 'test-auth-';

  beforeAll(async () => {
    await prisma.$connect();
    sharedServer = app.listen(0);
  });

  beforeEach(() => {
    // Keep rate-limit fast and deterministic in auth integration suite
    vi.spyOn(redis, 'status', 'get').mockReturnValue('reconnecting');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => sharedServer.close(() => resolve()));
    await prisma.user.deleteMany({
      where: { email: { startsWith: testEmailPrefix } },
    });
    await prisma.$disconnect();
  });

  describe('Email/Password Signup & Login', () => {
    const email = `${testEmailPrefix}signup-${Date.now()}@costpiolet.local`;
    const password = 'ValidPassword123!';

    it('registers a new user, sets HttpOnly cp_refresh cookie, and returns sanitized user + access_token', async () => {
      const res = await request(app).post('/api/v1/auth/signup').send({
        name: 'Auth Test User',
        email,
        password,
      });

      expect(res.status).toBe(201);
      expect(res.body.meta).toBeNull();
      expect(res.body.data.access_token).toEqual(expect.any(String));
      expect(res.body.data.user).toMatchObject({
        email: email.toLowerCase(),
        name: 'Auth Test User',
        avatar_url: null,
        auth_provider: 'email',
      });
      expect(res.body.data.user.password_hash).toBeUndefined();
      expect(res.body.data.refresh_token).toBeUndefined();

      const setCookies = res.headers['set-cookie'] as unknown as string[];
      const refreshCookie = setCookies.find((c) => c.startsWith('cp_refresh='));
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toContain('HttpOnly');
      expect(refreshCookie).toContain('SameSite=Lax');
      expect(refreshCookie).toContain('Path=/api/v1/auth');
    });

    it('rejects case-insensitive duplicate signup with generic 400 INVALID_REQUEST', async () => {
      const res = await request(app).post('/api/v1/auth/signup').send({
        name: 'Duplicate User',
        email: email.toUpperCase(),
        password,
      });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'INVALID_REQUEST',
          message: 'Unable to create account with provided details.',
        },
      });
    });

    it('rejects passwords exceeding 72 UTF-8 bytes on signup', async () => {
      const res = await request(app).post('/api/v1/auth/signup').send({
        name: 'Long Pass User',
        email: `${testEmailPrefix}longpass-${Date.now()}@costpiolet.local`,
        password: '🔐'.repeat(19), // 76 UTF-8 bytes
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_REQUEST');
    });

    it('logs in with valid credentials and returns identical 401 for bad password or unknown email', async () => {
      const okRes = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.access_token).toEqual(expect.any(String));
      expect(extractCookieHeader(okRes.headers['set-cookie'], 'cp_refresh')).toBeTruthy();

      const wrongPass = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPassword!' });
      expect(wrongPass.status).toBe(401);
      expect(wrongPass.body.error).toEqual({
        code: 'UNAUTHORIZED',
        message: 'Invalid email or password.',
      });

      const unknownUser = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: `${testEmailPrefix}nonexistent@costpiolet.local`, password });
      expect(unknownUser.status).toBe(401);
      expect(unknownUser.body.error).toEqual({
        code: 'UNAUTHORIZED',
        message: 'Invalid email or password.',
      });
    });
  });

  describe('Refresh Token Rotation, Reuse Detection, Concurrency & Logout', () => {
    it('rotates refresh token atomically and revokes all user sessions on token reuse', async () => {
      const email = `${testEmailPrefix}rotate-${Date.now()}@costpiolet.local`;
      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Rotation User',
        email,
        password: 'Password123!',
      });
      expect(signupRes.status).toBe(201);

      const cookie1 = extractCookieHeader(signupRes.headers['set-cookie'], 'cp_refresh');
      expect(cookie1).toBeTruthy();

      // Rotate token once -> succeeds and returns cookie2
      const refresh1 = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie1!);
      expect(refresh1.status).toBe(200);
      expect(refresh1.body.data.access_token).toEqual(expect.any(String));
      const cookie2 = extractCookieHeader(refresh1.headers['set-cookie'], 'cp_refresh');
      expect(cookie2).toBeTruthy();
      expect(cookie2).not.toBe(cookie1);

      // Verify old token row is marked revoked
      const raw1 = cookie1!.replace('cp_refresh=', '');
      const row1 = await prisma.refreshToken.findUnique({
        where: { token_hash: hashRefreshToken(raw1) },
      });
      expect(row1?.revoked_at).not.toBeNull();

      // Replay cookie1 -> reuse detected -> 401 AND revokes cookie2 as well!
      const replayRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie1!);
      expect(replayRes.status).toBe(401);
      expect(replayRes.body.error.code).toBe('UNAUTHORIZED');

      // cookie2 must now also be rejected because all active sessions were revoked
      const refreshWithCookie2AfterReuse = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie2!);
      expect(refreshWithCookie2AfterReuse.status).toBe(401);
    });

    it('handles concurrent refresh attempts safely, keeps winner T2 valid to rotate to T3, and still detects subsequent T1 replay', async () => {
      const email = `${testEmailPrefix}concurrent-${Date.now()}@costpiolet.local`;
      const signupRes = await request(sharedServer).post('/api/v1/auth/signup').send({
        name: 'Concurrent User',
        email,
        password: 'Password123!',
      });
      const userId = signupRes.body.data.user.id as string;
      const cookieT1 = extractCookieHeader(signupRes.headers['set-cookie'], 'cp_refresh')!;

      const [resA, resB] = await Promise.all([
        request(sharedServer).post('/api/v1/auth/refresh').set('Cookie', cookieT1),
        request(sharedServer).post('/api/v1/auth/refresh').set('Cookie', cookieT1),
      ]);

      const responses = [resA, resB];
      const winner = responses.find((r) => r.status === 200);
      const loser = responses.find((r) => r.status === 401);
      expect(winner).toBeDefined();
      expect(loser).toBeDefined();

      const cookieT2 = extractCookieHeader(winner!.headers['set-cookie'], 'cp_refresh')!;
      expect(cookieT2).toBeTruthy();
      expect(cookieT2).not.toBe(cookieT1);

      // Winning T2 must remain active in DB and rotate cleanly to T3
      const rawT1 = cookieT1.replace('cp_refresh=', '');
      const rawT2 = cookieT2.replace('cp_refresh=', '');
      const rowT1 = await prisma.refreshToken.findUnique({ where: { token_hash: hashRefreshToken(rawT1) } });
      const rowT2 = await prisma.refreshToken.findUnique({ where: { token_hash: hashRefreshToken(rawT2) } });
      expect(rowT1?.revoked_at).not.toBeNull();
      expect(rowT2?.revoked_at).toBeNull();

      const refreshT2Res = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieT2);
      expect(refreshT2Res.status).toBe(200);
      const cookieT3 = extractCookieHeader(refreshT2Res.headers['set-cookie'], 'cp_refresh')!;
      expect(cookieT3).toBeTruthy();

      // Genuine subsequent replay of T1 must trigger reuse detection and revoke T3!
      const replayT1 = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieT1);
      expect(replayT1.status).toBe(401);

      const activeAfterReplay = await prisma.refreshToken.count({
        where: { user_id: userId, revoked_at: null },
      });
      expect(activeAfterReplay).toBe(0);

      const refreshT3AfterReplay = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieT3);
      expect(refreshT3AfterReplay.status).toBe(401);
    });

    it('rejects expired refresh token with 401 without revoking unrelated active sessions', async () => {
      const email = `${testEmailPrefix}expired-${Date.now()}@costpiolet.local`;
      const signupRes = await request(sharedServer).post('/api/v1/auth/signup').send({
        name: 'Expired Token User',
        email,
        password: 'Password123!',
      });
      const userId = signupRes.body.data.user.id as string;
      const activeCookie = extractCookieHeader(signupRes.headers['set-cookie'], 'cp_refresh')!;

      const expiredRaw = `expired-token-${Date.now()}`;
      await prisma.refreshToken.create({
        data: {
          user_id: userId,
          token_hash: hashRefreshToken(expiredRaw),
          expires_at: new Date(Date.now() - 60_000),
        },
      });

      const expiredRes = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', `cp_refresh=${expiredRaw}`);
      expect(expiredRes.status).toBe(401);

      // Unrelated active session must remain valid
      const activeRefresh = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', activeCookie);
      expect(activeRefresh.status).toBe(200);
    });

    it('enforces Origin validation on refresh and logout while preserving cookies on 403 rejection', async () => {
      const email = `${testEmailPrefix}logout-${Date.now()}@costpiolet.local`;
      const signupRes = await request(sharedServer).post('/api/v1/auth/signup').send({
        name: 'Logout User',
        email,
        password: 'Password123!',
      });
      const cookie = extractCookieHeader(signupRes.headers['set-cookie'], 'cp_refresh')!;

      // Refresh with untrusted, null, and empty Origin -> 403 AND does NOT clear cp_refresh cookie
      for (const badOrigin of ['https://evil.example', 'null', '']) {
        const res = await request(sharedServer)
          .post('/api/v1/auth/refresh')
          .set('Origin', badOrigin)
          .set('Cookie', cookie);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
        expect(res.headers['set-cookie']).toBeUndefined();
      }

      // Logout with untrusted and empty Origin -> 403 AND preserves cookie
      for (const badOrigin of ['https://evil.example', '']) {
        const res = await request(sharedServer)
          .post('/api/v1/auth/logout')
          .set('Origin', badOrigin)
          .set('Cookie', cookie);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
        expect(res.headers['set-cookie']).toBeUndefined();
      }

      // Valid logout revokes DB token and clears cp_refresh & cp_google_reauth cookies
      const logoutRes = await request(sharedServer)
        .post('/api/v1/auth/logout')
        .set('Origin', env.FRONTEND_URL)
        .set('Cookie', cookie);
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.data.message).toBe('Logged out successfully.');

      const setCookies = logoutRes.headers['set-cookie'] as unknown as string[];
      expect(setCookies.some((c) => c.startsWith('cp_refresh=;'))).toBe(true);
      expect(setCookies.some((c) => c.startsWith('cp_google_reauth=;'))).toBe(true);

      const afterLogout = await request(sharedServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookie);
      expect(afterLogout.status).toBe(401);
    });
  });

  describe('Google OAuth Flow & Account Linking', () => {
    const origClientId = env.GOOGLE_CLIENT_ID;
    const origClientSecret = env.GOOGLE_CLIENT_SECRET;

    afterEach(() => {
      (env as { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID = origClientId;
      (env as { GOOGLE_CLIENT_SECRET?: string }).GOOGLE_CLIENT_SECRET = origClientSecret;
    });

    it('fails safely with 503 if Google OAuth credentials are missing', async () => {
      (env as { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID = '';
      (env as { GOOGLE_CLIENT_SECRET?: string }).GOOGLE_CLIENT_SECRET = '';

      const res = await request(app).get('/api/v1/auth/google');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
    });

    it('redirects with PKCE + encrypted state cookie and verifies callback without exposing tokens in URL', async () => {
      (env as { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID = 'test-google-client-id';
      (env as { GOOGLE_CLIENT_SECRET?: string }).GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

      const startRes = await request(app).get('/api/v1/auth/google');
      expect(startRes.status).toBe(302);
      const authUrl = new URL(startRes.headers.location);
      expect(authUrl.hostname).toBe('accounts.google.com');
      const state = authUrl.searchParams.get('state');
      expect(state).toBeTruthy();
      expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');

      const stateCookie = extractCookieHeader(startRes.headers['set-cookie'], 'cp_oauth_state');
      expect(stateCookie).toBeTruthy();

      // Tampered state must fail cleanly
      const badStateRes = await request(app)
        .get(`/api/v1/auth/google/callback?code=authcode&state=wrong-state`)
        .set('Cookie', stateCookie!);
      expect(badStateRes.status).toBe(302);
      expect(badStateRes.headers.location).toBe(`${env.FRONTEND_URL}/login?error=oauth_failed`);

      // Valid callback mocked
      const googleEmail = `${testEmailPrefix}google-${Date.now()}@costpiolet.local`;
      vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
        tokens: { id_token: 'mock-id-token' },
        res: null,
      } as never);
      vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValueOnce({
        getPayload: () => ({
          email: googleEmail,
          email_verified: true,
          name: 'Google User',
          picture: 'https://example.com/avatar.png',
        }),
      } as never);

      const cbRes = await request(app)
        .get(`/api/v1/auth/google/callback?code=valid-code&state=${encodeURIComponent(state!)}`)
        .set('Cookie', stateCookie!);

      expect(cbRes.status).toBe(302);
      expect(cbRes.headers.location).toBe(`${env.FRONTEND_URL}/auth/callback`);
      expect(cbRes.headers.location).not.toContain('access_token');
      expect(cbRes.headers.location).not.toContain('refresh_token');

      const refreshCookie = extractCookieHeader(cbRes.headers['set-cookie'], 'cp_refresh');
      const reauthCookie = extractCookieHeader(cbRes.headers['set-cookie'], 'cp_google_reauth');
      expect(refreshCookie).toBeTruthy();
      expect(reauthCookie).toBeTruthy();

      // Refresh cookie works to fetch access token
      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie!);
      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.data.access_token).toEqual(expect.any(String));
    });

    it('links Google login to an existing email/password user without overwriting password or auth_provider', async () => {
      (env as { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID = 'test-google-client-id';
      (env as { GOOGLE_CLIENT_SECRET?: string }).GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

      const email = `${testEmailPrefix}link-${Date.now()}@costpiolet.local`;
      const password = 'EmailPassword123!';

      const signupRes = await request(app).post('/api/v1/auth/signup').send({
        name: 'Existing Email User',
        email,
        password,
      });
      expect(signupRes.status).toBe(201);

      const startRes = await request(app).get('/api/v1/auth/google');
      const state = new URL(startRes.headers.location).searchParams.get('state')!;
      const stateCookie = extractCookieHeader(startRes.headers['set-cookie'], 'cp_oauth_state')!;

      vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValueOnce({
        tokens: { id_token: 'mock-id-token' },
        res: null,
      } as never);
      vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValueOnce({
        getPayload: () => ({
          email,
          email_verified: true,
          name: 'Google Display Name',
          picture: 'https://example.com/linked-avatar.png',
        }),
      } as never);

      const cbRes = await request(app)
        .get(`/api/v1/auth/google/callback?code=link-code&state=${encodeURIComponent(state)}`)
        .set('Cookie', stateCookie);
      expect(cbRes.status).toBe(302);
      expect(cbRes.headers.location).toBe(`${env.FRONTEND_URL}/auth/callback`);

      const dbUser = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(dbUser.auth_provider).toBe('email');
      expect(dbUser.password_hash).not.toBeNull();
      expect(dbUser.avatar_url).toBe('https://example.com/linked-avatar.png');

      // Original email/password login still succeeds
      const emailLogin = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(emailLogin.status).toBe(200);
    });
  });
});
