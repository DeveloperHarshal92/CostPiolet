import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/index.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { errorHandler } from './middleware/error-handler.js';
import { registerRoutes } from './routes/index.js';

export const createApp = () => {
  const app = express();

  // 1. Request ID tracking
  app.use(requestIdMiddleware);

  // 2. Security headers
  app.use(helmet());

  // 3. CORS restricted strictly to FRONTEND_URL
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    })
  );

  // 4. Global JSON body parser (1MB for Dashboard APIs)
  app.use(express.json({ limit: '1mb' }));

  // 5. Mount application routes
  app.use(registerRoutes());

  // 6. Centralized Error Handler (strictly last)
  app.use(errorHandler);

  return app;
};

