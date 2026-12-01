export function AnalyticsSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading analytics">
      <div className="h-16 rounded-xl bg-navy-900 border border-slate-800" />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-28 rounded-xl bg-navy-900 border border-slate-800" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-72 rounded-xl bg-navy-900 border border-slate-800" />
        <div className="h-72 rounded-xl bg-navy-900 border border-slate-800" />
      </div>
    </div>
  );
}
