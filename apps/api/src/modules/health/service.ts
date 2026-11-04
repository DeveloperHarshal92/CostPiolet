import { HealthResponse } from '@costpiolet/shared';
import { redis } from '../../lib/redis.js';

export class HealthService {
  public async getHealth(): Promise<HealthResponse['data']> {
    // Database check (Phase 1 uses connection stub, Phase 2 connects Prisma)
    const isDbOk = true;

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
