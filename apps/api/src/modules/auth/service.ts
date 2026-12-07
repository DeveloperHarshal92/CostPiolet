import crypto from 'node:crypto';
import { Prisma, User } from '@prisma/client';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { LoginRequest, PublicUser, SignupRequest } from '@costpiolet/shared';
import { env } from '../../config/index.js';
import { ApiError } from '../../lib/errors.js';
import { hashRefreshToken } from '../../lib/hashing.js';
import { signAccessToken } from '../../lib/jwt.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../../lib/password.js';
import { decrypt, encrypt } from '../../lib/encryption.js';
import { logger } from '../../lib/logger.js';
import { authRepository } from './repository.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const OAUTH_TIMEOUT_MS = 10_000;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const inFlightRefreshRotations = new Map<string, Promise<unknown>>();

const OAuthStatePayloadSchema = z.object({
  state: z.string().min(1),
  codeVerifier: z.string().min(1),
  nextPath: z.string().startsWith('/'),
  exp: z.number(),
});

export const GoogleReauthPayloadSchema = z.object({
  userId: z.string().uuid(),
  reauthenticatedAt: z.number(),
  exp: z.number(),
});

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

export interface GoogleCallbackResult {
  refreshToken: string;
  refreshMaxAgeMs: number;
  googleReauthCookieValue: string;
  nextPath: string;
}

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  avatar_url: user.avatar_url ?? null,
  auth_provider: user.auth_provider as 'email' | 'google',
  created_at: user.created_at.toISOString(),
  updated_at: user.updated_at.toISOString(),
});

export const parseDurationMs = (duration: string): number => {
  const trimmed = duration.trim();
  const match = /^(\d+)\s*([dhms]?)$/i.exec(trimmed);
  if (!match) {
    return SEVEN_DAYS_MS;
  }

  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0) {
    return SEVEN_DAYS_MS;
  }

  switch (unit) {
    case 'd':
      return amount * 24 * 60 * 60 * 1000;
    case 'h':
      return amount * 60 * 60 * 1000;
    case 'm':
      return amount * 60 * 1000;
    case 's':
    default:
      return amount * 1000;
  }
};

export const sanitizeNextPath = (rawNext: string | undefined): string => {
  if (!rawNext) {
    return '/dashboard';
  }
  const trimmed = rawNext.trim();
  // Prevent open redirects (must be a single-slash internal path)
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) {
    return '/dashboard';
  }
  return trimmed;
};

const generateOpaqueRefreshToken = (): string => {
  return crypto.randomBytes(32).toString('base64url');
};

const createGoogleOAuthClient = (): OAuth2Client => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new ApiError('INTERNAL_ERROR', 503, 'Google OAuth is not configured.');
  }

  return new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_CALLBACK_URL
  );
};

