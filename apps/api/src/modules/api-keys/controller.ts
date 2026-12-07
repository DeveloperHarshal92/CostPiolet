import { Request, Response, NextFunction } from 'express';
import { CreateApiKeyRequest, UpdateApiKeyRequest } from '@costpiolet/shared';
import { ApiError } from '../../lib/errors.js';
import { apiKeysService } from './service.js';

const ONE_TIME_KEY_WARNING = 'Copy this key now. You will not see it again.';

const getAuthenticatedUserId = (req: Request): string => {
  if (!req.user?.id) {
    throw new ApiError('UNAUTHORIZED', 401, 'Authentication required.');
  }
  return req.user.id;
};

const getApiKeyIdParam = (req: Request): string => {
  const id = req.params.id;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new ApiError('INVALID_REQUEST', 400, 'API key ID is required.');
  }
  return id;
};

export const listKeysHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const keys = await apiKeysService.listKeys(userId);
    res.status(200).json({
      data: keys,
      meta: { total: keys.length },
    });
  } catch (err) {
    next(err);
  }
};

export const createKeyHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const body = req.body as CreateApiKeyRequest;
    const created = await apiKeysService.createKey(userId, body);
    res.status(201).json({
      data: created,
      meta: { warning: ONE_TIME_KEY_WARNING },
    });
  } catch (err) {
    next(err);
  }
};

export const updateKeyHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getApiKeyIdParam(req);
    const body = req.body as UpdateApiKeyRequest;
    const updated = await apiKeysService.updateKey(userId, id, body);
    res.status(200).json({
      data: updated,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const regenerateKeyHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getApiKeyIdParam(req);
    const regenerated = await apiKeysService.regenerateKey(userId, id);
    res.status(200).json({
      data: regenerated,
      meta: { warning: ONE_TIME_KEY_WARNING },
    });
  } catch (err) {
    next(err);
  }
};

export const revokeKeyHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const id = getApiKeyIdParam(req);
    const revoked = await apiKeysService.revokeKey(userId, id);
    res.status(200).json({
      data: revoked,
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};
