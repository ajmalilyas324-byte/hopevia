"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import CharCount from "@/components/CharCount";
import { normalizeAmountDigits, parseWholeDollars } from "@/lib/amount-input";
import { api, fetchMe } from "@/lib/client/api";
import { daysLeftLabel, formatUSD, percentOf, supporterLabel } from "@/lib/progress";
import type { Profile, PublicCampaignPanel } from "@/lib/types";

const QUICK = [10, 25, 50, 100];
export default function ContributePanel({ campaign }: { campaign: PublicCampaignPanel }) {
  const router = useRouter();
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
  // Loop 151: a bad custom amount is tied to its field
  // (aria-invalid/describedby) and focus lands there.
  const [amountInvalid, setAmountInvalid] = useState(false);
  // One idempotency key per contribution attempt: a double-click or a
  // retry after a network error reuses it (server returns the original
  // result); a fresh key is minted after each success (Loop 03).
  const idempotencyKey = useRef<string>("");
  if (!idempotencyKey.current)
    idempotencyKey.current = crypto.randomUUID();
  const percent = percentOf(raised, campaign.goalAmount);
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

  // Loop 133: the amount being sent is always visible on the button,
  // and only plain digits parse (no "1e3" -> $1,000 surprises).
  const customValue = custom.trim() ? parseWholeDollars(custom) : null;
  const shownAmount = custom.trim() ? customValue : amount;

  async function contribute() {
    const value = custom.trim() ? parseWholeDollars(custom) : amount;
    if (value === null || !Number.isInteger(value) || value < 1) {
      setState("error");
      setAmountInvalid(true);
      setMessage("Please enter a whole-dollar amount (whole dollars only — no cents).");
      document.getElementById("custom-amount")?.focus();
      return;
    }
    setAmountInvalid(false);
    setState("working"); setMessage("");
    try {
      const result = await api<{
        message: string; raised: number; supporters: number;
        status: PublicCampaignPanel["status"]; goalReached: boolean;
        amount: number; duplicate: boolean;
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
      // Loop 176: a duplicate replay says so plainly with the ORIGINAL
      // amount — never a fresh "recorded" for a retry.
      setMessage(result.duplicate
        ? result.message
        : `Thank you${name && !anonymous ? `, ${name}` : ""}! ${result.message}` +
          (result.goalReached ? " Your contribution reached the goal 🎉" : ""));
      // Loop 207: the Recent supporters wall below is server-rendered,
      // so refresh it in place — the supporter sees their own name and
      // message without reloading. Clear the message/custom fields so
      // an accidental second click cannot re-post the same message.
      setSupportMessage("");
      setCustom("");
      router.refresh();
    } catch (e) {
      setState("error");
      setMessage(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-6 shadow-sm print:hidden" aria-label="Contribute">
      <p className="text-4xl font-bold text-heading">{formatUSD(raised)}</p>
      <p className="mt-1 text-muted">raised of {formatUSD(campaign.goalAmount)} goal</p>
      <div className="mt-4 h-3 overflow-hidden rounded-full bg-line" role="progressbar"
        aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-teal-brand" style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{supporterLabel(supporters)}</span>
        <span className="font-semibold text-amber-700">
          {status === "funded" ? "Goal reached" : status === "closed" ? "Closed" : daysLeftLabel(campaign.daysLeft, campaign.endDate)}
        </span>
      </div>

      {accepting ? (
        profile === undefined ? (
          <p role="status" className="mt-5 text-center text-sm text-muted">Loading…</p>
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
          <form onSubmit={(e) => { e.preventDefault(); if (state !== "working") void contribute(); }}>
            <div className="mt-5 grid grid-cols-4 gap-2">
              {QUICK.map((q) => (
                <button key={q} type="button" aria-pressed={!custom && amount === q}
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
            <input id="custom-amount" name="amount" inputMode="numeric" type="text" value={custom}
              aria-invalid={amountInvalid || undefined}
              aria-describedby={amountInvalid ? "contribute-message" : undefined}
              onChange={(e) => { setCustom(normalizeAmountDigits(e.target.value)); setAmountInvalid(false); }} placeholder="Other amount"
              className={`mt-1 w-full rounded-xl border px-4 py-3 outline-none focus:border-teal-brand ${amountInvalid ? "border-red-500" : "border-line"}`} />
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="supporter-name">
              Your name (optional)
            </label>
            <input id="supporter-name" name="supporterName" autoComplete="name" type="text" dir="auto" value={name} disabled={anonymous}
              onChange={(e) => setName(e.target.value)} placeholder="e.g. Alex M."
              className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand disabled:bg-page" />
            <CharCount value={name} max={80} />
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="support-message">
              Message of support (optional)
            </label>
            <input id="support-message" name="message" type="text" dir="auto" value={supportMessage}
              onChange={(e) => setSupportMessage(e.target.value)}
              placeholder="e.g. Good luck — you can do this!"
              className="mt-1 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-teal-brand" />
            <CharCount value={supportMessage} max={280} />
            {isOrganizer ? (
              <p className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-dark">
                This is your campaign. Your contribution is welcome and will
                be shown with an <span className="font-bold">Organizer</span> label,
                so it cannot be anonymous.
              </p>
            ) : (
              <div className="mt-3">
                <label className="flex items-center gap-2 text-sm text-muted">
                  <input type="checkbox" checked={anonymous}
                    onChange={(e) => setAnonymous(e.target.checked)} className="h-4 w-4 accent-[#009688]" />
                  Contribute anonymously
                </label>
                <p className="mt-1 text-xs text-muted">
                  Your name stays hidden; your message will still be shown publicly.
                </p>
              </div>
            )}
            <button type="submit" disabled={state === "working"}
              className="mt-5 w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {state === "working" ? "Recording…" : shownAmount !== null && shownAmount >= 1 ? `Contribute ${formatUSD(shownAmount)}` : "Contribute now"}
            </button>
            <p className="mt-3 text-center text-sm font-semibold text-muted">
              Demo contribution — no real money
            </p>
            {message && (
              <div id="contribute-message" role={state === "error" ? "alert" : "status"} className={`mt-3 rounded-xl px-4 py-3 text-sm ${state === "done"
                ? "bg-teal-50 text-teal-dark" : "bg-red-50 text-red-700"}`}>
                <p>{message}</p>
                {state === "done" && (
                  <>
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-bold">
                      <Link href="/my-contributions" className="underline">
                        See it in My Contributions
                      </Link>
                      <Link href="/notifications" className="underline">Notifications</Link>
                      {goalReached && <span>Goal reached 🎉</span>}
                    </p>
                    {/* Post-contribution share prompt (UI round 3:
                        LaunchGood/Kiva pattern — the moment right after
                        giving is when a supporter is most likely to
                        share; shared text keeps the demo label). */}
                    <p className="mt-3 font-semibold">
                      One share helps this campaign reach more people:
                    </p>
                    <span className="mt-2 grid grid-cols-3 gap-2">
                      {(() => {
                        const url = typeof window !== "undefined" ? window.location.href : "";
                        const text = `${campaign.title} — I just supported this campaign. Demo contribution — no real money.`;
                        return ([
                          ["WhatsApp", `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`],
                          ["X", `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`],
                          ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`],
                        ] as const).map(([label, href]) => (
                          <a key={label} href={href} target="_blank" rel="noopener noreferrer"
                            aria-label={`Share on ${label}`}
                            className="flex min-h-11 items-center justify-center rounded-xl border border-teal-brand bg-card px-2 text-sm font-bold text-teal-dark">
                            {label}
                          </a>
                        ));
                      })()}
                    </span>
                  </>
                )}
              </div>
            )}
          </form>
        )
      ) : (
        <p className="mt-5 rounded-xl bg-page px-4 py-3 text-sm text-muted">
          This campaign is {status} and is not accepting contributions.
        </p>
      )}
      <div className="mt-6 border-t border-line pt-4 text-sm text-muted">
        <p>Created by <span dir="auto" className="font-semibold break-words [overflow-wrap:anywhere] text-ink">{campaign.creatorName}</span></p>
        {campaign.creatorVerified && (
          <p className="mt-1 font-semibold text-teal-dark">✓ Verified creator (admin-approved)</p>
        )}
      </div>
    </section>
  );
}
