import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { LoginRequest, LoginRequestSchema } from '@costpiolet/shared';
import { ApiClientError } from '../lib/api-client.js';
import { useAuth } from '../hooks/use-auth.js';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { login, isLoggingIn, getGoogleAuthUrl } = useAuth();
  const [serverError, setServerError] = useState<string | null>(
    searchParams.get('error') === 'oauth_failed'
      ? 'Google login failed. Please try again.'
      : null
  );

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginRequest>({
    defaultValues: { email: '', password: '' },
  });

  const fromState = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  const redirectTarget = fromState && fromState.startsWith('/') ? fromState : '/dashboard';

  const onSubmit = async (values: LoginRequest) => {
    setServerError(null);
    const parsed = LoginRequestSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'email' || field === 'password') {
          setError(field, { message: issue.message });
        }
      }
      return;
    }

    try {
      await login(parsed.data);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to log in. Please try again.');
      }
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-slate-900">Sign in to CostPiolet</h1>
          <p className="mt-1 text-sm text-slate-600">
            Self-Hosted LLM Gateway &amp; Cost-Aware Router
          </p>
        </div>

        {serverError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            {serverError}
          </div>
        )}

        <a
          href={getGoogleAuthUrl(redirectTarget)}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-border-strong bg-card px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-hover"
        >
          Continue with Google
        </a>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs uppercase tracking-wider text-slate-400">or</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              {...register('email')}
              className="mt-1 block w-full rounded-lg border border-border-strong px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="you@example.com"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-danger">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              {...register('password')}
              className="mt-1 block w-full rounded-lg border border-border-strong px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="••••••••"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-danger">{errors.password.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-white transition hover:bg-primary-hover disabled:opacity-60"
          >
            {isLoggingIn ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Don&apos;t have an account?{' '}
          <Link to="/signup" className="font-medium text-primary hover:underline">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
