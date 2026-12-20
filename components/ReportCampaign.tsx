"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import CharCount from "@/components/CharCount";
import { api, fetchMe } from "@/lib/client/api";
import { REPORT_REASONS, type Profile } from "@/lib/types";

/**
 * Loop 162: "Report this campaign" — signed-in users flag a public
 * campaign for admin review (one report per user per campaign).
 * Guests get a sign-in link; the owner never sees it (they can edit
 * or archive from My Campaigns). The server enforces every rule;
 * this only mirrors them.
 */
export default function ReportCampaign({
  slug, creatorId,
}: { slug: string; creatorId: string }) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetchMe().then((me) => setProfile(me.profile)).catch(() => setProfile(null));
  }, []);

  if (profile === undefined) return null;
  if (profile && profile.id === creatorId) return null;

  async function submit() {
    if (!reason) {
      setState("error");
      setMessage("Please choose a reason for this report.");
      return;
    }
    setState("working"); setMessage("");
    try {
      const result = await api<{ message: string }>(
        `/api/campaigns/by-slug/${slug}/report`, {
          method: "POST",
          body: JSON.stringify({ reason, detail }),
        });
      setState("done");
      setMessage(result.message);
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-5 print:hidden" aria-label="Report this campaign">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">
            Something wrong with this campaign?
          </p>
          {profile ? (
            <button type="button" onClick={() => setOpen(true)}
              className="text-sm font-bold text-red-700 hover:underline">
              Report this campaign
            </button>
          ) : (
            <Link href={`/login?next=${encodeURIComponent(`/campaigns/${slug}`)}`}
              className="text-sm font-bold text-red-700 hover:underline">
              Sign in to report this campaign
            </Link>
          )}
        </div>
      ) : state === "done" ? (
        <p role="status" className="rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">
          {message}
        </p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (state !== "working") void submit(); }}>
          <h2 className="font-bold text-heading">Report this campaign</h2>
          <p className="mt-1 text-sm text-muted">
            An admin will review your report. The campaign creator is not
            told who reported it.
          </p>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold text-heading">Reason</legend>
            <div className="mt-2 space-y-2">
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="report-reason" value={r.value}
                    checked={reason === r.value}
                    onChange={() => setReason(r.value)}
                    className="h-4 w-4 shrink-0" />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="mt-4 block text-sm font-semibold text-heading"
            htmlFor="report-detail">
            Anything else the admin should know? (optional)
          </label>
          <textarea id="report-detail" value={detail} rows={3}
            onChange={(e) => setDetail(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 outline-none focus:border-teal-brand"
            placeholder="Short detail helps the admin check faster." />
          <CharCount value={detail} max={500} />
          {state === "error" && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">
              {message}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={state === "working"}
              className="rounded-full bg-red-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
              {state === "working" ? "Sending…" : "Send report"}
            </button>
            <button type="button" onClick={() => setOpen(false)}
              className="rounded-full border border-line bg-card px-5 py-3 text-sm font-bold text-heading">
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
