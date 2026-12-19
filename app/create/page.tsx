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
    return <p className="px-4 py-16 text-center text-muted">Loading…</p>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading sm:text-4xl">Start your campaign</h1>
      <p className="mt-2 text-muted">
        Tell your story — save a draft, or submit it for admin review.
      </p>
      <div className="mt-3 h-2.5 max-w-2xl overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full w-2/3 rounded-full bg-teal-brand" />
      </div>
      <div className="mt-7"><CampaignForm /></div>
    </div>
  );
}
