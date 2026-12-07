import { Router } from 'express';
import {
  ApiKeyIdParamSchema,
  CreateApiKeyRequestSchema,
  UpdateApiKeyRequestSchema,
} from '@costpiolet/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createKeyHandler,
  listKeysHandler,
  regenerateKeyHandler,
  revokeKeyHandler,
  updateKeyHandler,
} from './controller.js';

const apiKeysRouter = Router();

apiKeysRouter.use(requireAuth);

apiKeysRouter.get('/', listKeysHandler);

apiKeysRouter.post(
  '/',
  validateRequest({ body: CreateApiKeyRequestSchema }),
  createKeyHandler
);

apiKeysRouter.patch(
  '/:id',
  validateRequest({
    params: ApiKeyIdParamSchema,
    body: UpdateApiKeyRequestSchema,
  }),
  updateKeyHandler
);

apiKeysRouter.post(
  '/:id/regenerate',
  validateRequest({ params: ApiKeyIdParamSchema }),
  regenerateKeyHandler
);

apiKeysRouter.post(
  '/:id/revoke',
  validateRequest({ params: ApiKeyIdParamSchema }),
  revokeKeyHandler
);

export { apiKeysRouter };
export { apiKeysService } from './service.js';
export { apiKeysRepository } from './repository.js';
