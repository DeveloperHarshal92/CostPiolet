import { Router } from 'express';
import { healthRouter } from '../modules/health/index.js';

export const registerRoutes = (): Router => {
  const router = Router();

  // Root health endpoints (both /health and /v1/health per spec)
  router.use('/health', healthRouter);
  router.use('/v1/health', healthRouter);

  return router;
};

