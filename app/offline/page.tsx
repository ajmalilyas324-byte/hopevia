import type { Metadata } from "next";

export const metadata: Metadata = { title: "You are offline" };

// Loop 128: shown by the service worker when a navigation fails
// offline, instead of the browser's blank error page.
export default function OfflinePage() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-3xl font-bold text-heading">You are offline</h1>
      <p className="mt-3 text-muted">
        Your internet connection dropped. Check your connection and try
        again — nothing you submitted was lost or charged twice.
      </p>
      <p className="mt-6">
        <a href="/" className="rounded-full bg-teal-brand px-6 py-3 font-semibold text-white hover:bg-teal-dark">
          Try again
        </a>
      </p>
    </div>
  );
}
