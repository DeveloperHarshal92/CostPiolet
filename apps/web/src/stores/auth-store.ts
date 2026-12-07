import { create } from 'zustand';
import { PublicUser } from '@costpiolet/shared';

export interface AuthState {
  accessToken: string | null;
  user: PublicUser | null;
  isBootstrapping: boolean;
  setAuth: (accessToken: string, user: PublicUser) => void;
  setAccessToken: (accessToken: string | null) => void;
  setUser: (user: PublicUser | null) => void;
  setBootstrapping: (isBootstrapping: boolean) => void;
  clearAuth: () => void;
}

// SECURITY: Access token is stored exclusively in memory (never localStorage/sessionStorage).
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  isBootstrapping: true,
  setAuth: (accessToken, user) =>
    set({
      accessToken,
      user,
      isBootstrapping: false,
    }),
  setAccessToken: (accessToken) => set({ accessToken }),
  setUser: (user) => set({ user }),
  setBootstrapping: (isBootstrapping) => set({ isBootstrapping }),
  clearAuth: () =>
    set({
      accessToken: null,
      user: null,
      isBootstrapping: false,
    }),
}));
