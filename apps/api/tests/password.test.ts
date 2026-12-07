import { describe, it, expect } from 'vitest';
import {
  BCRYPT_COST,
  hashPassword,
  verifyPassword,
} from '../src/lib/password.js';

describe('Password Hashing & Verification Utilities', () => {
  it('hashes with bcrypt cost 12 and verifies valid password', async () => {
    const hash = await hashPassword('SuperSecure123!');
    expect(hash.startsWith(`$2b$${BCRYPT_COST}$`)).toBe(true);
    await expect(verifyPassword('SuperSecure123!', hash)).resolves.toBe(true);
    await expect(verifyPassword('WrongPassword!', hash)).resolves.toBe(false);
  });

  it('rejects passwords shorter than 8 characters', async () => {
    await expect(hashPassword('short7')).rejects.toThrow('at least 8 characters');
  });

  it('rejects passwords exceeding 72 UTF-8 bytes including multi-byte characters', async () => {
    const exactly72Ascii = 'a'.repeat(72);
    const hash = await hashPassword(exactly72Ascii);
    await expect(verifyPassword(exactly72Ascii, hash)).resolves.toBe(true);

    // 73 ASCII bytes -> rejected
    await expect(hashPassword('a'.repeat(73))).rejects.toThrow('72 UTF-8 bytes');

    // 19 4-byte emoji characters = 19 JS chars, 76 UTF-8 bytes -> rejected!
    const multiByteOver72 = '🔐'.repeat(19);
    expect(multiByteOver72.length).toBe(38);
    expect(Buffer.byteLength(multiByteOver72, 'utf8')).toBe(76);
    await expect(hashPassword(multiByteOver72)).rejects.toThrow('72 UTF-8 bytes');
    await expect(verifyPassword(multiByteOver72, hash)).resolves.toBe(false);
  });
});
