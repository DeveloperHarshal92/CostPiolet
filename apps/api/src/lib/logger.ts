import pino from 'pino';
import { env } from '../config/index.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.current_password',
      '*.new_password',
      '*.password_hash',
      '*.key_encrypted',
      'key_encrypted',
      '*.api_key',
      'api_key',
      '*.key',
      'key',
      '*.token_hash',
      '*.key_hash',
      'key_hash',
      '*.access_token',
      '*.refresh_token',
      '*.id_token',
      '*.client_secret',
      'access_token',
      'refresh_token',
      'id_token',
      'client_secret',
      'prompt_text',
      '*.prompt_text',
    ],
    censor: '[REDACTED]',
  },
  transport:
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});
