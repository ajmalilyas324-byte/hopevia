import Link from "next/link";
import { notFound } from "next/navigation";
import CampaignArt from "@/components/CampaignArt";
import CampaignUpdates from "@/components/CampaignUpdates";
import ContributePanel from "@/components/ContributePanel";
import ShareButton from "@/components/ShareButton";
import ConfigNotice from "@/components/ConfigNotice";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { formatUSD } from "@/lib/progress";

// Always fresh: newly approved campaigns and contributions show at once.
export const dynamic = "force-dynamic";

export default async function CampaignDetailPage({
  params,
}: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (getMode() === "unconfigured") return <ConfigNotice />;
  const data = await getRepository().getCampaignBySlug(slug);
  if (!data) notFound();
  const { campaign, recentSupporters, updates } = data;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/discover" className="text-sm font-semibold text-teal-dark">← Back to Discover</Link>
      <div className="mt-4 grid gap-8 lg:grid-cols-[1.7fr_1fr]">
        <div className="min-w-0 lg:col-start-1">
          <div className="overflow-hidden rounded-2xl border border-line">
            <CampaignArt categorySlug={campaign.categorySlug}
              categoryName={campaign.categoryName} large />
          </div>
          <h1 className="mt-6 break-words [overflow-wrap:anywhere] text-3xl font-bold leading-tight text-navy">{campaign.title}</h1>
          <p className="mt-3 whitespace-pre-line break-words [overflow-wrap:anywhere] text-lg leading-relaxed text-muted">{campaign.story}</p>
        </div>
        <div className="space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          <ContributePanel campaign={campaign} />
          <ShareButton title={campaign.title} />
        </div>
        <div className="min-w-0 lg:col-start-1">
          <section className="rounded-2xl border border-line bg-white p-6" aria-label="Recent supporters">
            <h2 className="text-xl font-bold text-navy">Recent supporters</h2>
            {recentSupporters.length === 0 ? (
              <p className="mt-3 text-muted">No supporters yet — be the first to help.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentSupporters.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-semibold break-words [overflow-wrap:anywhere]">
                        {s.isAnonymous ? "Anonymous" : s.supporterName}
                        {s.isOrganizer && !s.isAnonymous && (
                          <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 align-middle text-xs font-bold text-teal-dark">
                            Organizer
                          </span>
                        )}
                      </span>
                      <span className="block break-words [overflow-wrap:anywhere] text-sm text-muted">
                        {new Date(s.createdAt).toLocaleDateString("en-US",
                          { month: "long", day: "numeric", year: "numeric" })}
                        {s.message ? ` · “${s.message}”` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold text-teal-dark">{formatUSD(s.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <CampaignUpdates campaignId={campaign.id} creatorId={campaign.creatorId}
            initialUpdates={updates}
            acceptingUpdates={["live", "funded", "closed"].includes(campaign.status)} />
        </div>
      </div>
    </div>
  );
}
