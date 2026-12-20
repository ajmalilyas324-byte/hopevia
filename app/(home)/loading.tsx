import { HomeSkeleton } from "@/components/Skeleton";

// Loop 210 Minor 1: home had no loading state — clicking a category
// pill froze the old page until the server answered.
// UI round 6 regression fix: this skeleton lives in the (home)
// route group so it wraps ONLY the home page. A root app/loading.tsx
// also wrapped campaign detail, streaming a 200 shell before
// notFound() could set the status — missing/archived/draft campaigns
// became soft-404s (200 with a not-found body). Detail therefore has
// no loading skeleton: a correct 404 beats a skeleton there.
export default function Loading() {
  return <HomeSkeleton />;
}
