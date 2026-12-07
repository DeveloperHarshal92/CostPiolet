import { useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AuthResponse,
  LoginRequest,
  MessageResponse,
  SignupRequest,
  UserProfileResponse,
} from '@costpiolet/shared';
import {
  API_BASE_URL,
  apiFetch,
  broadcastLogout,
  refreshAccessToken,
} from '../lib/api-client.js';
import { queryClient } from '../lib/query-client.js';
import { useAuthStore } from '../stores/auth-store.js';

let bootstrapPromise: Promise<void> | null = null;

export const bootstrapAuthSession = async (): Promise<void> => {
  if (bootstrapPromise) {
    return bootstrapPromise;
  }

  bootstrapPromise = (async () => {
    const store = useAuthStore.getState();
    store.setBootstrapping(true);
    try {
      const token = await refreshAccessToken();
      if (!token) {
        useAuthStore.getState().clearAuth();
        return;
      }

      const profile = await apiFetch<UserProfileResponse>('/api/v1/users/me', {
        skipAuthRefresh: true,
      });
      useAuthStore.getState().setAuth(token, profile.data);
    } catch {
      useAuthStore.getState().clearAuth();
    } finally {
      useAuthStore.getState().setBootstrapping(false);
    }
  })().finally(() => {
    bootstrapPromise = null;
  });

  return bootstrapPromise;
};

export const useAuth = () => {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping);
  const setAuth = useAuthStore((state) => state.setAuth);
  const clearAuth = useAuthStore((state) => state.clearAuth);

  const loginMutation = useMutation({
    mutationFn: async (input: LoginRequest) => {
      return apiFetch<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
    },
    onSuccess: (response) => {
      setAuth(response.data.access_token, response.data.user);
    },
  });

  const signupMutation = useMutation({
    mutationFn: async (input: SignupRequest) => {
      return apiFetch<AuthResponse>('/api/v1/auth/signup', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
    },
    onSuccess: (response) => {
      setAuth(response.data.access_token, response.data.user);
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      return apiFetch<MessageResponse>('/api/v1/auth/logout', {
        method: 'POST',
        skipAuthRefresh: true,
      });
    },
    onSettled: () => {
      clearAuth();
      queryClient.clear();
      broadcastLogout();
    },
  });

  const getGoogleAuthUrl = useCallback((nextPath = '/dashboard') => {
    const url = new URL('/api/v1/auth/google', API_BASE_URL);
    if (nextPath.startsWith('/') && !nextPath.startsWith('//')) {
      url.searchParams.set('next', nextPath);
    }
    return url.toString();
  }, []);

  return {
    user,
    accessToken,
    isAuthenticated: Boolean(accessToken && user),
    isBootstrapping,
    login: loginMutation.mutateAsync,
    isLoggingIn: loginMutation.isPending,
    loginError: loginMutation.error,
    signup: signupMutation.mutateAsync,
    isSigningUp: signupMutation.isPending,
    signupError: signupMutation.error,
    logout: logoutMutation.mutateAsync,
    isLoggingOut: logoutMutation.isPending,
    getGoogleAuthUrl,
  };
};
