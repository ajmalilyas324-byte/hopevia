"use client";
import Link from "next/link";

/** Friendly error state — never a stack trace (Week 4 polish). */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <h1 className="text-3xl font-bold text-heading">Something went wrong</h1>
      <p className="mt-3 text-muted">
        This page could not be loaded. Please try again — your campaigns and
        contributions are safe.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset}
          className="rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
          Try again
        </button>
        <Link href="/discover"
          className="rounded-full border-2 border-line bg-card px-8 py-3.5 font-bold text-heading">
          Browse campaigns
        </Link>
      </div>
    </div>
  );
}
