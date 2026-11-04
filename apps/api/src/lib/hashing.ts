import crypto from 'node:crypto';
import { env } from '../config/index.js';

/**
 * Hashes a raw CostPiolet API key using SHA-256 with server-side pepper.
 * Salted hash formula: SHA-256(KEY_HASH_PEPPER + rawKey)
 */
export const hashApiKey = (rawKey: string): string => {
  return crypto
    .createHash('sha256')
    .update(env.KEY_HASH_PEPPER + rawKey)
    .digest('hex');
};

/**
 * Hashes a raw refresh token using SHA-256.
 * Refresh tokens are opaque 128-bit/256-bit random strings.
 */
export const hashRefreshToken = (rawToken: string): string => {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
};

