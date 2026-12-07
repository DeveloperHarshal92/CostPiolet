import { Router } from 'express';
import { healthRouter } from '../modules/health/index.js';
import { authRouter } from '../modules/auth/index.js';
import { usersRouter } from '../modules/users/index.js';
import { providerKeysRouter } from '../modules/provider-keys/index.js';
import { apiKeysRouter } from '../modules/api-keys/index.js';

export const registerRoutes = (): Router => {
  const router = Router();

  // Root health endpoints (both /health and /v1/health per spec)
  router.use('/health', healthRouter);
  router.use('/v1/health', healthRouter);

  // Dashboard API routes (/api/v1/*)
  router.use('/api/v1/auth', authRouter);
  router.use('/api/v1/users', usersRouter);
  router.use('/api/v1/providers', providerKeysRouter);
  router.use('/api/v1/keys', apiKeysRouter);

  return router;
};

