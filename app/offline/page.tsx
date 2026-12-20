import type { Metadata } from "next";
import TryAgainButton from "@/components/TryAgainButton";

export const metadata: Metadata = { title: "You are offline" };

// Loop 128: direct-visit offline page. The service worker itself
// serves the self-contained public/offline.html (Loop 209) so the
// cached copy never depends on this layout's CSS/JS.
export default function OfflinePage() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-3xl font-bold text-heading">You are offline</h1>
      <p className="mt-3 text-muted">
        Your internet connection dropped. Check your connection and try
        again — nothing you submitted was lost or charged twice.
      </p>
      <p className="mt-6">
        <TryAgainButton />
      </p>
    </div>
  );
}
