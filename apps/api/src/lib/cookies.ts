import { Response } from 'express';
import { env } from '../config/index.js';

export const REFRESH_COOKIE_NAME = 'cp_refresh';
export const OAUTH_STATE_COOKIE_NAME = 'cp_oauth_state';
export const GOOGLE_REAUTH_COOKIE_NAME = 'cp_google_reauth';

const REFRESH_COOKIE_PATH = '/api/v1/auth';
const OAUTH_STATE_COOKIE_PATH = '/api/v1/auth/google';
const GOOGLE_REAUTH_COOKIE_PATH = '/api/v1/users';

const TEN_MINUTES_MS = 10 * 60 * 1000;

/**
 * Zero-dependency RFC-6265 Cookie header parser.
 * Preserves '=' characters inside values and never throws on malformed encodings.
 */
export const parseCookies = (cookieHeader: string | undefined): Record<string, string> => {
  if (!cookieHeader || cookieHeader.trim() === '') {
    return {};
  }

  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(';');

  for (const pair of pairs) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const name = pair.slice(0, separatorIndex).trim();
    if (!name) {
      continue;
    }

    let rawValue = pair.slice(separatorIndex + 1).trim();
    if (rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')) {
      rawValue = rawValue.slice(1, -1);
    }

    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
};

const getBaseCookieOptions = () => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
});

export const setRefreshCookie = (res: Response, rawToken: string, maxAgeMs: number): void => {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    ...getBaseCookieOptions(),
    path: REFRESH_COOKIE_PATH,
    maxAge: maxAgeMs,
  });
};

export const clearRefreshCookie = (res: Response): void => {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    ...getBaseCookieOptions(),
    path: REFRESH_COOKIE_PATH,
  });
};

export const setOAuthStateCookie = (res: Response, encryptedPayload: string): void => {
  res.cookie(OAUTH_STATE_COOKIE_NAME, encryptedPayload, {
    ...getBaseCookieOptions(),
    path: OAUTH_STATE_COOKIE_PATH,
    maxAge: TEN_MINUTES_MS,
  });
};

export const clearOAuthStateCookie = (res: Response): void => {
  res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
    ...getBaseCookieOptions(),
    path: OAUTH_STATE_COOKIE_PATH,
  });
};

export const setGoogleReauthCookie = (res: Response, encryptedPayload: string): void => {
  res.cookie(GOOGLE_REAUTH_COOKIE_NAME, encryptedPayload, {
    ...getBaseCookieOptions(),
    path: GOOGLE_REAUTH_COOKIE_PATH,
    maxAge: TEN_MINUTES_MS,
  });
};

export const clearGoogleReauthCookie = (res: Response): void => {
  res.clearCookie(GOOGLE_REAUTH_COOKIE_NAME, {
    ...getBaseCookieOptions(),
    path: GOOGLE_REAUTH_COOKIE_PATH,
  });
};
