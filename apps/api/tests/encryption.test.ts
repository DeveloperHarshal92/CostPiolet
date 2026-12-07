import crypto from 'node:crypto';
import { describe, it, expect, afterEach } from 'vitest';
import { env, envSchema } from '../src/config/env.js';
import { decrypt, encrypt } from '../src/lib/encryption.js';

const encryptLegacyUnversioned = (plaintext: string, rawKey: string): string => {
  const key = /^[0-9a-fA-F]{64}$/.test(rawKey)
    ? Buffer.from(rawKey, 'hex')
    : Buffer.from(rawKey, 'utf8');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
};

describe('AES-256-GCM Versioned Encryption & Rotation Fallback', () => {
  const origKey = env.ENCRYPTION_KEY;
  const origPrevKey = env.ENCRYPTION_KEY_PREVIOUS;

  afterEach(() => {
    (env as { ENCRYPTION_KEY: string }).ENCRYPTION_KEY = origKey;
    (env as { ENCRYPTION_KEY_PREVIOUS?: string }).ENCRYPTION_KEY_PREVIOUS = origPrevKey;
  });

  it('encrypts with v1:iv:authTag:ciphertext format and decrypts cleanly', () => {
    const plaintext = 'sk-proj-super-secret-openai-key-12345';
    const payload = encrypt(plaintext);
    const parts = payload.split(':');

    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('v1');
    expect(Buffer.from(parts[1], 'hex')).toHaveLength(12);
    expect(Buffer.from(parts[2], 'hex')).toHaveLength(16);
    expect(decrypt(payload)).toBe(plaintext);
  });

  it('remains backward-compatible with legacy 3-part iv:authTag:ciphertext payloads', () => {
    const plaintext = 'AIzaSyLegacyGeminiKey987654321';
    const legacyPayload = encryptLegacyUnversioned(plaintext, env.ENCRYPTION_KEY);

    expect(legacyPayload.split(':')).toHaveLength(3);
    expect(decrypt(legacyPayload)).toBe(plaintext);
  });

  it('falls back to ENCRYPTION_KEY_PREVIOUS during key rotation transitions', () => {
    const previousKey = 'previous_only_32byte_aes_key_001';
    const nextKey = 'rotated__new__32byte_aes_key_002';
    const plaintext = 'mistral-secret-key-before-rotation';

    // Encrypt under previousKey
    (env as { ENCRYPTION_KEY: string }).ENCRYPTION_KEY = previousKey;
    const payloadFromOldKey = encrypt(plaintext);
    const legacyFromOldKey = encryptLegacyUnversioned(plaintext, previousKey);

    // Rotate primary key without ENCRYPTION_KEY_PREVIOUS -> fails
    (env as { ENCRYPTION_KEY: string }).ENCRYPTION_KEY = nextKey;
    (env as { ENCRYPTION_KEY_PREVIOUS?: string }).ENCRYPTION_KEY_PREVIOUS = undefined;
    expect(() => decrypt(payloadFromOldKey)).toThrow();

    // Configure ENCRYPTION_KEY_PREVIOUS -> decrypts both versioned and legacy payloads
    (env as { ENCRYPTION_KEY_PREVIOUS?: string }).ENCRYPTION_KEY_PREVIOUS = previousKey;
    expect(decrypt(payloadFromOldKey)).toBe(plaintext);
    expect(decrypt(legacyFromOldKey)).toBe(plaintext);

    // New writes strictly use current ENCRYPTION_KEY (nextKey)
    const reencrypted = encrypt(plaintext);
    (env as { ENCRYPTION_KEY_PREVIOUS?: string }).ENCRYPTION_KEY_PREVIOUS = undefined;
    expect(decrypt(reencrypted)).toBe(plaintext);
  });

  it('rejects unsupported versions, malformed payloads, and tampered ciphertexts', () => {
    const valid = encrypt('secret-value');
    const parts = valid.split(':');

    expect(() => decrypt(`v2:${parts[1]}:${parts[2]}:${parts[3]}`)).toThrow(/Unsupported/);
    expect(() => decrypt('bad-format')).toThrow(/Malformed/);

    const tamperedCipher = `${parts[0]}:${parts[1]}:${parts[2]}:${'ff'.repeat(parts[3].length / 2)}`;
    expect(() => decrypt(tamperedCipher)).toThrow();
  });

  it('validates optional ENCRYPTION_KEY_PREVIOUS in envSchema', () => {
    const baseEnv = {
      NODE_ENV: 'test',
      PORT: '3000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'jwt_secret_at_least_32_characters_long',
      ENCRYPTION_KEY: 'valid_32_byte_aes_gcm_key_000001',
      KEY_HASH_PEPPER: 'pepper_at_least_16_chars',
    };

    expect(envSchema.safeParse(baseEnv).success).toBe(true);
    expect(
      envSchema.safeParse({
        ...baseEnv,
        ENCRYPTION_KEY_PREVIOUS: 'prev__32_byte_aes_gcm_key_000002',
      }).success
    ).toBe(true);
    expect(
      envSchema.safeParse({
        ...baseEnv,
        ENCRYPTION_KEY_PREVIOUS: 'too-short',
      }).success
    ).toBe(false);
  });
});
