/** Loading skeletons (UI plan P9) — shown while server pages stream in.
 * Loop 210: every skeleton mirrors its real page's shape and heights,
 * so content arriving does not shove the layout around (the whole
 * point of a skeleton). Card image is h-40, same as CampaignImage /
 * CampaignArt — it was taller before and every card jumped on load. */
export function CardSkeleton() {
  return (
    <div className="animate-pulse overflow-hidden rounded-2xl border border-line bg-card" aria-hidden="true">
      <div className="h-40 bg-line/60" />
      <div className="space-y-3 p-5">
        <div className="h-4 w-3/4 rounded bg-line/70" />
        <div className="h-4 w-1/2 rounded bg-line/60" />
        <div className="h-2.5 rounded-full bg-line/60" />
        <div className="h-4 w-2/3 rounded bg-line/60" />
      </div>
    </div>
  );
}

function ChipRow({ widths, className }: { widths: string[]; className: string }) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} aria-hidden="true">
      {widths.map((w, i) => (
        <div key={i} className={`h-11 animate-pulse rounded-full bg-line/60 ${w}`} />
      ))}
    </div>
  );
}

/** Discover skeleton: title, count line, search+sort row, category
 * chips, status chips, then the card grid — same order, margins and
 * heights as app/discover/page.tsx (Loop 210 Minor 2: the old
 * skeleton skipped ~200px of chrome, so the grid leapt down). */
export function GridSkeleton({ label = "Loading campaigns…" }: { label?: string }) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10" role="status" aria-label={label}>
      <div className="h-9 w-72 max-w-full animate-pulse rounded bg-line/70" aria-hidden="true" />
      <div className="mt-2 h-6 w-96 max-w-full animate-pulse rounded bg-line/60" aria-hidden="true" />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center" aria-hidden="true">
        <div className="h-14 min-w-0 flex-1 animate-pulse rounded-full bg-line/60" />
        <div className="h-11 w-56 shrink-0 animate-pulse rounded-full bg-line/60" />
      </div>
      <ChipRow className="mt-5" widths={["w-16", "w-28", "w-24", "w-32", "w-24", "w-28", "w-36", "w-36"]} />
      <ChipRow className="mt-3" widths={["w-16", "w-28", "w-20", "w-24"]} />
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
      </div>
    </div>
  );
}

/** Home skeleton (Loop 210 Minor 1): navy hero with search + chips
 * and the featured card, then the trending grid. */
export function HomeSkeleton() {
  return (
    <div role="status" aria-label="Loading Hopevia…">
      <section className="bg-navy" aria-hidden="true">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-10 px-4 py-12 sm:py-16 lg:grid-cols-2">
          <div className="min-w-0">
            <div className="h-11 w-4/5 animate-pulse rounded bg-white/20 sm:h-14" />
            <div className="mt-3 h-6 w-3/5 animate-pulse rounded bg-white/15" />
            <div className="mt-7 h-14 max-w-xl animate-pulse rounded-full bg-white/15" />
            <div className="mt-6 flex flex-wrap gap-2">
              {["w-16", "w-28", "w-24", "w-32", "w-24", "w-28"].map((w, i) => (
                <div key={i} className={`h-11 animate-pulse rounded-full bg-white/15 ${w}`} />
              ))}
            </div>
            <div className="mt-6 h-5 w-64 max-w-full animate-pulse rounded bg-white/15" />
          </div>
          <div className="min-w-0 animate-pulse overflow-hidden rounded-3xl bg-card shadow-lg">
            <div className="h-56 bg-line/60 sm:h-64" />
            <div className="space-y-3 p-5 sm:p-6">
              <div className="h-5 w-3/4 rounded bg-line/70" />
              <div className="h-2.5 rounded-full bg-line/60" />
              <div className="h-4 w-1/2 rounded bg-line/60" />
            </div>
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-6xl px-4" aria-hidden="true">
        <div className="mt-12 h-9 w-72 max-w-full animate-pulse rounded bg-line/70" />
        <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
        </div>
      </div>
    </div>
  );
}

/** Campaign detail skeleton (Loop 210 Minor 1): back link, title,
 * creator line, image + contribute panel columns, tab row. */
export function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8" role="status" aria-label="Loading campaign…">
      <div className="h-11 w-36 animate-pulse rounded bg-line/60" aria-hidden="true" />
      <div className="mt-4 h-10 w-3/4 animate-pulse rounded bg-line/70" aria-hidden="true" />
      <div className="mt-3 h-6 w-64 max-w-full animate-pulse rounded bg-line/60" aria-hidden="true" />
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:gap-8" aria-hidden="true">
        <div className="min-w-0">
          <div className="h-64 animate-pulse rounded-2xl bg-line/60 sm:h-80" />
          <div className="mt-6 flex gap-1 border-b border-line pb-3">
            <div className="h-6 w-16 animate-pulse rounded bg-line/70" />
            <div className="h-6 w-24 animate-pulse rounded bg-line/60" />
            <div className="h-6 w-28 animate-pulse rounded bg-line/60" />
          </div>
          <div className="mt-5 space-y-3">
            <div className="h-4 w-full animate-pulse rounded bg-line/60" />
            <div className="h-4 w-11/12 animate-pulse rounded bg-line/60" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-line/60" />
          </div>
        </div>
        <div className="min-w-0 animate-pulse rounded-2xl border border-line bg-card p-6">
          <div className="h-8 w-1/2 rounded bg-line/70" />
          <div className="mt-4 h-2.5 rounded-full bg-line/60" />
          <div className="mt-4 h-4 w-2/3 rounded bg-line/60" />
          <div className="mt-6 grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-11 rounded-full bg-line/60" />
            ))}
          </div>
          <div className="mt-4 h-12 rounded-full bg-line/70" />
        </div>
      </div>
    </div>
  );
}
