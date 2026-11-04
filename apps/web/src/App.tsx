export function App() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">CostPiolet</h1>
        <p className="mt-2 text-sm text-slate-600">
          Self-Hosted LLM Gateway / Cost-Aware Router.
        </p>
        <div className="mt-4 rounded-lg bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
          Phase 1 Scaffold Running cleanly on port 5173.
        </div>
      </div>
    </div>
  );
}


