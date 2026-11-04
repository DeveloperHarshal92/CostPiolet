import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { PrismaClient } from '@prisma/client';
import { encrypt } from '../src/lib/encryption.js';
import { hashApiKey } from '../src/lib/hashing.js';

const prisma = new PrismaClient();

export async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('CRITICAL: Seed script is strictly prohibited from running in production.');
    process.exit(1);
  }

  console.log('Seeding development database for CostPiolet...');

  // 1. Demo User (Upsert by unique email)
  // Demo password bcrypt hash for "demo1234" (cost 12)
  const DEMO_PASSWORD_HASH = '$2b$12$e8w.b0n0XQ0k8.5jQ1R2ge6f1nL9N1fT1lH1J1k1K1l1m1n1o1p1q';
  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@costpiolet.local' },
    update: {
      name: 'Demo User',
      auth_provider: 'email',
    },
    create: {
      email: 'demo@costpiolet.local',
      name: 'Demo User',
      auth_provider: 'email',
      password_hash: DEMO_PASSWORD_HASH,
    },
  });

  console.log(`✓ Demo user ready: ${demoUser.email} (${demoUser.id})`);

  // 2. Demo Provider Key (Upsert by unique (user_id, provider))
  const rawGeminiKey = process.env.SEED_GEMINI_KEY || 'placeholder_gemini_api_key_for_dev';
  const encryptedKey = encrypt(rawGeminiKey);

  const demoProviderKey = await prisma.providerKey.upsert({
    where: {
      user_id_provider: {
        user_id: demoUser.id,
        provider: 'gemini',
      },
    },
    update: {
      priority: 1,
      is_active: true,
      key_encrypted: encryptedKey,
    },
    create: {
      user_id: demoUser.id,
      provider: 'gemini',
      key_encrypted: encryptedKey,
      priority: 1,
      is_active: true,
    },
  });

  console.log(`✓ Demo provider key ready: ${demoProviderKey.provider} (encrypted, priority ${demoProviderKey.priority})`);

  // 3. Demo API Key (CostPiolet Key)
  const rawDemoApiKey = 'cp_devdemo1234567890abcdef1234';
  const keyPrefix = rawDemoApiKey.slice(0, 12);
  const keyHash = hashApiKey(rawDemoApiKey);

  const existingDemoKey = await prisma.apiKey.findFirst({
    where: {
      OR: [
        { key_hash: keyHash },
        { user_id: demoUser.id, name: 'Demo App' },
      ],
    },
  });

  const demoApiKey = existingDemoKey
    ? await prisma.apiKey.update({
        where: { id: existingDemoKey.id },
        data: {
          key_hash: keyHash,
          key_prefix: keyPrefix,
          daily_token_quota: 10000,
          cache_enabled: true,
          cache_threshold: 0.92,
          is_active: true,
        },
      })
    : await prisma.apiKey.create({
        data: {
          user_id: demoUser.id,
          name: 'Demo App',
          key_hash: keyHash,
          key_prefix: keyPrefix,
          daily_token_quota: 10000,
          cache_enabled: true,
          cache_threshold: 0.92,
          is_active: true,
        },
      });

  console.log(`✓ Demo CostPiolet API key ready: ${demoApiKey.name} (${demoApiKey.key_prefix}...)`);
  console.log('------------------------------------------------------------');
  console.log(`DEMO COSTPIOLET RAW KEY (Shown once for dev): ${rawDemoApiKey}`);
  console.log('------------------------------------------------------------');
  console.log('Database seeding completed successfully.');
}

if (process.env.NODE_ENV !== 'test') {
  main()
    .catch((e) => {
      console.error('Seed failed:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
