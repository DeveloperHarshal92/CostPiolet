import { Request, Response, NextFunction } from 'express';
import { LoginRequest, SignupRequest } from '@costpiolet/shared';
import { env } from '../../config/index.js';
import { ApiError } from '../../lib/errors.js';
import {
  clearGoogleReauthCookie,
  clearOAuthStateCookie,
  clearRefreshCookie,
  OAUTH_STATE_COOKIE_NAME,
  parseCookies,
  REFRESH_COOKIE_NAME,
  setGoogleReauthCookie,
  setOAuthStateCookie,
  setRefreshCookie,
} from '../../lib/cookies.js';
import { logger } from '../../lib/logger.js';
import { authService } from './service.js';

/**
 * Validates Origin when provided on cookie-authenticated endpoints (refresh/logout).
 * Missing Origin is deliberately permitted for non-browser clients/tests; cross-site
 * browser POST requests are blocked by SameSite=Lax, and same-site untrusted origins
 * (including Origin: "" and Origin: "null") are rejected with 403 FORBIDDEN.
 */
const assertAllowedCookieOrigin = (req: Request): void => {
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== env.FRONTEND_URL) {
    throw new ApiError('FORBIDDEN', 403, 'Origin not allowed.');
  }
};

export const signupHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as SignupRequest;
    const result = await authService.signup(body);

    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);

    res.status(201).json({
      data: {
        user: result.user,
        access_token: result.accessToken,
      },
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const loginHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as LoginRequest;
    const result = await authService.login(body);

    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);

    res.status(200).json({
      data: {
        user: result.user,
        access_token: result.accessToken,
      },
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const refreshHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  // Check Origin BEFORE entering cookie-clearing catch block so 403 never wipes valid cookies
  try {
    assertAllowedCookieOrigin(req);
  } catch (err) {
    next(err);
    return;
  }

  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawRefreshToken = cookies[REFRESH_COOKIE_NAME];

    const result = await authService.refresh(rawRefreshToken);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);

    res.status(200).json({
      data: {
        access_token: result.accessToken,
      },
      meta: null,
    });
  } catch (err) {
    clearRefreshCookie(res);
    next(err);
  }
};

export const logoutHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    assertAllowedCookieOrigin(req);
    const cookies = parseCookies(req.headers.cookie);
    const rawRefreshToken = cookies[REFRESH_COOKIE_NAME];

    await authService.logout(rawRefreshToken);
    clearRefreshCookie(res);
    clearGoogleReauthCookie(res);

    res.status(200).json({
      data: {
        message: 'Logged out successfully.',
      },
      meta: null,
    });
  } catch (err) {
    next(err);
  }
};

export const googleAuthStartHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const nextPath = typeof req.query.next === 'string' ? req.query.next : undefined;
    const { authUrl, encryptedStateCookie } = authService.createGoogleAuthRedirect(nextPath);

    setOAuthStateCookie(res, encryptedStateCookie);
    res.redirect(302, authUrl);
  } catch (err) {
    next(err);
  }
};

export const googleAuthCallbackHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    if (typeof req.query.error === 'string' && req.query.error.length > 0) {
      clearOAuthStateCookie(res);
      res.redirect(302, `${env.FRONTEND_URL}/login?error=oauth_failed`);
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const encryptedStateCookie = cookies[OAUTH_STATE_COOKIE_NAME];
    const code = typeof req.query.code === 'string' ? req.query.code : undefined;
    const state = typeof req.query.state === 'string' ? req.query.state : undefined;

    const result = await authService.handleGoogleCallback({
      code,
      state,
      encryptedStateCookie,
    });

    clearOAuthStateCookie(res);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    setGoogleReauthCookie(res, result.googleReauthCookieValue);

    const callbackUrl = new URL('/auth/callback', env.FRONTEND_URL);
    if (result.nextPath && result.nextPath !== '/dashboard') {
      callbackUrl.searchParams.set('next', result.nextPath);
    }

    res.redirect(302, callbackUrl.toString());
  } catch (err) {
    clearOAuthStateCookie(res);
    logger.warn({
      msg: 'Google OAuth callback failed',
      err: err instanceof Error ? err.message : 'Unknown error',
    });
    res.redirect(302, `${env.FRONTEND_URL}/login?error=oauth_failed`);
  }
};
