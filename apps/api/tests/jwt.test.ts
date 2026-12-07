import { describe, it, expect, vi, afterEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { signAccessToken, verifyAccessToken } from '../src/lib/jwt.js';
import { env } from '../src/config/index.js';

describe('JWT Access Token Utilities', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('signs and verifies an access token containing only user_id', () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const token = signAccessToken(userId);
    const payload = verifyAccessToken(token);

    expect(payload).toEqual({ user_id: userId });

    const decoded = jwt.decode(token) as Record<string, unknown>;
    expect(decoded.user_id).toBe(userId);
    expect(decoded.iss).toBe('costpiolet');
    expect(decoded.role).toBeUndefined();
    expect(decoded.email).toBeUndefined();
  });

  it('rejects tampered tokens, wrong secrets, alg:none, and expired tokens', () => {
    const token = signAccessToken('11111111-1111-4111-8111-111111111111');
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.invalidsig`;

    expect(() => verifyAccessToken(tampered)).toThrow('Invalid or expired access token.');

    const wrongSecretToken = jwt.sign(
      { user_id: '11111111-1111-4111-8111-111111111111' },
      'different_secret_at_least_32_characters_long',
      { algorithm: 'HS256', issuer: 'costpiolet' }
    );
    expect(() => verifyAccessToken(wrongSecretToken)).toThrow('Invalid or expired access token.');

    const algNoneToken = jwt.sign(
      { user_id: '11111111-1111-4111-8111-111111111111' },
      '',
      { algorithm: 'none', issuer: 'costpiolet' }
    );
    expect(() => verifyAccessToken(algNoneToken)).toThrow('Invalid or expired access token.');

    const missingUserIdToken = jwt.sign({}, env.JWT_SECRET, {
      algorithm: 'HS256',
      issuer: 'costpiolet',
    });
    expect(() => verifyAccessToken(missingUserIdToken)).toThrow('Invalid access token payload.');
  });

  it('rejects expired access tokens', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:00:00.000Z'));
    const token = signAccessToken('11111111-1111-4111-8111-111111111111');

    // Advance 16 minutes (> 15m default expiry)
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(() => verifyAccessToken(token)).toThrow('Invalid or expired access token.');
  });
});
