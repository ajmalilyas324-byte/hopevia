"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  readSavedCampaigns, writeSavedCampaigns,
} from "@/lib/saved-campaigns";

/**
 * UI round 6: "Save for later" on the campaign page — the
 * Kickstarter Remind-me / Indiegogo Follow pattern, kept honest:
 * saved on this device only, no account, no email reminder claim.
 */
export default function SaveCampaignButton({
  slug, title, categoryName, endDate,
}: { slug: string; title: string; categoryName: string; endDate: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    setSaved(readSavedCampaigns().some((item) => item.slug === slug));
  }, [slug]);

  useEffect(() => {
    refresh();
    window.addEventListener("hopevia-saved-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("hopevia-saved-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [refresh]);

  function toggle() {
    const items = readSavedCampaigns();
    const next = items.some((item) => item.slug === slug)
      ? items.filter((item) => item.slug !== slug)
      : [{ slug, title, categoryName, endDate, savedAt: new Date().toISOString() }, ...items];
    if (!writeSavedCampaigns(next)) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setSaved(next.some((item) => item.slug === slug));
  }

  return (
    <div className="print:hidden">
      <button type="button" onClick={toggle} aria-pressed={saved === true}
        className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border-2 py-3.5 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-brand focus-visible:ring-offset-2 ${
          saved
            ? "border-teal-brand bg-teal-50 text-teal-dark"
            : "border-line bg-card text-heading hover:border-teal-brand"
        }`}>
        <svg viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"}
          stroke="currentColor" strokeWidth="2" strokeLinecap="round"
          strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
          <path d="M6 3.5h12V21l-6-4.5L6 21z" />
        </svg>
        {saved ? "Saved on this device" : "Save for later"}
      </button>
      <p className="mt-2 text-center text-sm text-muted">
        {saved ? (
          <>
            Find it anytime under{" "}
            <Link href="/saved" className="font-bold text-teal-dark underline">
              Saved campaigns
            </Link>
            . Tap again to remove.
          </>
        ) : (
          "Not ready to contribute? Keep it here — no account needed."
        )}
      </p>
      {failed && (
        <p role="status" className="mt-2 text-center text-sm text-red-700">
          Saving is blocked in this browser — please bookmark this page instead.
        </p>
      )}
    </div>
  );
}
