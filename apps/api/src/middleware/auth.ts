import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../lib/jwt.js';
import { ApiError } from '../lib/errors.js';

export interface AuthenticatedUser {
  id: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedUser;
  }
}

export const extractBearerToken = (authorizationHeader: string | undefined): string | null => {
  if (!authorizationHeader) {
    return null;
  }

  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }

  return parts[1];
};

/**
 * Enforces Dashboard JWT Bearer authentication and attaches req.user = { id }.
 * Rejects CostPiolet gateway API keys (cp_...) to prevent auth surface mixing (API.md 2.1).
 */
export const requireAuth = (req: Request, _res: Response, next: NextFunction): void => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token || token.startsWith('cp_')) {
    next(new ApiError('UNAUTHORIZED', 401, 'Authentication required.'));
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.user_id };
    next();
  } catch (err) {
    next(err);
  }
};
