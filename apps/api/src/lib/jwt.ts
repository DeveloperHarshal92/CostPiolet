import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/index.js';
import { ApiError } from './errors.js';

const JWT_ISSUER = 'costpiolet';

export interface AccessTokenPayload {
  user_id: string;
}

const getJwtSecret = (): string => {
  const secret = env.JWT_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new ApiError('INTERNAL_ERROR', 500, 'Authentication configuration is invalid.');
  }
  return secret;
};

/**
 * Signs a short-lived Dashboard Access Token (HS256, user_id payload only per API.md 2.2).
 */
export const signAccessToken = (userId: string): string => {
  const secret = getJwtSecret();
  const options: SignOptions = {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    expiresIn: env.JWT_ACCESS_EXPIRES as SignOptions['expiresIn'],
  };
  return jwt.sign({ user_id: userId }, secret, options);
};

/**
 * Verifies a Dashboard Access Token and returns the validated user_id payload.
 */
export const verifyAccessToken = (token: string): AccessTokenPayload => {
  if (!token || token.trim() === '') {
    throw new ApiError('UNAUTHORIZED', 401, 'Authentication token is required.');
  }

  try {
    const secret = getJwtSecret();
    const decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
    });

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof (decoded as Record<string, unknown>).user_id !== 'string' ||
      ((decoded as Record<string, unknown>).user_id as string).trim() === ''
    ) {
      throw new ApiError('UNAUTHORIZED', 401, 'Invalid access token payload.');
    }

    return {
      user_id: (decoded as Record<string, unknown>).user_id as string,
    };
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError('UNAUTHORIZED', 401, 'Invalid or expired access token.');
  }
};
