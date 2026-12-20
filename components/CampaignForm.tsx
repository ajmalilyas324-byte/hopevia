"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import CampaignImage from "@/components/CampaignImage";
import LinkedText from "@/components/LinkedText";
import StatusBadge from "@/components/StatusBadge";
import { normalizeAmountDigits, parseWholeDollars } from "@/lib/amount-input";
import { CATEGORIES, categoryBySlug } from "@/lib/categories";
import { api } from "@/lib/client/api";
import { daysLeftLabel, formatUSD } from "@/lib/progress";
import type { Campaign, CampaignWithProgress } from "@/lib/types";
import CharCount from "@/components/CharCount";
import { validateCampaignInput } from "@/lib/validation";

const inputCls =
  "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 text-base outline-none focus:border-teal-brand disabled:opacity-60";
const labelCls = "block font-bold text-heading";

/**
 * Create / edit campaign form with live preview (mockup 03).
 * Buttons depend on status: draft/rejected -> Save draft + Submit;
 * live/funded -> Save changes with goal + end date locked.
 */
export default function CampaignForm({ existing }: { existing?: Campaign & Partial<Pick<CampaignWithProgress,"raised"|"supporters"|"percent">> }) {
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
  // Loop 151: per-field errors (aria-invalid + describedby + red
  // border) and focus moves to the first wrong field, so a
  // screen-reader or sighted user lands on the problem, not on a
  // joined sentence under the form.
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const FIELD_IDS: Record<string, string> = {
    title: "cf-title", categorySlug: "cf-category",
    goalAmount: "cf-goal", endDate: "cf-end",
    story: "cf-story", imageUrl: "cf-image",
  };
  const failFields = (fe: Record<string, string>, summary: string) => {
    setFieldErrors(fe);
    setError(summary);
    const first = Object.keys(FIELD_IDS).find((f) => fe[f]);
    if (first) document.getElementById(FIELD_IDS[first])?.focus();
  };
  const clearField = (f: string) =>
    setFieldErrors((prev) => {
      if (!prev[f]) return prev;
      const next = { ...prev }; delete next[f]; return next;
    });
  const fieldCls = (f: string) => fieldErrors[f]
    ? inputCls.replace("border-line", "border-red-500") : inputCls;
  const fieldError = (f: string) => fieldErrors[f] ? (
    <p id={`${FIELD_IDS[f]}-error`} className="mt-1.5 text-sm font-medium text-red-700">
      {fieldErrors[f]}
    </p>
  ) : null;
  const ariaFor = (f: string) => fieldErrors[f]
    ? { "aria-invalid": true as const,
        "aria-describedby": `${FIELD_IDS[f]}-error` }
    : {};
  const [restored, setRestored] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  // Loop 123: unsaved writing must survive a refresh / accidental
  // navigation. Autosave to this device only (never sent anywhere);
  // cleared as soon as the draft/submit/save succeeds.
  const storageKey = existing
    ? `hopevia-campaign-draft:${existing.id}` : "hopevia-campaign-draft:new";
  // Loop 132: one idempotency key per NEW-campaign attempt. It rides
  // in the autosave below, so a retry after a lost response — even
  // after a refresh — reuses the same key and the server returns the
  // original campaign instead of creating a duplicate.
  const idempotencyKey = useRef<string>("");
  if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID();

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const d = JSON.parse(raw) as Record<string, unknown>;
        const str = (v: unknown, max: number) =>
          typeof v === "string" ? v.slice(0, max) : "";
        // Loop 146: restore caps are storage ceilings, not the
        // grapheme limits — an emoji title/story must survive restore.
        const t = str(d.title, 4_000), s = str(d.story, 120_000);
        const g = str(d.goal, 20), e = str(d.endDate, 10);
        const img = str(d.imageUrl, 2048), cat = str(d.categorySlug, 60);
        const key = str(d.idempotencyKey, 128);
        if (!existing && key) idempotencyKey.current = key;
        if (t || s || g || e || img) {
          setTitle(t); setStory(s); setImageUrl(img);
          if (!locked) {
            setGoal(g); setEndDate(e);
            if (categoryBySlug(cat)) setCategorySlug(cat);
          }
          setRestored(true);
        }
      }
    } catch { /* storage unavailable / corrupt draft: start clean */ }
    setHydrated(true);
    // Restore once on mount for this campaign/new form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const untouched = existing
        ? title === existing.title && story === existing.story &&
          imageUrl === (existing.imageUrl ?? "") &&
          (locked || (goal === String(existing.goalAmount) &&
            endDate === existing.endDate.slice(0, 10) &&
            categorySlug === existing.categorySlug))
        : !title && !story && !goal && !endDate && !imageUrl;
      if (untouched) {
        window.localStorage.removeItem(storageKey);
        // Cleared form = a fresh attempt gets a fresh key (Loop 132).
        if (!existing) idempotencyKey.current = crypto.randomUUID();
      } else window.localStorage.setItem(storageKey, JSON.stringify(
        { title, categorySlug, goal, endDate, story, imageUrl,
          idempotencyKey: idempotencyKey.current }));
    } catch { /* storage full/blocked: form still works without autosave */ }
  }, [hydrated, storageKey, existing, locked, title, categorySlug, goal,
    endDate, story, imageUrl]);

  // Loop 148: the date picker offered past dates and dates beyond the
  // 2-year cap with no hint — a past date saved as a draft silently
  // and only failed at submit. Bound the picker to the same window
  // the server enforces (today UTC .. last date whose 23:59:59Z end
  // is within 2 years) and warn inline outside it.
  const { minEndDate, maxEndDate } = useMemo(() => {
    const now = Date.now();
    const min = new Date(now).toISOString().slice(0, 10);
    let max = new Date(now + 2 * 365 * 86_400_000).toISOString().slice(0, 10);
    if (new Date(`${max}T23:59:59Z`).getTime() > now + 2 * 365 * 86_400_000)
      max = new Date(new Date(`${max}T00:00:00Z`).getTime() - 86_400_000)
        .toISOString().slice(0, 10);
    return { minEndDate: min, maxEndDate: max };
  }, []);
  const endDatePast = !!endDate && endDate < minEndDate;
  const endDateTooFar = !!endDate && endDate > maxEndDate;
  const category = categoryBySlug(categorySlug) ?? CATEGORIES[0];
  const goalNumber = parseWholeDollars(goal) ?? 0; // Loop 133: no e-notation goal
  const daysLeft = useMemo(() => {
    if (!endDate) return 30;
    const diff = Math.ceil((new Date(`${endDate}T23:59:59Z`).getTime() - Date.now()) / 86_400_000);
    return Math.max(0, diff);
  }, [endDate]);

  async function submit(action: "draft" | "submit" | "save") {
    setError(""); setFieldErrors({});
    if (goal.trim() && parseWholeDollars(goal) === null) {
      const msg = "Goal amount must be whole dollars using digits only (for example 10000).";
      failFields({ goalAmount: msg }, msg);
      return;
    }
    const payload = {
      title, categorySlug, goalAmount: goalNumber, endDate, story,
      imageUrl: imageUrl || null,
    };
    const check = validateCampaignInput(payload, { forSubmission: action === "submit" });
    if ("errors" in check) {
      failFields(check.fieldErrors, check.errors.join(" "));
      return;
    }
    setBusy(action);
    try {
      if (!existing) {
        await api("/api/campaigns", {
          method: "POST",
          body: JSON.stringify({ ...payload,
            action: action === "submit" ? "submit" : "draft",
            idempotencyKey: idempotencyKey.current }),
        });
      } else {
        await api(`/api/campaigns/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...payload,
            action: action === "submit" ? "submit" : "save",
            // Loop 129: version this form loaded — server 409s a stale
            // copy instead of silently overwriting a newer save.
            expectedUpdatedAt: existing.updatedAt,
          }),
        });
      }
      try { window.localStorage.removeItem(storageKey); } catch { /* ignore */ }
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
    <form className="grid items-start gap-6 lg:grid-cols-[1.7fr_1fr]"
      onSubmit={(e) => { e.preventDefault(); if (!busy) void submit(locked ? "save" : "draft"); }}>
      <section className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-7">
        {existing?.status === "rejected" && existing.rejectionReason && (
          <p className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
            <strong>Admin feedback:</strong> <span dir="auto">{existing.rejectionReason}</span>
            <br />Fix this, then resubmit for review.
          </p>
        )}
        {restored && (
          <p role="status" className="mb-5 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-dark">
            Your unsaved draft was restored from this device.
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
            <input id="cf-title" name="title" dir="auto" className={fieldCls("title")} value={title}
              {...ariaFor("title")}
              onChange={(e) => { setTitle(e.target.value); clearField("title"); }}
              placeholder="e.g. Help Maya complete her nursing degree" />
            <CharCount value={title} max={120} min={5} />
            {fieldError("title")}
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-category">Category</label>
            <select id="cf-category" name="categorySlug" className={fieldCls("categorySlug")} value={categorySlug} disabled={locked}
              {...ariaFor("categorySlug")}
              onChange={(e) => { setCategorySlug(e.target.value); clearField("categorySlug"); }}>
              {CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
            {fieldError("categorySlug")}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="cf-goal">Goal amount (USD)</label>
              <input id="cf-goal" name="goalAmount" className={fieldCls("goalAmount")} type="text"
                inputMode="numeric" value={goal} disabled={locked}
                {...ariaFor("goalAmount")}
                onChange={(e) => { setGoal(normalizeAmountDigits(e.target.value)); clearField("goalAmount"); }} placeholder="10,000" />
              {fieldError("goalAmount")}
            </div>
            <div>
              <label className={labelCls} htmlFor="cf-end">End date</label>
              <input id="cf-end" name="endDate" className={fieldCls("endDate")} type="date" value={endDate}
                min={minEndDate} max={maxEndDate}
                {...ariaFor("endDate")}
                disabled={locked} onChange={(e) => { setEndDate(e.target.value); clearField("endDate"); }} />
              {fieldError("endDate")}
              {!locked && endDatePast && (
                <p role="alert" className="mt-1.5 text-sm font-medium text-amber-700">
                  This date has already passed. You can save a draft, but
                  you must change it before submitting for review.
                </p>
              )}
              {!locked && endDateTooFar && (
                <p role="alert" className="mt-1.5 text-sm font-medium text-amber-700">
                  End date can be at most 2 years away — please pick an
                  earlier date.
                </p>
              )}
              <p className="mt-1.5 text-xs text-muted">
                The campaign ends at 11:59 PM UTC on this date.
              </p>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-story">Your story</label>
            <textarea id="cf-story" name="story" dir="auto" className={`${fieldCls("story")} min-h-36`} value={story}
              {...ariaFor("story")}
              onChange={(e) => { setStory(e.target.value); clearField("story"); }}
              placeholder="Write who this is for, why help is needed, and how the money will be used…" />
            {/* Story-length hint (UI round 3: LaunchGood story prompts —
                who / why / how the money is used, with a live word
                count so creators know when the story is long enough). */}
            {(() => {
              const words = story.trim() ? story.trim().split(/\s+/).length : 0;
              return (
                <p className="mt-1.5 text-xs font-medium text-muted" role="status">
                  {words === 0
                    ? "Aim for 100+ words: who this is for, why help is needed, and how the money will be used."
                    : words < 100
                      ? `${words} word${words === 1 ? "" : "s"} — a little more helps: who is this for, and how will the money be used?`
                      : `${words} words — good length. Supporters can picture the need clearly.`}
                </p>
              );
            })()}
            <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-muted">
              <p>
                Plain text — leave a blank line between paragraphs. Links
                starting with https:// or www. become clickable; bold/list
                formatting does not work.
              </p>
              <div className="shrink-0 [&>p]:mt-0">
                <CharCount value={story} max={10_000} min={40} />
              </div>
            </div>
            {fieldError("story")}
          </div>
          <div>
            <label className={labelCls} htmlFor="cf-image">Image URL (optional)</label>
            <input id="cf-image" name="imageUrl" className={fieldCls("imageUrl")} type="url" value={imageUrl}
              {...ariaFor("imageUrl")}
              onChange={(e) => { setImageUrl(e.target.value); clearField("imageUrl"); }}
              placeholder="https://… (leave empty for category artwork)" />
            <CharCount value={imageUrl} max={2048} raw />
            {fieldError("imageUrl")}
          </div>
        </div>
        {error && (
          <div role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            <p>{error}</p>
            {error.includes("changed somewhere else") && (
              <button type="button"
                className="mt-2 rounded-full bg-red-700 px-4 py-2.5 font-bold text-white"
                onClick={() => {
                  // Loop 129: drop this stale copy (incl. its autosave,
                  // which would otherwise restore over the latest
                  // version) and load the newest saved campaign.
                  try { window.localStorage.removeItem(storageKey); }
                  catch { /* ignore */ }
                  window.location.reload();
                }}>
                Reload latest version
              </button>
            )}
          </div>
        )}
      </section>

      <div className="space-y-4 lg:sticky lg:top-32">
        <section className="rounded-2xl border border-line bg-page p-5" aria-label="Live preview">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-heading">Live preview</h2>
            {existing && <StatusBadge status={existing.status} />}
          </div>
          <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-card">
            <CampaignImage imageUrl={imageUrl || null} categorySlug={category.slug}
              categoryName={category.name} alt={title.trim() || "Campaign image"} />
            <div className="p-5">
              <h3 dir="auto" className="min-h-14 break-words [overflow-wrap:anywhere] text-lg font-bold leading-snug text-heading">
                {title.trim() || "Your campaign title"}
              </h3>
              <p dir="auto" className="mt-2 line-clamp-4 whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-muted">
                {story.trim()
                  ? <LinkedText text={story.trim()} />
                  : "Your story will appear here as you write it."}
              </p>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-teal-brand"
                  style={{ width: `${Math.min(100, existing?.percent ?? 0)}%` }} />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-lg font-bold">{formatUSD(existing?.raised ?? 0)}</span>
                <span className="font-bold text-teal-dark">{existing?.percent ?? 0}%</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted">
                <span>{goalNumber > 0 ? `of ${formatUSD(goalNumber)} goal` : "Set a goal amount"}</span>
                <span>{endDate ? daysLeftLabel(daysLeft, `${endDate}T23:59:59Z`) : "Pick an end date"}</span>
              </div>
              {existing && (existing.supporters ?? 0) > 0 && (
                <p className="mt-1 text-sm text-muted">
                  {existing.supporters} supporter{existing.supporters === 1 ? "" : "s"} so far
                </p>
              )}
            </div>
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          {locked ? (
            <button type="submit" disabled={!!busy}
              className="flex-1 rounded-2xl bg-teal-brand px-6 py-4 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          ) : (
            <>
              <button type="submit" disabled={!!busy}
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
          Unsaved writing auto-saves on this device.
        </p>
      </div>
    </form>
  );
}
