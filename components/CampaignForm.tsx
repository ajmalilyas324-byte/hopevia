"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CampaignArt from "@/components/CampaignArt";
import StatusBadge from "@/components/StatusBadge";
import { CATEGORIES, categoryBySlug } from "@/lib/categories";
import { api } from "@/lib/client/api";
import { formatUSD } from "@/lib/progress";
import type { Campaign } from "@/lib/types";
import { validateCampaignInput } from "@/lib/validation";

const inputCls =
  "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 outline-none focus:border-teal-brand disabled:opacity-60";
const labelCls = "block font-bold text-heading";

/**
 * Create / edit campaign form with live preview (mockup 03).
 * Buttons depend on status: draft/rejected -> Save draft + Submit;
 * live/funded -> Save changes with goal + end date locked.
 */
export default function CampaignForm({ existing }: { existing?: Campaign }) {
  const router = useRouter();
  const locked = existing
    ? ["live", "funded", "closed"].includes(existing.status) : false;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [categorySlug, setCategorySlug] = useState(existing?.categorySlug ?? "education");
  const [goal, setGoal] = useState(existing ? String(existing.goalAmount) : "");
  const [endDate, setEndDate] = useState(
    existing ? existing.endDate.slice(0, 10) : "");
  const [story, setStory] = useState(existing?.story ?? "");
  const [imageUrl, setImageUrl] = useState(existing?.imageUrl ?? "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const category = categoryBySlug(categorySlug) ?? CATEGORIES[0];
  const goalNumber = Number(goal) || 0;
  const daysLeft = useMemo(() => {
    if (!endDate) return 30;
    const diff = Math.ceil((new Date(`${endDate}T23:59:59Z`).getTime() - Date.now()) / 86_400_000);
    return Math.max(0, diff);
  }, [endDate]);

  async function submit(action: "draft" | "submit" | "save") {
    setError("");
    const payload = {
      title, categorySlug, goalAmount: goalNumber, endDate, story,
      imageUrl: imageUrl || null,
    };
    const check = validateCampaignInput(payload, { forSubmission: action === "submit" });
    if ("errors" in check) { setError(check.errors.join(" ")); return; }
    setBusy(action);
    try {
      if (!existing) {
        await api("/api/campaigns", {
          method: "POST",
          body: JSON.stringify({ ...payload, action: action === "submit" ? "submit" : "draft" }),
        });
      } else {
        await api(`/api/campaigns/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...payload,
            action: action === "submit" ? "submit" : "save",
          }),
        });
      }
      const msg = action === "submit"
        ? "Submitted for admin review."
        : existing ? "Changes saved." : "Draft saved.";
      router.push(`/my-campaigns?msg=${encodeURIComponent(msg)}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy("");
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.7fr_1fr]">
      <section className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-7">
        {existing?.status === "rejected" && existing.rejectionReason && (
          <p className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
            <strong>Admin feedback:</strong> {existing.rejectionReason}
            <br />Fix this, then resubmit for review.
          </p>
        )}
        {locked && (
          <p className="mb-5 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-dark">
            This campaign is {existing?.status}. Goal amount, end date and
            category are locked after admin approval; title, story and image
            can still be edited.
          </p>
        )}
        <div className="space-y-5">
          <div>
            <label className={labelCls} htmlFor="cf-title">Campaign title</label>
            <input id="cf-title" className={inputCls} value={title} maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Help Maya complete her nursing degree" />
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-category">Category</label>
            <select id="cf-category" className={inputCls} value={categorySlug} disabled={locked}
              onChange={(e) => setCategorySlug(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="cf-goal">Goal amount (USD)</label>
              <input id="cf-goal" className={inputCls} type="number" min={10} step={1}
                inputMode="numeric" value={goal} disabled={locked}
                onChange={(e) => setGoal(e.target.value)} placeholder="10,000" />
            </div>
            <div>
              <label className={labelCls} htmlFor="cf-end">End date</label>
              <input id="cf-end" className={inputCls} type="date" value={endDate}
                disabled={locked} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-story">Your story</label>
            <textarea id="cf-story" className={`${inputCls} min-h-36`} value={story}
              onChange={(e) => setStory(e.target.value)}
              placeholder="Write who this is for, why help is needed, and how the money will be used…" />
            <p className="mt-1 text-right text-xs text-muted">
              {story.trim().length} characters (minimum 40)
            </p>
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-image">Image URL (optional)</label>
            <input id="cf-image" className={inputCls} type="url" value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://… (leave empty for category artwork)" />
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </p>
        )}
      </section>

      <div className="space-y-4 lg:sticky lg:top-32">
        <section className="rounded-2xl bg-[#e6f4f2] p-5" aria-label="Live preview">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-heading">Live preview</h2>
            {existing && <StatusBadge status={existing.status} />}
          </div>
          <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-card">
            <CampaignArt categorySlug={category.slug} categoryName={category.name} />
            <div className="p-5">
              <h3 className="min-h-14 break-words [overflow-wrap:anywhere] text-lg font-bold leading-snug text-heading">
                {title.trim() || "Your campaign title"}
              </h3>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line">
                <div className="h-full w-0 rounded-full bg-teal-brand" />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-lg font-bold">$0</span>
                <span className="font-bold text-teal-dark">0%</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted">
                <span>of {formatUSD(goalNumber)} goal</span>
                <span>{daysLeft} days left</span>
              </div>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          {locked ? (
            <button type="button" disabled={!!busy} onClick={() => submit("save")}
              className="flex-1 rounded-2xl bg-teal-brand px-6 py-4 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          ) : (
            <>
              <button type="button" disabled={!!busy} onClick={() => submit("draft")}
                className="flex-1 rounded-2xl border-2 border-line bg-card px-6 py-4 font-bold text-heading disabled:opacity-60">
                {busy === "draft" ? "Saving…" : "Save draft"}
              </button>
              <button type="button" disabled={!!busy} onClick={() => submit("submit")}
                className="flex-1 rounded-2xl bg-teal-brand px-6 py-4 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
                {busy === "submit" ? "Submitting…"
                  : existing?.status === "rejected" ? "Resubmit for review" : "Submit for review"}
              </button>
            </>
          )}
        </div>
        <p className="text-center text-sm text-muted">
          An admin reviews every campaign before it goes live.
          Goal, end date and category lock after admin approval.
        </p>
      </div>
    </div>
  );
}
