import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth.js';

export function DashboardPlaceholder() {
  const navigate = useNavigate();
  const { user, logout, isLoggingOut } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-8 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">CostPiolet Dashboard</h1>
            <p className="mt-1 text-sm text-slate-600">Authenticated session active.</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="rounded-lg border border-border-strong px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-hover disabled:opacity-60"
          >
            {isLoggingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>

        {user && (
          <div className="mt-6 rounded-lg border border-border bg-page p-4 text-sm text-slate-700">
            <div>
              <span className="font-medium text-slate-900">Name:</span> {user.name}
            </div>
            <div className="mt-1">
              <span className="font-medium text-slate-900">Email:</span> {user.email}
            </div>
            <div className="mt-1">
              <span className="font-medium text-slate-900">Provider:</span> {user.auth_provider}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
