import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/auth-store.js';

export interface AuthGuardProps {
  isAuthenticated: boolean;
  isBootstrapping: boolean;
}

export function AuthGuard({ isAuthenticated, isBootstrapping }: AuthGuardProps) {
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page p-6">
        <div className="w-full max-w-sm space-y-3 rounded-xl border border-border bg-card p-6 shadow-sm">
          <div className="h-5 w-32 animate-pulse rounded bg-hover" />
          <div className="h-4 w-full animate-pulse rounded bg-hover" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-hover" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}

export function RequireAuth() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping);

  return (
    <AuthGuard
      isAuthenticated={Boolean(accessToken && user)}
      isBootstrapping={isBootstrapping}
    />
  );
}
