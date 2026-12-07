import { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { ApiError } from '../lib/errors.js';

export interface RateLimitOptions {
  windowSeconds: number;
  maxRequests: number;
  keyPrefix: string;
  keyExtractor?: (req: Request) => string;
}

const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call("TTL", KEYS[1])
return { current, ttl }
`;

const REDIS_OP_TIMEOUT_MS = 300;

const getClientIp = (req: Request): string => {
  return req.ip || req.socket.remoteAddress || 'unknown';
};

const ensureRedisReady = async (): Promise<boolean> => {
  if (redis.status === 'ready') {
    return true;
  }
  if (redis.status === 'wait') {
    try {
      await Promise.race([
        redis.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Redis connect timeout')), REDIS_OP_TIMEOUT_MS)),
      ]);
      return (redis.status as string) === 'ready';
    } catch {
      return false;
    }
  }
  return false;
};

/**
 * Redis-backed rate limiter with graceful fail-open degradation (PRD NFR-R-03).
 */
export const createRateLimiter = (options: RateLimitOptions) => {
  const { windowSeconds, maxRequests, keyPrefix, keyExtractor } = options;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const identifier = keyExtractor ? keyExtractor(req) : getClientIp(req);
    const key = `ratelimit:${keyPrefix}:${identifier}`;

    try {
      const ready = await ensureRedisReady();
      if (!ready) {
        logger.warn({ msg: 'Rate limiter bypassed: Redis unavailable', keyPrefix });
        next();
        return;
      }

      const rawResult = await Promise.race([
        redis.eval(RATE_LIMIT_LUA, 1, key, String(windowSeconds)),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Redis eval timeout')), REDIS_OP_TIMEOUT_MS)
        ),
      ]);

      const [count, ttl] = Array.isArray(rawResult)
        ? [Number(rawResult[0]), Math.max(Number(rawResult[1]), 1)]
        : [1, windowSeconds];

      const resetEpoch = Math.floor(Date.now() / 1000) + ttl;
      const remaining = Math.max(maxRequests - count, 0);

      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(resetEpoch));

      if (count > maxRequests) {
        res.setHeader('Retry-After', String(ttl));
        next(new ApiError('RATE_LIMITED', 429, 'Too many requests. Please try again later.'));
        return;
      }

      next();
    } catch (err) {
      logger.warn({
        msg: 'Rate limiter failed open due to Redis error',
        keyPrefix,
        err: err instanceof Error ? err.message : 'Unknown error',
      });
      next();
    }
  };
};

export const loginRateLimiter = createRateLimiter({
  windowSeconds: 60,
  maxRequests: 10,
  keyPrefix: 'auth:login',
  keyExtractor: (req) => {
    const ip = getClientIp(req);
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'anonymous';
    return `${ip}:${email}`;
  },
});

export const signupRateLimiter = createRateLimiter({
  windowSeconds: 60,
  maxRequests: 5,
  keyPrefix: 'auth:signup',
});

export const refreshRateLimiter = createRateLimiter({
  windowSeconds: 60,
  maxRequests: 30,
  keyPrefix: 'auth:refresh',
});
