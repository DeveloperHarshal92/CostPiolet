import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/query-client.js';
import { bootstrapAuthSession } from './hooks/use-auth.js';
import { RequireAuth } from './components/RequireAuth.js';
import { Login } from './pages/Login.js';
import { Signup } from './pages/Signup.js';
import { AuthCallback } from './pages/AuthCallback.js';
import { DashboardPlaceholder } from './pages/DashboardPlaceholder.js';

export function AppRoutes() {
  useEffect(() => {
    // Attempt silent session hydration via HttpOnly refresh cookie on initial load
    if (window.location.pathname !== '/auth/callback') {
      void bootstrapAuthSession();
    }
  }, []);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/auth/callback" element={<AuthCallback />} />

      <Route element={<RequireAuth />}>
        <Route path="/dashboard" element={<DashboardPlaceholder />} />
      </Route>

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
