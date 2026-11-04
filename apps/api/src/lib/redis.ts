import { Redis } from 'ioredis';
import { env } from '../config/index.js';
import { logger } from './logger.js';

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  retryStrategy(times) {
    if (times > 3) {
      return null;
    }
    return Math.min(times * 200, 1000);
  },
  lazyConnect: true,
  enableOfflineQueue: false,
});

redis.on('error', (err) => {
  logger.warn({ msg: 'Redis error', err: (err as Error).message });
});

