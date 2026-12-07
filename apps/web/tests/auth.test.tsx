import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useAuthStore } from '../src/stores/auth-store.js';
import {
  apiFetch,
  handleAuthBroadcastMessage,
  refreshAccessToken,
  resetApiClientStateForTests,
} from '../src/lib/api-client.js';
import { AuthGuard } from '../src/components/RequireAuth.js';

describe('Phase 3 Frontend Auth Store, API Client & Route Guard', () => {
  beforeEach(() => {
    resetApiClientStateForTests();
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stores access token strictly in Zustand memory and never in Web Storage', () => {
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'user@example.com',
      name: 'User',
      avatar_url: null,
      auth_provider: 'email' as const,
      created_at: '2026-12-06T00:00:00.000Z',
      updated_at: '2026-12-06T00:00:00.000Z',
    };

    useAuthStore.getState().setAuth('mem-token-123', user);
    expect(useAuthStore.getState().accessToken).toBe('mem-token-123');
    expect(useAuthStore.getState().user).toEqual(user);
    expect((globalThis as { localStorage?: unknown }).localStorage).toBeUndefined();

    useAuthStore.getState().clearAuth();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('deduplicates concurrent 401 refresh calls with single-flight promise and Web Locks', async () => {
    const lockRequestMock = vi.fn(
      async (_name: string, callback: () => Promise<string | null>) => callback()
    );
    vi.stubGlobal('navigator', {
      locks: { request: lockRequestMock },
    });

    let refreshCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCount += 1;
        return new Response(
          JSON.stringify({ data: { access_token: 'fresh-jwt-token' }, meta: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader !== 'Bearer fresh-jwt-token') {
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ data: { ok: true }, meta: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    useAuthStore.getState().setAccessToken('expired-jwt');

    const [resA, resB] = await Promise.all([
      apiFetch<{ data: { ok: boolean } }>('/api/v1/users/me'),
      apiFetch<{ data: { ok: boolean } }>('/api/v1/users/me'),
    ]);

    expect(resA.data.ok).toBe(true);
    expect(resB.data.ok).toBe(true);
    expect(refreshCount).toBe(1);
    expect(lockRequestMock).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().accessToken).toBe('fresh-jwt-token');
  });

  it('deduplicates concurrent 401 refresh calls via single-flight fallback when navigator.locks and BroadcastChannel are undefined', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('BroadcastChannel', undefined);

    let refreshCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCount += 1;
        return new Response(
          JSON.stringify({ data: { access_token: 'fallback-jwt-token' }, meta: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader !== 'Bearer fallback-jwt-token') {
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ data: { ok: true }, meta: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    useAuthStore.getState().setAccessToken('expired-jwt');

    const [resA, resB] = await Promise.all([
      apiFetch<{ data: { ok: boolean } }>('/api/v1/users/me'),
      apiFetch<{ data: { ok: boolean } }>('/api/v1/users/me'),
    ]);

    expect(resA.data.ok).toBe(true);
    expect(resB.data.ok).toBe(true);
    expect(refreshCount).toBe(1);
    expect(useAuthStore.getState().accessToken).toBe('fallback-jwt-token');
  });

  it('coordinates cross-tab TOKEN_REFRESHED and LOGOUT messages without extra network refresh', async () => {
    const lockRequestMock = vi.fn(
      async (_name: string, callback: () => Promise<string | null>) => {
        // Simulate another tab having completed refresh right before lock entered
        handleAuthBroadcastMessage({
          type: 'TOKEN_REFRESHED',
          accessToken: 'cross-tab-token',
          refreshedAt: Date.now() + 10,
        });
        return callback();
      }
    );
    vi.stubGlobal('navigator', {
      locks: { request: lockRequestMock },
    });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    useAuthStore.getState().setAccessToken('old-tab-token');
    const token = await refreshAccessToken();

    expect(token).toBe('cross-tab-token');
    expect(fetchMock).not.toHaveBeenCalled();

    handleAuthBroadcastMessage({ type: 'LOGOUT' });
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('clears auth state when refresh fails', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid refresh' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    useAuthStore.getState().setAccessToken('old-token');
    const result = await refreshAccessToken();

    expect(result).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('AuthGuard renders skeleton while bootstrapping, redirects when unauthenticated, and renders outlet when authenticated', () => {
    const loadingHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<AuthGuard isAuthenticated={false} isBootstrapping={true} />}>
            <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(loadingHtml).toContain('animate-pulse');
    expect(loadingHtml).not.toContain('Secret Dashboard');

    const unauthHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<AuthGuard isAuthenticated={false} isBootstrapping={false} />}>
            <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(unauthHtml).not.toContain('Secret Dashboard');
    expect(unauthHtml).not.toContain('animate-pulse');

    const authHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<AuthGuard isAuthenticated={true} isBootstrapping={false} />}>
            <Route path="/dashboard" element={<div>Secret Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(authHtml).toContain('Secret Dashboard');
  });
});
