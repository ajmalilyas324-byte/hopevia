"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, fetchMe } from "@/lib/client/api";
import { formatUSD, supporterLabel } from "@/lib/progress";
import type { CampaignWithProgress, Profile } from "@/lib/types";

const QUICK = [10, 25, 50, 100];
export default function ContributePanel({ campaign }: { campaign: CampaignWithProgress }) {
  const [amount, setAmount] = useState<number>(25);
  const [custom, setCustom] = useState("");
  const [name, setName] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [supportMessage, setSupportMessage] = useState("");
  const [goalReached, setGoalReached] = useState(false);
  const [raised, setRaised] = useState(campaign.raised);
  const [supporters, setSupporters] = useState(campaign.supporters);
  const [status, setStatus] = useState(campaign.status);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  // One idempotency key per contribution attempt: a double-click or a
  // retry after a network error reuses it (server returns the original
  // result); a fresh key is minted after each success (Loop 03).
  const idempotencyKey = useRef<string>("");
  if (!idempotencyKey.current)
    idempotencyKey.current = crypto.randomUUID();
  const percent = Math.round((raised / campaign.goalAmount) * 100);
  const accepting = status === "live" || status === "funded";
  const isOrganizer = !!profile && profile.id === campaign.creatorId;

  useEffect(() => {
    fetchMe()
      .then((me) => {
        setProfile(me.profile);
        if (me.profile) setName((n) => n || me.profile!.name);
      })
      .catch(() => setProfile(null));
  }, []);

  async function contribute() {
    const value = custom ? Number(custom) : amount;
    if (!Number.isInteger(value) || value < 1) {
      setState("error");
      setMessage("Please enter a whole-dollar amount (whole dollars only — no cents).");
      return;
    }
    setState("working"); setMessage("");
    try {
      const result = await api<{
        message: string; raised: number; supporters: number;
        status: CampaignWithProgress["status"]; goalReached: boolean;
      }>(`/api/campaigns/by-slug/${campaign.slug}/contribute`, {
        method: "POST",
        body: JSON.stringify({
          amount: value, supporterName: name, isAnonymous: isOrganizer ? false : anonymous,
          message: supportMessage, idempotencyKey: idempotencyKey.current,
        }),
      });
      idempotencyKey.current = crypto.randomUUID(); // next attempt, new key
      setRaised(result.raised);
      setSupporters(result.supporters);
      setStatus(result.status);
      setState("done");
      setGoalReached(result.goalReached);
      setMessage(`Thank you${name && !anonymous ? `, ${name}` : ""}! ${result.message}` +
        (result.goalReached ? " Your contribution reached the goal 🎉" : ""));
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-6 shadow-sm" aria-label="Contribute">
      <p className="text-4xl font-bold text-heading">{formatUSD(raised)}</p>
      <p className="mt-1 text-muted">raised of {formatUSD(campaign.goalAmount)} goal</p>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-line" role="progressbar"
        aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-teal-brand" style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{supporterLabel(supporters)}</span>
        <span className="font-semibold text-amber-700">
          {status === "funded" ? "Goal reached" : `${campaign.daysLeft} days left`}
        </span>
      </div>

      {accepting ? (
        profile === undefined ? (
          <p className="mt-5 text-center text-sm text-muted">Loading…</p>
        ) : profile === null ? (
          <div className="mt-5">
            <Link href={`/login?next=${encodeURIComponent(`/campaigns/${campaign.slug}`)}`}
              className="block rounded-2xl bg-teal-brand py-4 text-center text-lg font-bold text-white hover:bg-teal-dark">
              Sign in to contribute
            </Link>
            <p className="mt-3 text-center text-sm font-semibold text-muted">
              Demo contribution — no real money
            </p>
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-4 gap-2">
              {QUICK.map((q) => (
                <button key={q} type="button"
                  onClick={() => { setAmount(q); setCustom(""); }}
                  className={`rounded-xl border-2 py-2.5 font-semibold ${!custom && amount === q
                    ? "border-teal-brand text-teal-dark" : "border-line text-muted"}`}>
                  ${q}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="custom-amount">
              Or enter your own amount (USD, whole dollars)
            </label>
            <input id="custom-amount" inputMode="numeric" type="number" min={1} step={1} value={custom}
              onChange={(e) => setCustom(e.target.value)} placeholder="Other amount"
              className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="supporter-name">
              Your name (optional)
            </label>
            <input id="supporter-name" type="text" value={name} disabled={anonymous}
              onChange={(e) => setName(e.target.value)} placeholder="e.g. Alex M."
              className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand disabled:bg-page" />
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="support-message">
              Message of support (optional)
            </label>
            <input id="support-message" type="text" value={supportMessage} maxLength={280}
              onChange={(e) => setSupportMessage(e.target.value)}
              placeholder="e.g. Good luck — you can do this!"
              className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
            {isOrganizer ? (
              <p className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-dark">
                This is your campaign. Your contribution is welcome and will
                be shown with an <span className="font-bold">Organizer</span> label,
                so it cannot be anonymous.
              </p>
            ) : (
              <label className="mt-3 flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)} className="h-4 w-4 accent-[#009688]" />
                Contribute anonymously
              </label>
            )}
            <button type="button" onClick={contribute} disabled={state === "working"}
              className="mt-5 w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {state === "working" ? "Recording…" : "Contribute now"}
            </button>
            <p className="mt-3 text-center text-sm font-semibold text-muted">
              Demo contribution — no real money
            </p>
            {message && (
              <div role="status" className={`mt-3 rounded-xl px-4 py-3 text-sm ${state === "done"
                ? "bg-teal-50 text-teal-dark" : "bg-red-50 text-red-700"}`}>
                <p>{message}</p>
                {state === "done" && (
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-bold">
                    <Link href="/my-contributions" className="underline">
                      See it in My Contributions
                    </Link>
                    <Link href="/notifications" className="underline">Notifications</Link>
                    {goalReached && <span>Goal reached 🎉</span>}
                  </p>
                )}
              </div>
            )}
          </>
        )
      ) : (
        <p className="mt-5 rounded-xl bg-page px-4 py-3 text-sm text-muted">
          This campaign is {status} and is not accepting contributions.
        </p>
      )}
      <div className="mt-6 border-t border-line pt-4 text-sm text-muted">
        <p>Created by <span className="font-semibold break-words [overflow-wrap:anywhere] text-ink">{campaign.creatorName}</span></p>
        {campaign.creatorVerified && (
          <p className="mt-1 font-semibold text-teal-dark">✓ Verified creator (admin-approved)</p>
        )}
      </div>
    </section>
  );
}
