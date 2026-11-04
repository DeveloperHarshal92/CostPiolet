import { HealthResponse } from '@costpiolet/shared';
import { redis } from '../../lib/redis.js';
import { prisma } from '../../lib/prisma.js';

export class HealthService {
  public async getHealth(): Promise<HealthResponse['data']> {
    // Real Database check via Prisma SELECT 1
    let isDbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      isDbOk = true;
    } catch {
      isDbOk = false;
    }

    // Real Redis ping
    let isRedisOk = false;
    try {
      const pingResult = await redis.ping();
      isRedisOk = pingResult === 'PONG';
    } catch {
      isRedisOk = false;
    }

    const status: 'ok' | 'degraded' = isDbOk && isRedisOk ? 'ok' : 'degraded';

    return {
      status,
      db: isDbOk ? 'ok' : 'down',
      redis: isRedisOk ? 'ok' : 'down',
      timestamp: new Date().toISOString(),
    };
  }
}

export const healthService = new HealthService();
