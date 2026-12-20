import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import CampaignImage from "@/components/CampaignImage";
import CampaignUpdates from "@/components/CampaignUpdates";
import ContributePanel from "@/components/ContributePanel";
import LinkedText from "@/components/LinkedText";
import HideSupporterMessage from "@/components/HideSupporterMessage";
import ReportCampaign from "@/components/ReportCampaign";
import ShareButton from "@/components/ShareButton";
import ConfigNotice from "@/components/ConfigNotice";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { daysLeftLabel, formatUSD, supporterLabel } from "@/lib/progress";
import { siteBaseUrl } from "@/lib/site-url";
import { getBranding } from "@/lib/server/branding";
import { getCampaignPreview } from "@/lib/server/service";
import { SESSION_COOKIE } from "@/lib/server/session-refresh";
import { charCount, truncateChars } from "@/lib/validation";

// Speed: the HTML renders per request (searchParams / slug), so
// it is never a cached copy; the public data fetch underneath is
// cached 30s and cleared at once by any successful write
// (Loop 190, lib/cache-tags.ts).
export const revalidate = 30;


// Loop 110 Note: every page shared the site title, so a shared campaign
// link looked identical to the home page. Campaign pages now carry
// their own title/description (demo label kept in the description).
export async function generateMetadata({
  params,
}: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (getMode() === "unconfigured") return {};
  const data = await getRepository().getCampaignBySlug(slug).catch(() => null);
  if (!data) return {};
  const branding = await getBranding();
  const title = `${data.campaign.title} — ${branding.siteName}`;
  const story = data.campaign.story.replace(/\s+/g, " ").trim();
  const description =
    // Loop 146: grapheme-safe cut — .slice could split an emoji.
    `${truncateChars(story, 140)}${charCount(story) > 140 ? "…" : ""} ` +
    `(Demo project: contributions are simulated, no real money moves.)`;
  return {
    title,
    description,
    // Loop 149: canonical lowercase campaign address.
    alternates: { canonical: `/campaigns/${data.campaign.slug}` },
    openGraph: { title, description, siteName: branding.siteName, type: "website",
      images: [{ url: "/og-image.png", width: 1200, height: 630,
        alt: `${branding.siteName} — ${branding.tagline}` }] },
    twitter: { card: "summary_large_image", title, description,
      images: ["/og-image.png"] },
  };
}

