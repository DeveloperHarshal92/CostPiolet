import { Router } from 'express';
import {
  CreateProviderKeyRequestSchema,
  ProviderIdParamSchema,
  UpdateProviderKeyRequestSchema,
} from '@costpiolet/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createProviderHandler,
  deleteProviderHandler,
  listProvidersHandler,
  testProviderHandler,
  updateProviderHandler,
} from './controller.js';

const providerKeysRouter = Router();

providerKeysRouter.use(requireAuth);

providerKeysRouter.get('/', listProvidersHandler);

providerKeysRouter.post(
  '/',
  validateRequest({ body: CreateProviderKeyRequestSchema }),
  createProviderHandler
);

providerKeysRouter.patch(
  '/:id',
  validateRequest({
    params: ProviderIdParamSchema,
    body: UpdateProviderKeyRequestSchema,
  }),
  updateProviderHandler
);

providerKeysRouter.post(
  '/:id/test',
  validateRequest({ params: ProviderIdParamSchema }),
  testProviderHandler
);

providerKeysRouter.delete(
  '/:id',
  validateRequest({ params: ProviderIdParamSchema }),
  deleteProviderHandler
);

export { providerKeysRouter };
export { providerKeysService } from './service.js';
export { providerKeysRepository } from './repository.js';
