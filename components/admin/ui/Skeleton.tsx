export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse bg-gray-200/70 ${className}`} aria-hidden />;
}

export function StatRowSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4 mb-8">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="p-4 border border-gray-100 bg-white shadow-sm">
          <Skeleton className="h-3 w-24 mb-3" />
          <Skeleton className="h-6 w-16 mb-2" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 7 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white shadow-sm border border-gray-100 p-4 space-y-3">
      <Skeleton className="h-4 w-full" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-4">
          {Array.from({ length: cols }, (_, j) => (
            <Skeleton key={j} className={`h-4 ${j === 0 ? "w-48" : "flex-1"}`} />
          ))}
        </div>
      ))}
    </div>
  );
}
