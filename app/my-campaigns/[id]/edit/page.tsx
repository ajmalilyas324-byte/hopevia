"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CampaignForm from "@/components/CampaignForm";
import { api, fetchMe } from "@/lib/client/api";
import type { Campaign } from "@/lib/types";

export default function EditCampaignPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const me = await fetchMe();
      if (!me.profile) { router.replace(`/login?next=/my-campaigns/${id}/edit`); return; }
      const data = await api<{ campaign: Campaign }>(`/api/campaigns/${id}`);
      setCampaign(data.campaign);
    })().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [id, router]);

  if (error)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p role="alert" className="rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!campaign)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading campaign…</p>;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/my-campaigns" className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-dark">
        ← Back to My campaigns
      </Link>
      <h1 className="mt-3 text-3xl font-bold text-heading">Edit campaign</h1>
      <p dir="auto" className="mt-2 text-muted">{campaign.title}</p>
      <div className="mt-7"><CampaignForm existing={campaign} /></div>
    </div>
  );
}
