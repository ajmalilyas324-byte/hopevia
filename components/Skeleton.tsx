/** Loading skeletons (UI plan P9) — shown while server pages stream in. */
export function CardSkeleton() {
  return (
    <div className="animate-pulse overflow-hidden rounded-2xl border border-line bg-card" aria-hidden="true">
      <div className="h-44 bg-line/60" />
      <div className="space-y-3 p-5">
        <div className="h-4 w-3/4 rounded bg-line/70" />
        <div className="h-4 w-1/2 rounded bg-line/60" />
        <div className="h-2.5 rounded-full bg-line/60" />
        <div className="h-4 w-2/3 rounded bg-line/60" />
      </div>
    </div>
  );
}

export function GridSkeleton({ label = "Loading campaigns…" }: { label?: string }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10" role="status" aria-label={label}>
      <div className="h-8 w-56 animate-pulse rounded bg-line/70" aria-hidden="true" />
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
      </div>
    </div>
  );
}