export default async function CampaignDetailPage({
  params,
}: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (getMode() === "unconfigured") return <ConfigNotice />;
  let data = await getRepository().getCampaignBySlug(slug);
  // Loop 191 Note: a non-public campaign still 404s for guests and
  // other users, but its signed-in creator (or an admin) sees the
  // real page as a labelled preview before submitting.
  let preview = false;
  if (!data) {
    const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
    data = await getCampaignPreview(token, slug);
    preview = data !== null;
  }
  if (!data) notFound();
  const branding = await getBranding();
  const { campaign, recentSupporters, supportersTotal, updates, updatesHasMore } = data;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/discover" className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-dark print:hidden">← Back to Discover</Link>
      {preview && (
        <p role="status" className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 font-semibold text-amber-800 print:hidden">
          Preview — only you can see this page. This campaign is{" "}
          {campaign.status === "pending" ? "waiting for review"
            : campaign.status === "rejected" ? "not approved yet"
            : campaign.status}
          {" "}and is not public yet, so the share link will not work
          for anyone else.
        </p>
      )}
      <div className="mt-4 grid gap-8 lg:grid-cols-[1.7fr_1fr]">
        <div className="min-w-0 lg:col-start-1">
          <div className="overflow-hidden rounded-2xl border border-line print:border-0">
            <CampaignImage imageUrl={campaign.imageUrl}
              categorySlug={campaign.categorySlug}
              categoryName={campaign.categoryName} alt={campaign.title} large />
          </div>
          <h1 dir="auto" className="mt-6 break-words [overflow-wrap:anywhere] text-3xl font-bold leading-tight text-heading">{campaign.title}</h1>
          <p className="mt-2 text-muted">
            by <span dir="auto" className="font-semibold text-ink">{campaign.creatorName}</span>
            {campaign.creatorVerified && (
              <span className="ml-2 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-dark">
                ✓ Verified creator
              </span>
            )}
          </p>
          {/* Loop 164: title/story/image changed after launch —
              supporters and admins were notified; the date stays
              visible here so nobody has to take the edit on trust. */}
          {campaign.contentEditedAt && (
            <p className="mt-2 inline-block rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-800">
              ✏️ Edited after launch ·{" "}
              {new Date(campaign.contentEditedAt).toLocaleDateString("en-US",
                { month: "long", day: "numeric", year: "numeric" })}
            </p>
          )}
          {/* Loop 178: print-only summary + full URL — the amounts
              live in ContributePanel (hidden in print), and a paper
              flyer needs the address written on it. */}
          <div className="mt-4 hidden rounded-2xl border border-line p-4 print:block">
            <p className="font-bold text-heading">
              {formatUSD(campaign.raised)} raised of {formatUSD(campaign.goalAmount)} goal
              {" · "}{supporterLabel(campaign.supporters)}
              {" · "}{campaign.status === "funded" ? "Goal reached"
                : campaign.status === "closed" ? "Closed"
                : daysLeftLabel(campaign.daysLeft)}
              {campaign.categoryName ? ` · ${campaign.categoryName}` : ""}
            </p>
            <p className="mt-1 break-all text-sm text-muted">
              Support this campaign: {siteBaseUrl()}/campaigns/{campaign.slug}
              {" "}(Demo contribution — no real money)
            </p>
          </div>
          <p dir="auto" className="mt-3 whitespace-pre-line break-words [overflow-wrap:anywhere] text-lg leading-relaxed text-muted"><LinkedText text={campaign.story} /></p>
        </div>
        <div className="space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          {/* Allowlist only (Loop 137): never hand the whole campaign
              object to a client component / public payload. */}
          <ContributePanel campaign={{
            slug: campaign.slug, creatorId: campaign.creatorId,
            creatorName: campaign.creatorName,
            creatorVerified: campaign.creatorVerified,
            goalAmount: campaign.goalAmount, status: campaign.status,
            raised: campaign.raised, supporters: campaign.supporters,
            daysLeft: campaign.daysLeft,
          }} />
          {!preview && (
            <>
              <ShareButton title={campaign.title} siteName={branding.siteName} />
              {/* Loop 162: flag a wrong campaign for admin review. */}
              <ReportCampaign slug={campaign.slug} creatorId={campaign.creatorId} />
            </>
          )}
        </div>
        <div className="min-w-0 lg:col-start-1">
          <section className="rounded-2xl border border-line bg-card p-6" aria-label="Recent supporters">
            <h2 className="text-xl font-bold text-heading">Recent supporters</h2>
            {recentSupporters.length === 0 ? (
              <p className="mt-3 text-muted">{campaign.status === "closed"
                ? "No supporters."
                : "No supporters yet — be the first to help."}</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {recentSupporters.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span dir="auto" className="font-semibold break-words [overflow-wrap:anywhere]">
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
                        {s.message ? <> · <span dir="auto">“<LinkedText text={s.message} />”</span></> : ""}
                      </span>
                      {/* Loop 191: admin/supporter can take a wrong
                          message off the wall. Anonymous owner id is
                          never sent to the browser. */}
                      {s.message && (
                        <HideSupporterMessage contributionId={s.id}
                          ownerId={s.isAnonymous ? null : s.userId} />
                      )}
                    </span>
                    <span className="shrink-0 font-bold text-teal-dark">{formatUSD(s.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            {supportersTotal > recentSupporters.length && (
              <p className="mt-3 text-sm text-muted">
                {`Showing the latest ${recentSupporters.length} of ${supportersTotal} contributions.`}
              </p>
            )}
          </section>

          <CampaignUpdates campaignId={campaign.id} creatorId={campaign.creatorId}
            initialUpdates={updates} initialHasMore={updatesHasMore}
            acceptingUpdates={["live", "funded", "closed"].includes(campaign.status)} />
        </div>
      </div>
    </div>
  );
}
