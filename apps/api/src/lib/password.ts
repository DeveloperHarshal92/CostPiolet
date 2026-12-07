import bcrypt from 'bcrypt';
import { ApiError } from './errors.js';

export const BCRYPT_COST = 12;
export const MAX_PASSWORD_BYTES = 72;

// Precomputed valid bcrypt hash (cost 12) used to equalize login timing on missing/OAuth accounts
const DUMMY_PASSWORD_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO6v7kM8w2V7oQeX8lJ0g2q3s4u5w6y7a';

export const assertPasswordByteLength = (password: string): void => {
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new ApiError('INVALID_REQUEST', 400, 'Password must not exceed 72 UTF-8 bytes.');
  }
};

export const hashPassword = async (password: string): Promise<string> => {
  if (password.length < 8) {
    throw new ApiError('INVALID_REQUEST', 400, 'Password must be at least 8 characters.');
  }
  assertPasswordByteLength(password);
  return bcrypt.hash(password, BCRYPT_COST);
};

export const verifyPassword = async (password: string, passwordHash: string): Promise<boolean> => {
  if (!password || Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
};

export const verifyDummyPassword = async (password: string): Promise<void> => {
  if (password && Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
  }
};
