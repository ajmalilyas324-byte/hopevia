"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  readSavedCampaigns, writeSavedCampaigns, type SavedCampaign,
} from "@/lib/saved-campaigns";

/**
 * UI round 6: Saved campaigns — the return-visit shelf for the
 * "Save for later" button. Device-local by design (see
 * lib/saved-campaigns.ts); the page says so plainly instead of
 * implying an account-synced follow list.
 */
export default function SavedPage() {
  const [items, setItems] = useState<SavedCampaign[] | null>(null);

  const refresh = useCallback(() => setItems(readSavedCampaigns()), []);
  useEffect(() => {
    refresh();
    window.addEventListener("hopevia-saved-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("hopevia-saved-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [refresh]);

  function remove(slug: string) {
    const next = readSavedCampaigns().filter((item) => item.slug !== slug);
    if (writeSavedCampaigns(next)) setItems(next);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Saved campaigns</h1>
      <p className="mt-2 text-muted">
        Campaigns you saved for later on this device. They are not synced
        to an account, and no reminder is sent — check back before a
        campaign ends. Demo — contributions are simulated.
      </p>

      {items === null ? (
        <p role="status" className="px-4 py-16 text-center text-muted">
          Loading saved campaigns…
        </p>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-2xl border-2 border-dashed border-line bg-card px-6 py-14 text-center">
          <p aria-hidden="true" className="text-4xl">🔖</p>
          <p className="mt-3 font-semibold text-heading">Nothing saved yet</p>
          <p className="mx-auto mt-2 max-w-md text-muted">
            Open any campaign and tap “Save for later” — it will wait for
            you here, no account needed.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/discover"
              className="inline-flex min-h-11 items-center rounded-full bg-teal-brand px-6 py-3 font-semibold text-white">
              Discover campaigns
            </Link>
            <Link href="/how-it-works"
              className="inline-flex min-h-11 items-center rounded-full border-2 border-teal-brand px-6 py-3 font-bold text-teal-dark">
              How it works
            </Link>
          </div>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => (
            <li key={item.slug}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-5 shadow-sm">
              <div className="min-w-0">
                {item.categoryName && (
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-dark">
                    {item.categoryName}
                  </p>
                )}
                <Link href={`/campaigns/${item.slug}`}
                  className="mt-1 block break-words font-bold text-heading [overflow-wrap:anywhere] hover:text-teal-dark">
                  {item.title}
                </Link>
                {item.savedAt && (
                  <p className="mt-1 text-sm text-muted">
                    Saved{" "}
                    {new Date(item.savedAt).toLocaleDateString("en-US", {
                      year: "numeric", month: "long", day: "numeric",
                    })}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Link href={`/campaigns/${item.slug}`}
                  className="inline-flex min-h-11 items-center rounded-full bg-teal-brand px-5 py-2.5 font-semibold text-white hover:bg-teal-dark">
                  View campaign
                </Link>
                <button type="button" onClick={() => remove(item.slug)}
                  aria-label={`Remove ${item.title} from saved campaigns`}
                  className="inline-flex min-h-11 items-center rounded-full border border-line px-5 py-2.5 font-bold text-muted hover:text-heading">
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
