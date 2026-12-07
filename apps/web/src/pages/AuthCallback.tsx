import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { bootstrapAuthSession } from '../hooks/use-auth.js';
import { useAuthStore } from '../stores/auth-store.js';

const getSafeNextPath = (rawNext: string | null): string => {
  if (!rawNext || !rawNext.startsWith('/') || rawNext.startsWith('//') || rawNext.includes('://')) {
    return '/dashboard';
  }
  return rawNext;
};

export function AuthCallback() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    let active = true;

    const completeOAuth = async () => {
      await bootstrapAuthSession();
      if (!active) return;

      const { accessToken, user } = useAuthStore.getState();
      if (accessToken && user) {
        const nextPath = getSafeNextPath(searchParams.get('next'));
        navigate(nextPath, { replace: true });
      } else {
        navigate('/login?error=oauth_failed', { replace: true });
      }
    };

    void completeOAuth();

    return () => {
      active = false;
    };
  }, [navigate, searchParams]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 text-center shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Completing sign-in...</h2>
        <p className="mt-2 text-sm text-slate-600">
          Verifying your session with CostPiolet.
        </p>
      </div>
    </div>
  );
}
