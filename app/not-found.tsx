import type { Metadata } from "next";
import Link from "next/link";

// Loop 115 Minor: this root page used to say "Campaign not found" for
// every wrong URL. Generic wording here; campaign wording lives in
// app/campaigns/[slug]/not-found.tsx.
export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <h1 className="text-3xl font-bold text-heading">Page not found</h1>
      <p className="mt-3 text-muted">This page may have been removed or the link is wrong.</p>
      <Link href="/discover" className="mt-6 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white">
        Browse campaigns
      </Link>
    </div>
  );
}
