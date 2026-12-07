import { Request, Response, NextFunction } from 'express';
import {
  ChangePasswordRequest,
  DeleteAccountRequest,
  UpdateProfileRequest,
} from '@costpiolet/shared';
import {
  clearGoogleReauthCookie,
  clearRefreshCookie,
  GOOGLE_REAUTH_COOKIE_NAME,
  parseCookies,
} from '../../lib/cookies.js';
import { ApiError } from '../../lib/errors.js';
import { usersService } from './service.js';

const getAuthenticatedUserId = (req: Request): string => {
  if (!req.user?.id) {
    throw new ApiError('UNAUTHORIZED', 401, 'Authentication required.');
  }
  return req.user.id;
};

export const getMeHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const user = await usersService.getMe(userId);
    res.status(200).json({ data: user, meta: null });
  } catch (err) {
    next(err);
  }
};

export const updateMeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const body = req.body as UpdateProfileRequest;
    const user = await usersService.updateMe(userId, body);
    res.status(200).json({ data: user, meta: null });
  } catch (err) {
    next(err);
  }
};

export const changePasswordHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const body = req.body as ChangePasswordRequest;
    await usersService.changePassword(userId, body);
    clearRefreshCookie(res);

    res.status(200).json({
      data: { message: 'Password updated successfully.' },
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteMeHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = getAuthenticatedUserId(req);
    const body = req.body as DeleteAccountRequest;
    const cookies = parseCookies(req.headers.cookie);
    const googleReauthCookie = cookies[GOOGLE_REAUTH_COOKIE_NAME];

    await usersService.deleteMe(userId, body, googleReauthCookie);
    clearRefreshCookie(res);
    clearGoogleReauthCookie(res);

    res.status(200).json({
      data: { message: 'Account deleted successfully.' },
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};
