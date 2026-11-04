import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { encrypt, decrypt } from '../src/lib/encryption.js';
import { hashApiKey, hashRefreshToken } from '../src/lib/hashing.js';
import { MODEL_PRICING, calculateCost } from '../src/config/pricing.js';
import { main as runSeed } from '../prisma/seed.js';

describe('Phase 2 Database & Prisma Foundation', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    // Clean up test data created during test execution (preserve demo user if desired, or clean test-specific users)
    await prisma.cacheEntry.deleteMany({
      where: { prompt_text: { startsWith: 'test_' } },
    });
    await prisma.usageLog.deleteMany({
      where: { model: { startsWith: 'test-' } },
    });
    await prisma.apiKey.deleteMany({
      where: { name: { startsWith: 'Test ' } },
    });
    await prisma.providerKey.deleteMany({
      where: { user: { email: { contains: 'test-db-' } } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: 'test-db-' } },
    });
    await prisma.$disconnect();
  });

  describe('1. Cryptographic and Hashing Utilities', () => {
    it('AES-256-GCM correctly encrypts and decrypts provider keys', () => {
      const plaintext = 'AIzaSyA_TEST_GEMINI_KEY_SECRET_12345';
      const encrypted = encrypt(plaintext);

      expect(encrypted).not.toBe(plaintext);
      expect(encrypted).toContain(':'); // format: iv:authTag:ciphertext

      const decrypted = decrypt(encrypted);
      expect(decrypted).toBe(plaintext);
    });

    it('decrypt throws an error for tampered ciphertext or wrong auth tag', () => {
      const plaintext = 'super-secret-key';
      const encrypted = encrypt(plaintext);
      const parts = encrypted.split(':');
      // Tamper with the ciphertext component
      parts[2] = 'tampered' + parts[2].substring(8);
      const tampered = parts.join(':');

      expect(() => decrypt(tampered)).toThrow();
    });

    it('hashApiKey deterministically produces SHA-256 + pepper hash', () => {
      const rawKey = 'cp_live_1234567890abcdef12345678';
      const hash1 = hashApiKey(rawKey);
      const hash2 = hashApiKey(rawKey);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64); // 32 bytes hex = 64 characters
      expect(hash1).not.toBe(rawKey);
    });

    it('hashRefreshToken deterministically produces SHA-256 hash', () => {
      const rawToken = 'sample_refresh_token_uuid_or_random';
      const hash1 = hashRefreshToken(rawToken);
      const hash2 = hashRefreshToken(rawToken);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });
  });

  describe('2. Pricing Configuration & Cost Calculations', () => {
    it('contains pricing configuration for core supported models', () => {
      expect(MODEL_PRICING['gemini-1.5-flash']).toBeDefined();
      expect(MODEL_PRICING['gemini-1.5-pro']).toBeDefined();
      expect(MODEL_PRICING['gpt-4o-mini']).toBeDefined();
      expect(MODEL_PRICING['gpt-4o']).toBeDefined();
    });

    it('calculates cost accurately using exact token pricing', () => {
      // gemini-1.5-flash: prompt: 0.075 per 1M, completion: 0.30 per 1M
      const cost = calculateCost('gemini-1.5-flash', 1000000, 1000000);
      expect(cost).toBeCloseTo(0.375, 4);
    });

    it('defaults unknown models to zero cost without crashing', () => {
      const cost = calculateCost('unknown-model-xyz', 1000, 1000);
      expect(cost).toBe(0);
    });
  });

  describe('3. Database Connection and PostgreSQL Extensions', () => {
    it('executes SELECT 1 on the database connection', async () => {
      const result = await prisma.$queryRaw<Array<{ res: number }>>`SELECT 1 as res`;
      expect(result).toHaveLength(1);
      expect(result[0].res).toBe(1);
    });

    it('verifies citext, pgcrypto, and vector extensions are active in PostgreSQL', async () => {
      const extensions = await prisma.$queryRaw<Array<{ extname: string }>>`
        SELECT extname FROM pg_extension WHERE extname IN ('citext', 'pgcrypto', 'vector');
      `;
      const extNames = extensions.map((e) => e.extname);
      expect(extNames).toContain('citext');
      expect(extNames).toContain('pgcrypto');
      expect(extNames).toContain('vector');
    });
  });

  describe('4. User Model & citext Case-Insensitive Email', () => {
    it('creates a user and enforces case-insensitive email uniqueness via citext', async () => {
      const emailLower = 'test-db-user-1@costpiolet.local';
      const emailUpper = 'TEST-DB-USER-1@costpiolet.local';

      const user = await prisma.user.create({
        data: {
          email: emailLower,
          name: 'Case Test User',
          auth_provider: 'email',
          password_hash: '$2b$12$somevalidhashsamplevaluehereforpasswordhash123',
        },
      });
      expect(user.id).toBeDefined();

      // Attempting to create duplicate with uppercase should fail
      await expect(
        prisma.user.create({
          data: {
            email: emailUpper,
            name: 'Duplicate Case Test',
            auth_provider: 'email',
            password_hash: '$2b$12$somevalidhashsamplevaluehereforpasswordhash123',
          },
        })
      ).rejects.toThrow();
    });

    it('enforces password_hash requirement when auth_provider is email', async () => {
      await expect(
        prisma.user.create({
          data: {
            email: 'test-db-nopass@costpiolet.local',
            name: 'No Password Email User',
            auth_provider: 'email',
            password_hash: null,
          },
        })
      ).rejects.toThrow();
    });
  });

  describe('5. Provider Keys Constraints & Security', () => {
    it('enforces one key per provider per user uniqueness', async () => {
      const user = await prisma.user.create({
        data: {
          email: 'test-db-provider-user@costpiolet.local',
          name: 'Provider User',
          auth_provider: 'email',
          password_hash: '$2b$12$somevalidhashsamplevaluehereforpasswordhash123',
        },
      });

      const encryptedKey1 = encrypt('key-gemini-1');
      await prisma.providerKey.create({
        data: {
          user_id: user.id,
          provider: 'gemini',
          key_encrypted: encryptedKey1,
          priority: 1,
        },
      });

      // Second key for same user and same provider 'gemini' must fail
      const encryptedKey2 = encrypt('key-gemini-2');
      await expect(
        prisma.providerKey.create({
          data: {
            user_id: user.id,
            provider: 'gemini',
            key_encrypted: encryptedKey2,
            priority: 2,
          },
        })
      ).rejects.toThrow();
    });

    it('enforces priority between 1 and 3 (CHECK constraint)', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });

      // Priority 0 is invalid
      await expect(
        prisma.providerKey.create({
          data: {
            user_id: user.id,
            provider: 'openai',
            key_encrypted: encrypt('key-openai'),
            priority: 0,
          },
        })
      ).rejects.toThrow();

      // Priority 4 is invalid
      await expect(
        prisma.providerKey.create({
          data: {
            user_id: user.id,
            provider: 'openai',
            key_encrypted: encrypt('key-openai'),
            priority: 4,
          },
        })
      ).rejects.toThrow();
    });
  });

  describe('6. API Keys & Constraints', () => {
    it('creates API key and validates unique key_hash', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });

      const rawKey = 'cp_testkey1234567890abcdef123456';
      const keyPrefix = rawKey.slice(0, 12);
      const keyHash = hashApiKey(rawKey);

      const apiKey = await prisma.apiKey.create({
        data: {
          user_id: user.id,
          name: 'Test App API Key',
          key_hash: keyHash,
          key_prefix: keyPrefix,
          daily_token_quota: 20000,
          cache_threshold: 0.92,
        },
      });
      expect(apiKey.id).toBeDefined();
      expect(apiKey.key_prefix).toBe(keyPrefix);

      // Duplicate key_hash must fail
      await expect(
        prisma.apiKey.create({
          data: {
            user_id: user.id,
            name: 'Duplicate Key',
            key_hash: keyHash,
            key_prefix: keyPrefix,
          },
        })
      ).rejects.toThrow();
    });

    it('fails when creating an API key with non-positive daily_token_quota (CHECK constraint)', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });

      await expect(
        prisma.apiKey.create({
          data: {
            user_id: user.id,
            name: 'Zero Quota Key',
            key_hash: hashApiKey('cp_zero_quota_1234567890abcdef'),
            key_prefix: 'cp_zero_qu',
            daily_token_quota: 0,
          },
        })
      ).rejects.toThrow();
    });

    it('enforces cache_threshold between 0.80 and 0.99 (CHECK constraint)', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });

      // 0.79 should fail
      await expect(
        prisma.apiKey.create({
          data: {
            user_id: user.id,
            name: 'Low Threshold',
            key_hash: hashApiKey('cp_low_thresh_1234567890abcdef'),
            key_prefix: 'cp_low_th',
            cache_threshold: 0.79,
          },
        })
      ).rejects.toThrow();

      // 1.00 should fail
      await expect(
        prisma.apiKey.create({
          data: {
            user_id: user.id,
            name: 'High Threshold',
            key_hash: hashApiKey('cp_high_thresh_1234567890abcdef'),
            key_prefix: 'cp_high_th',
            cache_threshold: 1.0,
          },
        })
      ).rejects.toThrow();
    });
  });

  describe('7. Usage Logs & Privacy Preservation', () => {
    it('enforces total_tokens = prompt_tokens + completion_tokens CHECK constraint', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });
      const apiKey = await prisma.apiKey.findFirstOrThrow({
        where: { user_id: user.id },
      });

      // Mismatched token counts (10 + 20 != 35) must fail
      await expect(
        prisma.usageLog.create({
          data: {
            user_id: user.id,
            api_key_id: apiKey.id,
            provider: 'gemini',
            model: 'test-gemini-1.5-flash',
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 35, // Incorrect sum
            cost_usd: 0.0001,
            latency_ms: 120,
            cached: false,
            status: 'success',
          },
        })
      ).rejects.toThrow();
    });

    it('enforces status rules: success requires error_code NULL, failed requires error_code NOT NULL', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });
      const apiKey = await prisma.apiKey.findFirstOrThrow({
        where: { user_id: user.id },
      });

      // Success with error_code must fail
      await expect(
        prisma.usageLog.create({
          data: {
            user_id: user.id,
            api_key_id: apiKey.id,
            provider: 'gemini',
            model: 'test-gemini-1.5-flash',
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            cost_usd: 0.0001,
            latency_ms: 120,
            cached: false,
            status: 'success',
            error_code: 'RATE_LIMIT_EXCEEDED', // Invalid: success cannot have error code
          },
        })
      ).rejects.toThrow();

      // Failed with NULL error_code must fail
      await expect(
        prisma.usageLog.create({
          data: {
            user_id: user.id,
            api_key_id: apiKey.id,
            provider: 'gemini',
            model: 'test-gemini-1.5-flash',
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            cost_usd: 0,
            latency_ms: 50,
            cached: false,
            status: 'failed',
            error_code: null, // Invalid: failed must have error code
          },
        })
      ).rejects.toThrow();
    });

    it('enforces cached=true requires cache_similarity (0.0 to 1.0); cached=false requires NULL', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });
      const apiKey = await prisma.apiKey.findFirstOrThrow({
        where: { user_id: user.id },
      });

      // cached=true but similarity is NULL must fail
      await expect(
        prisma.usageLog.create({
          data: {
            user_id: user.id,
            api_key_id: apiKey.id,
            provider: 'gemini',
            model: 'test-gemini-1.5-flash',
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            cost_usd: 0,
            latency_ms: 15,
            cached: true,
            cache_similarity: null, // Invalid
            status: 'success',
          },
        })
      ).rejects.toThrow();

      // cached=false but similarity is provided must fail
      await expect(
        prisma.usageLog.create({
          data: {
            user_id: user.id,
            api_key_id: apiKey.id,
            provider: 'gemini',
            model: 'test-gemini-1.5-flash',
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            cost_usd: 0.0001,
            latency_ms: 120,
            cached: false,
            cache_similarity: 0.95, // Invalid
            status: 'success',
          },
        })
      ).rejects.toThrow();
    });

    it('verifies usage_logs table has NO prompt column (Privacy Rule)', async () => {
      const columns = await prisma.$queryRaw<Array<{ column_name: string }>>`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'usage_logs';
      `;
      const colNames = columns.map((c) => c.column_name);

      expect(colNames).not.toContain('prompt');
      expect(colNames).not.toContain('prompt_text');
      expect(colNames).not.toContain('request_body');
      expect(colNames).toContain('cost_usd');
      expect(colNames).toContain('latency_ms');
      expect(colNames).toContain('total_tokens');
    });
  });

  describe('8. Cache Entries & 768-dim Vector Support', () => {
    it('verifies cache_entries prompt_embedding column exists with vector type', async () => {
      const columns = await prisma.$queryRaw<Array<{ column_name: string; udt_name: string }>>`
        SELECT column_name, udt_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'cache_entries' AND column_name = 'prompt_embedding';
      `;
      expect(columns).toHaveLength(1);
      expect(columns[0].udt_name).toBe('vector');
    });

    it('inserts a test cache entry using raw SQL with a 768-dimensional vector', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });
      const apiKey = await prisma.apiKey.findFirstOrThrow({
        where: { user_id: user.id },
      });

      // Generate a 768-dimension dummy vector string: [0.001, 0.002, ...]
      const vectorValues = Array.from({ length: 768 }, (_, i) => (i * 0.001).toFixed(4)).join(',');
      const vectorString = `[${vectorValues}]`;

      await prisma.$executeRawUnsafe(`
        INSERT INTO cache_entries (
          id, api_key_id, prompt_text, prompt_embedding, answer_text, model, tokens_saved_estimate, created_at
        ) VALUES (
          gen_random_uuid(),
          '${apiKey.id}'::uuid,
          'test_prompt_hello_world',
          '${vectorString}'::vector,
          'test_answer_hello_back',
          'gemini-1.5-flash',
          50,
          NOW()
        );
      `);

      const entry = await prisma.cacheEntry.findFirst({
        where: { prompt_text: 'test_prompt_hello_world' },
      });
      expect(entry).toBeDefined();
      expect(entry?.answer_text).toBe('test_answer_hello_back');
      expect(entry?.tokens_saved_estimate).toBe(50);
    });
  });

  describe('9. Foreign Keys & Deletion Behavior', () => {
    it('prevents deleting an API key when usage_logs reference it (ON DELETE RESTRICT)', async () => {
      const user = await prisma.user.findFirstOrThrow({
        where: { email: 'test-db-provider-user@costpiolet.local' },
      });
      const apiKey = await prisma.apiKey.findFirstOrThrow({
        where: { user_id: user.id },
      });

      // Insert valid log
      await prisma.usageLog.create({
        data: {
          user_id: user.id,
          api_key_id: apiKey.id,
          provider: 'gemini',
          model: 'test-restrict-model',
          prompt_tokens: 10,
          completion_tokens: 15,
          total_tokens: 25,
          cost_usd: 0.00005,
          latency_ms: 100,
          cached: false,
          status: 'success',
        },
      });

      // Attempting to delete the API key should fail because of RESTRICT foreign key
      await expect(
        prisma.apiKey.delete({
          where: { id: apiKey.id },
        })
      ).rejects.toThrow();
    });
  });

  describe('10. Database Seed Verification & Idempotency', () => {
    it('re-executing the seed script succeeds idempotently without creating duplicate records', async () => {
      await expect(runSeed()).resolves.not.toThrow();

      const usersCount = await prisma.user.count({
        where: { email: 'demo@costpiolet.local' },
      });
      expect(usersCount).toBe(1);

      const demoUser = await prisma.user.findUniqueOrThrow({
        where: { email: 'demo@costpiolet.local' },
        include: {
          provider_keys: true,
          api_keys: true,
        },
      });

      expect(demoUser.provider_keys).toHaveLength(1);
      expect(demoUser.provider_keys[0].provider).toBe('gemini');

      expect(demoUser.api_keys).toHaveLength(1);
      expect(demoUser.api_keys[0].key_prefix).toBe('cp_devdemo12');
    });
  });
});
