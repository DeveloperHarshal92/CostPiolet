import { Router } from 'express';
import {
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  UpdateProfileRequestSchema,
} from '@costpiolet/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  changePasswordHandler,
  deleteMeHandler,
  getMeHandler,
  updateMeHandler,
} from './controller.js';

const usersRouter = Router();

usersRouter.use(requireAuth);

usersRouter.get('/me', getMeHandler);

usersRouter.patch(
  '/me',
  validateRequest({ body: UpdateProfileRequestSchema }),
  updateMeHandler
);

usersRouter.patch(
  '/me/password',
  validateRequest({ body: ChangePasswordRequestSchema }),
  changePasswordHandler
);

usersRouter.delete(
  '/me',
  validateRequest({ body: DeleteAccountRequestSchema }),
  deleteMeHandler
);

export { usersRouter };
export { usersService } from './service.js';
export { usersRepository } from './repository.js';
