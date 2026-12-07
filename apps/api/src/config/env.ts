import { z } from 'zod';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env files from apps/api, repository root, and current working directory
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

/**
 * Loads a secret from /run/secrets/ (Docker Compose secrets) or local secrets/ directory
 * if the environment variable is not already defined or is an empty string.
 */
const loadSecret = (secretName: string, envVarName: string): void => {
  const currentVal = process.env[envVarName];
  if (!currentVal || currentVal.trim() === '') {
    const candidatePaths = [
      path.join('/run/secrets', secretName),
      path.resolve(process.cwd(), 'secrets', `${secretName}.txt`),
      path.resolve(__dirname, '../../../../secrets', `${secretName}.txt`),
    ];
    for (const secretPath of candidatePaths) {
      try {
        if (fs.existsSync(secretPath)) {
          const content = fs.readFileSync(secretPath, 'utf-8').trim();
          if (content) {
            process.env[envVarName] = content;
            break;
          }
        }
      } catch {
        // Fall through to next candidate or let Zod schema validate
      }
    }
  }
};

// Siphon file-backed secrets into process.env before schema validation
loadSecret('jwt_secret', 'JWT_SECRET');
loadSecret('encryption_key', 'ENCRYPTION_KEY');
loadSecret('encryption_key_previous', 'ENCRYPTION_KEY_PREVIOUS');
loadSecret('key_hash_pepper', 'KEY_HASH_PEPPER');
loadSecret('embedding_api_key', 'EMBEDDING_API_KEY');

export const isValidEncryptionKey = (rawKey: string): boolean => {
  if (!rawKey || rawKey.trim() === '') {
    return false;
  }
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return true;
  }
  return Buffer.byteLength(rawKey, 'utf8') === 32;
};

const optionalNonWhitespaceString = z
  .string()
  .optional()
  .refine(
    (val) => val === undefined || val === '' || val.trim().length > 0,
    'Configuration value must not be whitespace-only'
  )
  .transform((val) => (val === '' ? undefined : val?.trim()));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().trim().min(1, 'REDIS_URL is required'),
  JWT_SECRET: z.string().trim().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES: z.string().trim().default('15m'),
  REFRESH_TOKEN_EXPIRES: z.string().trim().default('7d'),
  ENCRYPTION_KEY: z
    .string()
    .refine(
      isValidEncryptionKey,
      'ENCRYPTION_KEY must be exactly 32 UTF-8 bytes or 64 valid hexadecimal characters'
    ),
  ENCRYPTION_KEY_PREVIOUS: optionalNonWhitespaceString.refine(
    (val) => val === undefined || isValidEncryptionKey(val),
    'ENCRYPTION_KEY_PREVIOUS must be exactly 32 UTF-8 bytes or 64 valid hexadecimal characters'
  ),
  KEY_HASH_PEPPER: z.string().trim().min(16, 'KEY_HASH_PEPPER must be at least 16 characters'),
  GOOGLE_CLIENT_ID: optionalNonWhitespaceString,
  GOOGLE_CLIENT_SECRET: optionalNonWhitespaceString,
  GOOGLE_CALLBACK_URL: z.string().trim().default('http://localhost:3000/api/v1/auth/google/callback'),
  FRONTEND_URL: z.string().trim().default('http://localhost:5173'),
  API_URL: z.string().trim().default('http://localhost:3000'),
  EMBEDDING_PROVIDER: z.string().trim().default('gemini'),
  EMBEDDING_MODEL: z.string().trim().default('gemini-embedding-001'),
  EMBEDDING_API_KEY: optionalNonWhitespaceString,
  CACHE_THRESHOLD_DEFAULT: z.coerce.number().default(0.92),
  OLLAMA_URL: optionalNonWhitespaceString,
  LOG_LEVEL: z.string().trim().default('info'),
});

const parseEnv = () => {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('CRITICAL: Environment validation failed:');
    console.error(JSON.stringify(parsed.error.format(), null, 2));
    throw new Error('Environment validation failed');
  }
  return parsed.data;
};

export const env = parseEnv();
