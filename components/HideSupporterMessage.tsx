"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, fetchMe } from "@/lib/client/api";
import type { Profile } from "@/lib/types";

/**
 * Loop 191: "Remove message" on the Recent-supporters wall, shown
 * only to an admin (moderation) or the supporter who wrote it.
 * ownerId is null for anonymous gifts — their identity never reaches
 * the browser, so they remove their own message from My
 * Contributions instead. The server re-checks every call.
 */
export default function HideSupporterMessage({
  contributionId, ownerId,
}: { contributionId: string; ownerId: string | null }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetchMe().then((me) => setProfile(me.profile)).catch(() => setProfile(null));
  }, []);

  if (done)
    return (
      <span role="status" className="mt-1 block text-xs font-semibold text-teal-dark">
        Message removed. Contribution and totals unchanged.
      </span>
    );
  const allowed = profile &&
    (profile.role === "admin" || (ownerId !== null && profile.id === ownerId));
  if (!allowed) return null;

  async function hide() {
    setBusy(true); setError("");
    try {
      await api(`/api/contributions/${contributionId}/hide-message`, {
        method: "POST", body: JSON.stringify({}),
      });
      setDone(true);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the message.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="mt-1 block">
      {confirming ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-heading">
            Remove this message from the public wall? The contribution stays.
          </span>
          <button type="button" disabled={busy} onClick={() => void hide()}
            className="min-h-11 rounded-full bg-red-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
            {busy ? "Removing…" : "Confirm remove"}
          </button>
          <button type="button" disabled={busy}
            onClick={() => setConfirming(false)}
            className="min-h-11 rounded-full border border-line bg-card px-4 py-2 text-xs font-bold text-heading disabled:opacity-50">
            Cancel
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirming(true)}
          className="min-h-11 rounded-full border border-line bg-card px-4 py-2 text-xs font-bold text-heading">
          {profile.role === "admin" && profile.id !== ownerId
            ? "Remove message (admin)" : "Remove my message"}
        </button>
      )}
      {error && (
        <span role="alert" className="mt-1 block text-xs font-semibold text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
