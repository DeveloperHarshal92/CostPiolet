import crypto from 'node:crypto';
import { env } from '../config/index.js';

/**
 * Parses the raw ENCRYPTION_KEY environment variable.
 * Must evaluate to exactly 32 bytes (256 bits).
 * Supports 64-character hexadecimal or 32-character ASCII/UTF-8.
 */
export const getEncryptionKey = (): Buffer => {
  const rawKey = env.ENCRYPTION_KEY;
  if (!rawKey) {
    throw new Error('ENCRYPTION_KEY is required');
  }

  // 1. If 64 hex characters, decode as hex
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }

  // 2. If exactly 32 characters, treat as 32-byte string buffer
  const buf = Buffer.from(rawKey, 'utf8');
  if (buf.length === 32) {
    return buf;
  }

  throw new Error(`ENCRYPTION_KEY must be exactly 32 bytes (got ${buf.length} bytes from string, or 64 hex characters)`);
};

/**
 * Encrypts plaintext using AES-256-GCM.
 * Output format: "iv:authTag:ciphertext" (all in hex).
 */
export const encrypt = (plaintext: string): string => {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12); // Standard 12-byte IV for GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
};

/**
 * Decrypts a ciphertext in "iv:authTag:ciphertext" format using AES-256-GCM.
 */
export const decrypt = (encryptedPayload: string): string => {
  const key = getEncryptionKey();
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload format. Expected iv:authTag:ciphertext');
  }

  const [ivHex, authTagHex, ciphertextHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
};

