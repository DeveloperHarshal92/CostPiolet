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
import { hashPassword } from '../src/lib/password.js';

const prisma = new PrismaClient();

export async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('CRITICAL: Seed script is strictly prohibited from running in production.');
    process.exit(1);
  }

  console.log('Seeding development database for CostPiolet...');

  // 1. Demo User (Upsert by unique email)
  // Dev-only demo password hash for "demo1234" (bcrypt cost 12)
  const demoPasswordHash = await hashPassword('demo1234');
  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@costpiolet.local' },
    update: {
      name: 'Demo User',
      auth_provider: 'email',
      password_hash: demoPasswordHash,
    },
    create: {
      email: 'demo@costpiolet.local',
      name: 'Demo User',
      auth_provider: 'email',
      password_hash: demoPasswordHash,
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
