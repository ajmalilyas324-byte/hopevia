import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PrintPosterButton from "@/components/PrintPosterButton";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { daysLeftLabel, formatUSD, percentOf, supporterLabel } from "@/lib/progress";
import { siteBaseUrl } from "@/lib/site-url";
import { getBranding } from "@/lib/server/branding";
import { truncateChars, charCount } from "@/lib/validation";

export const revalidate = 30;

export async function generateMetadata({
  params,
}: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (getMode() === "unconfigured") return {};
  const data = await getRepository().getCampaignBySlug(slug).catch(() => null);
  if (!data) notFound();
  return { title: `Poster — ${data.campaign.title}`,
    robots: { index: false } };
}

// UI round 10: printable poster for offline sharing (JustGiving
// page-QR / poster pattern). No QR image is generated — the full
// address is printed large instead of claiming a scannable code.
export default async function PosterPage({
  params,
}: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = getMode() === "unconfigured" ? null
    : await getRepository().getCampaignBySlug(slug).catch(() => null);
  if (!data) notFound();
  const branding = await getBranding();
  const { campaign } = data;
  const percent = percentOf(campaign.raised, campaign.goalAmount);
  const url = `${siteBaseUrl()}/campaigns/${campaign.slug}`;
  const story = campaign.story.replace(/\s+/g, " ").trim();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/campaigns/${campaign.slug}`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-dark">
          ← Back to campaign
        </Link>
        <PrintPosterButton />
      </div>
      <article className="rounded-3xl border-2 border-navy bg-card p-8 text-center sm:p-12">
        <p className="text-sm font-bold uppercase tracking-widest text-teal-dark">
          {branding.siteName} · {campaign.categoryName ?? "Campaign"}
        </p>
        <h1 dir="auto" className="mt-4 break-words [overflow-wrap:anywhere] text-4xl font-bold leading-tight text-heading sm:text-5xl">
          {campaign.title}
        </h1>
        <p className="mt-3 text-lg text-muted">
          Organized by <span dir="auto" className="font-semibold text-ink">{campaign.creatorName}</span>
          {campaign.creatorVerified ? " · ✓ Verified creator" : ""}
        </p>
        <p dir="auto" className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-ink">
          {truncateChars(story, 220)}{charCount(story) > 220 ? "…" : ""}
        </p>
        <div className="mx-auto mt-8 max-w-md">
          <div className="h-4 overflow-hidden rounded-full bg-line" role="img"
            aria-label={`${percent}% funded`}>
            <div className="h-full rounded-full bg-teal-brand"
              style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          <p className="mt-3 text-xl font-bold text-heading">
            {formatUSD(campaign.raised)} raised of {formatUSD(campaign.goalAmount)}
          </p>
          <p className="mt-1 text-muted">
            {percent}% funded · {supporterLabel(campaign.supporters)} ·{" "}
            {campaign.status === "funded" ? "Goal reached"
              : campaign.status === "closed" ? "Closed"
              : daysLeftLabel(campaign.daysLeft, campaign.endDate)}
          </p>
        </div>
        <p className="mt-10 text-sm font-semibold uppercase tracking-wide text-muted">
          Support this campaign at
        </p>
        <p className="mt-1 break-all text-2xl font-bold text-teal-dark">{url}</p>
        <p className="mt-6 text-sm text-muted">
          Demo contribution — no real money. {branding.tagline}
        </p>
      </article>
      <p className="mt-4 text-center text-sm text-muted print:hidden">
        Print it for a noticeboard, shop window or event — the full
        address is on the poster so anyone can type it in.
      </p>
    </div>
  );
}
