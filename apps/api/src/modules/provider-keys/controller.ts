import { Request, Response, NextFunction } from 'express';
import { CreateProviderKeyRequest, UpdateProviderKeyRequest } from '@costpiolet/shared';
import { ApiError } from '../../lib/errors.js';
import { providerKeysService } from './service.js';

const getAuthenticatedUserId = (req: Request): string => {
  if (!req.user?.id) {
    throw new ApiError('UNAUTHORIZED', 401, 'Authentication required.');
  }
  return req.user.id;
};

const getProviderIdParam = (req: Request): string => {
  const id = req.params.id;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new ApiError('INVALID_REQUEST', 400, 'Provider key ID is required.');
  }
  return id;
};

export const listProvidersHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const providers = await providerKeysService.listProviders(userId);
    res.status(200).json({
      data: providers,
      meta: { total: providers.length },
    });
  } catch (err) {
    next(err);
  }
};

export const createProviderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const body = req.body as CreateProviderKeyRequest;
    const created = await providerKeysService.createProvider(userId, body);
    res.status(201).json({
      data: created,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProviderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getProviderIdParam(req);
    const body = req.body as UpdateProviderKeyRequest;
    const updated = await providerKeysService.updateProvider(userId, id, body);
    res.status(200).json({
      data: updated,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const testProviderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getProviderIdParam(req);
    const result = await providerKeysService.testProvider(userId, id);
    res.status(200).json({
      data: result,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteProviderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getProviderIdParam(req);
    const result = await providerKeysService.deleteProvider(userId, id);
    res.status(200).json({
      data: result,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};
