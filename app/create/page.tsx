"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CampaignForm from "@/components/CampaignForm";
import { fetchMe } from "@/lib/client/api";

export default function CreateCampaignPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    fetchMe()
      .then((me) => {
        if (!me.profile) router.replace("/login?next=/create");
        else setReady(true);
      })
      .catch(() => router.replace("/login?next=/create"));
  }, [router]);
  if (!ready)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading…</p>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading sm:text-4xl">Start your campaign</h1>
      <p className="mt-2 text-muted">
        Tell your story — save a draft, or submit it for admin review.
      </p>
      {/* Real 3-step guide (UI round 2, GoFundMe create-flow pattern):
          replaces the old decorative fake progress bar. */}
      <ol className="mt-5 grid max-w-3xl gap-3 sm:grid-cols-3">
        {[
          ["1", "Tell your story", "Who you are, what you need, and how the money will be spent. Aim for 100+ words."],
          ["2", "Set goal & date", "A clear goal and end date. Both lock after admin approval."],
          ["3", "Submit & share", "An admin reviews it first. Once live, share the link everywhere."],
        ].map(([n, t, d]) => (
          <li key={n} className="rounded-2xl border border-line bg-card p-4">
            <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-teal-brand font-bold text-white">{n}</span>
            <p className="mt-2 font-bold text-heading">{t}</p>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </li>
        ))}
      </ol>
      <div className="mt-7"><CampaignForm /></div>
    </div>
  );
}
