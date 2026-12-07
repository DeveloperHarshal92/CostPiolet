import crypto from 'node:crypto';
import { env } from '../config/index.js';

const CIPHERTEXT_FORMAT_VERSION = 'v1';

/**
 * Parses a raw encryption key string into a 32-byte Buffer.
 * Supports 64-character hexadecimal or 32-byte UTF-8.
 */
export const parseEncryptionKey = (rawKey: string | undefined, varName = 'ENCRYPTION_KEY'): Buffer => {
  if (!rawKey || rawKey.trim() === '') {
    throw new Error(`${varName} is required`);
  }

  // 1. If 64 hex characters, decode as hex
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }

  // 2. If exactly 32 UTF-8 bytes, treat as 32-byte string buffer
  const buf = Buffer.from(rawKey, 'utf8');
  if (buf.length === 32) {
    return buf;
  }

  throw new Error(`${varName} must be exactly 32 bytes (got ${buf.length} bytes from string, or 64 hex characters)`);
};

/**
 * Parses the primary ENCRYPTION_KEY environment variable.
 * Must evaluate to exactly 32 bytes (256 bits).
 */
export const getEncryptionKey = (): Buffer => {
  return parseEncryptionKey(env.ENCRYPTION_KEY, 'ENCRYPTION_KEY');
};

/**
 * Encrypts plaintext using AES-256-GCM with the current ENCRYPTION_KEY.
 * Output format: "v1:iv:authTag:ciphertext" (hex-encoded binary parts).
 */
export const encrypt = (plaintext: string): string => {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12); // Standard 12-byte IV for GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `${CIPHERTEXT_FORMAT_VERSION}:${iv.toString('hex')}:${authTag}:${encrypted}`;
};

const decryptWithKey = (
  key: Buffer,
  iv: Buffer,
  authTag: Buffer,
  ciphertextHex: string
): string => {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
};

/**
 * Decrypts a ciphertext in "v1:iv:authTag:ciphertext" or legacy "iv:authTag:ciphertext" format.
 * Tries current ENCRYPTION_KEY first, then falls back to ENCRYPTION_KEY_PREVIOUS if configured.
 */
export const decrypt = (encryptedPayload: string): string => {
  const parts = encryptedPayload.split(':');

  let ivHex: string;
  let authTagHex: string;
  let ciphertextHex: string;

  if (parts.length === 4) {
    const [version, ivPart, tagPart, cipherPart] = parts;
    if (version !== CIPHERTEXT_FORMAT_VERSION) {
      throw new Error(`Unsupported ciphertext format version: ${version}`);
    }
    ivHex = ivPart;
    authTagHex = tagPart;
    ciphertextHex = cipherPart;
  } else if (parts.length === 3) {
    // Legacy unversioned Phase 2/3 format treated as v1
    [ivHex, authTagHex, ciphertextHex] = parts;
  } else {
    throw new Error(
      'Malformed encrypted payload format. Expected v1:iv:authTag:ciphertext or iv:authTag:ciphertext'
    );
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error('Malformed encrypted payload metadata');
  }

  const primaryKey = getEncryptionKey();
  try {
    return decryptWithKey(primaryKey, iv, authTag, ciphertextHex);
  } catch (primaryErr) {
    if (env.ENCRYPTION_KEY_PREVIOUS) {
      const previousKey = parseEncryptionKey(
        env.ENCRYPTION_KEY_PREVIOUS,
        'ENCRYPTION_KEY_PREVIOUS'
      );
      return decryptWithKey(previousKey, iv, authTag, ciphertextHex);
    }
    throw primaryErr;
  }
};

