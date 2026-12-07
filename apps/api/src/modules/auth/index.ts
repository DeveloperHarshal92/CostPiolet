import { Router } from 'express';
import { LoginRequestSchema, SignupRequestSchema } from '@costpiolet/shared';
import { validateRequest } from '../../middleware/validate.js';
import {
  loginRateLimiter,
  refreshRateLimiter,
  signupRateLimiter,
} from '../../middleware/rate-limit.js';
import {
  googleAuthCallbackHandler,
  googleAuthStartHandler,
  loginHandler,
  logoutHandler,
  refreshHandler,
  signupHandler,
} from './controller.js';

const authRouter = Router();

authRouter.post(
  '/signup',
  signupRateLimiter,
  validateRequest({ body: SignupRequestSchema }),
  signupHandler
);

authRouter.post(
  '/login',
  loginRateLimiter,
  validateRequest({ body: LoginRequestSchema }),
  loginHandler
);

authRouter.post('/refresh', refreshRateLimiter, refreshHandler);

authRouter.post('/logout', logoutHandler);

authRouter.get('/google', googleAuthStartHandler);

authRouter.get('/google/callback', googleAuthCallbackHandler);

export { authRouter };
export { authService, GoogleReauthPayloadSchema, toPublicUser } from './service.js';
export { authRepository } from './repository.js';
