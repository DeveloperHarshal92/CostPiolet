import { createApp } from './app.js';
import { env } from './config/index.js';
import { logger } from './lib/logger.js';
import { redis } from './lib/redis.js';
import { disconnectPrisma } from './lib/prisma.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`CostPiolet API listening on port ${env.PORT} [${env.NODE_ENV}]`);
  logger.info(`Health check available at http://localhost:${env.PORT}/health`);
});

const handleShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Gracefully shutting down...`);
  server.close(async () => {
    try {
      await redis.quit();
      await disconnectPrisma();
      logger.info('Clean shutdown completed.');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  });
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