export class AuthService {
  public async issueSessionForUser(user: User): Promise<AuthSessionResult> {
    const accessToken = signAccessToken(user.id);
    const refreshToken = generateOpaqueRefreshToken();
    const refreshMaxAgeMs = parseDurationMs(env.REFRESH_TOKEN_EXPIRES);
    const expiresAt = new Date(Date.now() + refreshMaxAgeMs);

    await authRepository.createRefreshToken({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
    });

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken,
      refreshMaxAgeMs,
    };
  }

  public async signup(input: SignupRequest): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existingUser = await authRepository.findUserByEmail(normalizedEmail);
    if (existingUser) {
      // Approved Owner Decision 2: Generic 400 INVALID_REQUEST on duplicate signup
      throw new ApiError('INVALID_REQUEST', 400, 'Unable to create account with provided details.');
    }

    const passwordHash = await hashPassword(input.password);

    let createdUser: User;
    try {
      createdUser = await authRepository.createEmailUser({
        email: normalizedEmail,
        name: input.name.trim(),
        passwordHash,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ApiError('INVALID_REQUEST', 400, 'Unable to create account with provided details.');
      }
      throw err;
    }

    return this.issueSessionForUser(createdUser);
  }

  public async login(input: LoginRequest): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await authRepository.findUserByEmail(normalizedEmail);

    if (!user || !user.password_hash) {
      await verifyDummyPassword(input.password);
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid email or password.');
    }

    const isMatch = await verifyPassword(input.password, user.password_hash);
    if (!isMatch) {
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid email or password.');
    }

    return this.issueSessionForUser(user);
  }

  public async refresh(rawRefreshToken: string | undefined): Promise<RefreshResult> {
    if (!rawRefreshToken || rawRefreshToken.trim() === '') {
      throw new ApiError('UNAUTHORIZED', 401, 'Refresh token is missing.');
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);

    const existingRotation = inFlightRefreshRotations.get(tokenHash);
    if (existingRotation) {
      await existingRotation.catch(() => undefined);
      logger.warn({
        msg: 'Concurrent refresh token rotation rejected; active replacement preserved',
      });
      throw new ApiError('UNAUTHORIZED', 401, 'Refresh token is no longer valid.');
    }

    const newRefreshToken = generateOpaqueRefreshToken();
    const refreshMaxAgeMs = parseDurationMs(env.REFRESH_TOKEN_EXPIRES);
    const newExpiresAt = new Date(Date.now() + refreshMaxAgeMs);

    const rotationPromise = authRepository.rotateRefreshTokenByHash({
      tokenHash,
      newTokenHash: hashRefreshToken(newRefreshToken),
      newExpiresAt,
    });
    inFlightRefreshRotations.set(tokenHash, rotationPromise);

    let outcome;
    try {
      outcome = await rotationPromise;
    } finally {
      if (inFlightRefreshRotations.get(tokenHash) === rotationPromise) {
        inFlightRefreshRotations.delete(tokenHash);
      }
    }

    if (outcome.status === 'NOT_FOUND') {
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid refresh token.');
    }

    if (outcome.status === 'REUSED') {
      logger.warn({
        msg: 'Refresh token reuse detected; revoked all user sessions',
        userId: outcome.userId,
      });
      throw new ApiError('UNAUTHORIZED', 401, 'Refresh token has been revoked.');
    }

    if (outcome.status === 'EXPIRED') {
      throw new ApiError('UNAUTHORIZED', 401, 'Refresh token has expired.');
    }

    if (outcome.status === 'CONCURRENT_RACE') {
      logger.warn({
        msg: 'Concurrent refresh token rotation rejected; active replacement preserved',
        userId: outcome.userId,
      });
      throw new ApiError('UNAUTHORIZED', 401, 'Refresh token is no longer valid.');
    }

    const accessToken = signAccessToken(outcome.userId);
    return {
      accessToken,
      refreshToken: newRefreshToken,
      refreshMaxAgeMs,
    };
  }

  public async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken || rawRefreshToken.trim() === '') {
      return;
    }
    await authRepository.revokeRefreshTokenByHash(hashRefreshToken(rawRefreshToken));
  }

  public createGoogleAuthRedirect(rawNextPath?: string): {
    authUrl: string;
    encryptedStateCookie: string;
  } {
    const client = createGoogleOAuthClient();
    const state = crypto.randomBytes(32).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    const nextPath = sanitizeNextPath(rawNextPath);
    const statePayload = JSON.stringify({
      state,
      codeVerifier,
      nextPath,
      exp: Date.now() + TEN_MINUTES_MS,
    });

    const encryptedStateCookie = encrypt(statePayload);
    const authUrl = client.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      state,
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      prompt: 'select_account',
    });

    return { authUrl, encryptedStateCookie };
  }

  public async handleGoogleCallback(input: {
    code?: string;
    state?: string;
    encryptedStateCookie?: string;
  }): Promise<GoogleCallbackResult> {
    if (!input.code || !input.state || !input.encryptedStateCookie) {
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid Google OAuth callback state.');
    }

    let parsedState: z.infer<typeof OAuthStatePayloadSchema>;
    try {
      const decryptedJson = decrypt(input.encryptedStateCookie);
      parsedState = OAuthStatePayloadSchema.parse(JSON.parse(decryptedJson));
    } catch {
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid or tampered Google OAuth state.');
    }

    if (parsedState.exp <= Date.now()) {
      throw new ApiError('UNAUTHORIZED', 401, 'Google OAuth session expired.');
    }

    const expectedBuf = Buffer.from(parsedState.state, 'utf8');
    const actualBuf = Buffer.from(input.state, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new ApiError('UNAUTHORIZED', 401, 'Google OAuth state mismatch.');
    }

    const client = createGoogleOAuthClient();

    const tokenResponse = await Promise.race([
      client.getToken({
        code: input.code,
        codeVerifier: parsedState.codeVerifier,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Google OAuth token exchange timeout')), OAUTH_TIMEOUT_MS)
      ),
    ]);

    const idToken = tokenResponse.tokens.id_token;
    if (!idToken) {
      throw new ApiError('UNAUTHORIZED', 401, 'Google ID token missing.');
    }

    const ticket = await Promise.race([
      client.verifyIdToken({
        idToken,
        audience: env.GOOGLE_CLIENT_ID,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Google ID token verification timeout')), OAUTH_TIMEOUT_MS)
      ),
    ]);

    const payload = ticket.getPayload();
    if (!payload || !payload.email || payload.email_verified !== true) {
      throw new ApiError('UNAUTHORIZED', 401, 'Verified Google email is required.');
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    let user = await authRepository.findUserByEmail(normalizedEmail);

    if (!user) {
      user = await authRepository.createGoogleUser({
        email: normalizedEmail,
        name: (payload.name || normalizedEmail.split('@')[0] || 'User').slice(0, 100),
        avatarUrl: payload.picture ?? null,
      });
    } else if (!user.avatar_url && payload.picture) {
      // Preserve existing auth_provider and password_hash; only fill missing avatar_url
      user = await authRepository.updateAvatarIfEmpty(user.id, payload.picture);
    }

    const session = await this.issueSessionForUser(user);

    const googleReauthCookieValue = encrypt(
      JSON.stringify({
        userId: user.id,
        reauthenticatedAt: Date.now(),
        exp: Date.now() + TEN_MINUTES_MS,
      })
    );

    return {
      refreshToken: session.refreshToken,
      refreshMaxAgeMs: session.refreshMaxAgeMs,
      googleReauthCookieValue,
      nextPath: parsedState.nextPath,
    };
  }
}

export const authService = new AuthService();
