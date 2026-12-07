import { ApiErrorCode, ApiErrorResponse, RefreshResponse } from '@costpiolet/shared';
import { useAuthStore } from '../stores/auth-store.js';
import { queryClient } from './query-client.js';

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const AUTH_CHANNEL_NAME = 'costpiolet_auth';
const REFRESH_LOCK_NAME = 'costpiolet_auth_refresh';

type AuthBroadcastMessage =
  | { type: 'TOKEN_REFRESHED'; accessToken: string; refreshedAt: number }
  | { type: 'LOGOUT' };

export class ApiClientError extends Error {
  public readonly code: ApiErrorCode;
  public readonly status: number;
  public readonly details?: Array<{ field: string; issue: string }>;

  constructor(
    code: ApiErrorCode,
    status: number,
    message: string,
    details?: Array<{ field: string; issue: string }>
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let inflightRefreshPromise: Promise<string | null> | null = null;
let lastRefreshedAt = 0;

const createAuthChannel = (): BroadcastChannel | null => {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  return new BroadcastChannel(AUTH_CHANNEL_NAME);
};

const authChannel = createAuthChannel();

export const handleAuthBroadcastMessage = (msg: AuthBroadcastMessage | null | undefined): void => {
  if (!msg || typeof msg !== 'object') {
    return;
  }

  if (msg.type === 'TOKEN_REFRESHED') {
    lastRefreshedAt = Math.max(lastRefreshedAt, msg.refreshedAt);
    useAuthStore.getState().setAccessToken(msg.accessToken);
  } else if (msg.type === 'LOGOUT') {
    useAuthStore.getState().clearAuth();
    queryClient.clear();
  }
};

if (authChannel) {
  authChannel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
    handleAuthBroadcastMessage(event.data);
  };
}

export const broadcastLogout = (): void => {
  authChannel?.postMessage({ type: 'LOGOUT' } satisfies AuthBroadcastMessage);
};

const performNetworkRefresh = async (): Promise<string | null> => {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!response.ok) {
      useAuthStore.getState().clearAuth();
      queryClient.clear();
      broadcastLogout();
      return null;
    }

    const payload = (await response.json()) as RefreshResponse;
    const accessToken = payload.data.access_token;
    const refreshedAt = Date.now();

    lastRefreshedAt = refreshedAt;
    useAuthStore.getState().setAccessToken(accessToken);
    authChannel?.postMessage({
      type: 'TOKEN_REFRESHED',
      accessToken,
      refreshedAt,
    } satisfies AuthBroadcastMessage);

    return accessToken;
  } catch {
    return null;
  }
};

const runWithCrossTabLock = async (
  task: () => Promise<string | null>
): Promise<string | null> => {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(REFRESH_LOCK_NAME, task);
  }
  return task();
};

/**
 * Deduplicates refresh requests both in-tab (single-flight promise)
 * and across tabs (Web Locks + BroadcastChannel coordination).
 */
export const refreshAccessToken = async (): Promise<string | null> => {
  if (inflightRefreshPromise) {
    return inflightRefreshPromise;
  }

  const requestStartedAt = Date.now();
  const tokenBeforeWait = useAuthStore.getState().accessToken;

  inflightRefreshPromise = runWithCrossTabLock(async () => {
    const currentToken = useAuthStore.getState().accessToken;
    // Another tab refreshed while we waited for the lock -> reuse its new token
    if (
      lastRefreshedAt >= requestStartedAt &&
      currentToken &&
      currentToken !== tokenBeforeWait
    ) {
      return currentToken;
    }

    return performNetworkRefresh();
  }).finally(() => {
    inflightRefreshPromise = null;
  });

  return inflightRefreshPromise;
};

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRefresh?: boolean;
}

const SKIP_REFRESH_PATHS = ['/api/v1/auth/login', '/api/v1/auth/signup', '/api/v1/auth/refresh'];

export const apiFetch = async <T>(path: string, options: ApiFetchOptions = {}): Promise<T> => {
  const { body, headers: customHeaders, skipAuthRefresh = false, ...rest } = options;

  const buildRequestInit = (token: string | null): RequestInit => {
    const headers = new Headers(customHeaders);
    if (body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    return {
      ...rest,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };
  };

  let response = await fetch(`${API_BASE_URL}${path}`, buildRequestInit(useAuthStore.getState().accessToken));

  const shouldAttemptRefresh =
    response.status === 401 &&
    !skipAuthRefresh &&
    !SKIP_REFRESH_PATHS.some((skipPath) => path.startsWith(skipPath));

  if (shouldAttemptRefresh) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      response = await fetch(`${API_BASE_URL}${path}`, buildRequestInit(newToken));
    }
  }

  if (!response.ok) {
    let errorBody: ApiErrorResponse | null = null;
    try {
      errorBody = (await response.json()) as ApiErrorResponse;
    } catch {
      errorBody = null;
    }

    if (errorBody?.error) {
      throw new ApiClientError(
        errorBody.error.code,
        response.status,
        errorBody.error.message,
        errorBody.error.details
      );
    }

    throw new ApiClientError(
      'INTERNAL_ERROR',
      response.status,
      'Something went wrong. Please try again.'
    );
  }

  return (await response.json()) as T;
};

export const resetApiClientStateForTests = (): void => {
  inflightRefreshPromise = null;
  lastRefreshedAt = 0;
};
