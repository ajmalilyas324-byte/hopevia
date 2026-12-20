import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import CampaignCard from "@/components/CampaignCard";
import CampaignImage from "@/components/CampaignImage";
import CampaignTabs from "@/components/CampaignTabs";
import CampaignUpdates from "@/components/CampaignUpdates";
import ContributePanel from "@/components/ContributePanel";
import LinkedText from "@/components/LinkedText";
import HideSupporterMessage from "@/components/HideSupporterMessage";
import ReportCampaign from "@/components/ReportCampaign";
import SaveCampaignButton from "@/components/SaveCampaignButton";
import ShareButton from "@/components/ShareButton";
import ConfigNotice from "@/components/ConfigNotice";
import { getMode } from "@/lib/config";
import { getRepository } from "@/lib/data/repository";
import { daysLeftLabel, formatUSD, percentOf, supporterLabel } from "@/lib/progress";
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
  if (!data) {
    // Loop 210 regression guard: with a loading.tsx skeleton the page
    // streams, so notFound() in the page body arrives after the 200
    // shell is sent and the status stays 200. Metadata resolves
    // before streaming, so the missing-campaign 404 is decided here
    // — with the same creator/admin preview exception as the page.
    const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
    const preview = await getCampaignPreview(token, slug).catch(() => null);
    if (!preview) notFound();
    return {};
  }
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

/** First letter for an initials avatar (code-point safe). */
const initialOf = (name: string) =>
  [...name.trim()][0]?.toUpperCase() ?? "?";

/** "2 hours ago" / "Yesterday" / a plain date for older support. */
function relativeTime(iso: string, now = new Date()): string {
  const then = new Date(iso).getTime();
  const minutes = Math.floor((now.getTime() - then) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString("en-US",
    { month: "long", day: "numeric", year: "numeric" });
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
  const percent = percentOf(campaign.raised, campaign.goalAmount);
  const contributable = !preview &&
    (campaign.status === "live" || campaign.status === "funded");
  // UI round 8: similar campaigns (Kickstarter recommendations /
  // GoFundMe similar-fundraisers pattern) — same category, open
  // campaigns only, never this one, never on a private preview.
  const similar = preview ? [] : (await getRepository()
    .listCampaigns({ categorySlug: campaign.categorySlug, pageSize: 4 })
    .catch(() => null))?.items
    .filter((c) => c.slug !== campaign.slug).slice(0, 3) ?? [];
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
      {/* P5: title + organizer line above the image (mockup 03), so
          who is asking is clear before the picture, not after it. */}
      <h1 dir="auto" className="mt-4 break-words [overflow-wrap:anywhere] text-3xl font-bold leading-tight text-heading sm:text-4xl">{campaign.title}</h1>
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-muted">
        <span aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white">
          {initialOf(campaign.creatorName)}
        </span>
        <span dir="auto" className="min-w-0 break-words [overflow-wrap:anywhere] font-semibold text-ink">{campaign.creatorName}</span>
        {campaign.creatorVerified && (
          <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-dark">
            ✓ Verified creator
          </span>
        )}
        {campaign.categoryName && <span>· {campaign.categoryName}</span>}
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
            : daysLeftLabel(campaign.daysLeft, campaign.endDate)}
          {campaign.categoryName ? ` · ${campaign.categoryName}` : ""}
        </p>
        <p className="mt-1 break-all text-sm text-muted">
          Support this campaign: {siteBaseUrl()}/campaigns/{campaign.slug}
          {" "}(Demo contribution — no real money)
        </p>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:gap-8">
        <div className="order-1 min-w-0 lg:col-start-1 lg:row-start-1">
          <div className="overflow-hidden rounded-2xl border border-line print:border-0">
            <CampaignImage imageUrl={campaign.imageUrl}
              categorySlug={campaign.categorySlug}
              categoryName={campaign.categoryName} alt={campaign.title} large />
          </div>
        </div>
        <div id="contribute" tabIndex={-1}
          className="order-2 scroll-mt-24 space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          {/* Allowlist only (Loop 137): never hand the whole campaign
              object to a client component / public payload. */}
          <ContributePanel campaign={{
            slug: campaign.slug, title: campaign.title,
            creatorId: campaign.creatorId,
            creatorName: campaign.creatorName,
            creatorVerified: campaign.creatorVerified,
            goalAmount: campaign.goalAmount, status: campaign.status,
            raised: campaign.raised, supporters: campaign.supporters,
            daysLeft: campaign.daysLeft, endDate: campaign.endDate,
          }} />
          {/* P5 trust line next to the donate panel — honest demo
              copy only: no guarantee wording, no real-money claim. */}
          <p className="rounded-2xl border border-line bg-card px-4 py-3 text-sm leading-relaxed text-muted print:hidden">
            <span className="font-bold text-teal-dark">
              ✓ Admin-reviewed before going live
            </span>
            {campaign.creatorVerified ? " · ✓ Verified creator" : ""}
            {" "}· Demo contribution in USD — no real money moves. You
            can refund your own demo contribution from My Contributions.
          </p>
          {!preview && (
            <>
              {/* UI round 6: low-pressure save-for-later (device-local,
                  no account) next to share — Kickstarter Remind-me /
                  Indiegogo Follow pattern, without a reminder claim. */}
              <SaveCampaignButton slug={campaign.slug} title={campaign.title}
                categoryName={campaign.categoryName} endDate={campaign.endDate} />
              <ShareButton title={campaign.title} siteName={branding.siteName} />
              {/* UI round 10: offline share — printable poster. */}
              <Link href={`/campaigns/${campaign.slug}/poster`}
                className="flex min-h-11 items-center justify-center rounded-full border border-line bg-card px-4 text-sm font-bold text-heading hover:border-teal-brand print:hidden">
                🖨 Print a poster for this campaign
              </Link>
              {/* Loop 162: flag a wrong campaign for admin review. */}
              <ReportCampaign slug={campaign.slug} creatorId={campaign.creatorId} />
            </>
          )}
        </div>
        <div className="order-3 min-w-0 lg:col-start-1 lg:row-start-2">
          <CampaignTabs
            updatesCountLabel={`${updates.length}${updatesHasMore ? "+" : ""}`}
            supportersCount={campaign.supporters}
            story={(
              <>
                <p dir="auto" className="whitespace-pre-line break-words [overflow-wrap:anywhere] text-lg leading-relaxed text-ink"><LinkedText text={campaign.story} /></p>
                {/* P5 organizer card (mockup 03). There is no direct
                    organizer messaging, so Contact goes to the site
                    contact page — never an invented email/address. */}
                <section aria-label="Organizer"
                  className="mt-8 flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-card p-5">
                  <span aria-hidden="true"
                    className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-navy text-xl font-bold text-white">
                    {initialOf(campaign.creatorName)}
                  </span>
                  <div className="min-w-0 flex-1 basis-48">
                    <h2 dir="auto" className="break-words [overflow-wrap:anywhere] text-lg font-bold text-heading">
                      Organizer: {campaign.creatorName}
                    </h2>
                    <p className="mt-0.5 text-sm text-muted">
                      {campaign.creatorVerified
                        ? "✓ Verified creator (admin-approved)"
                        : "Campaign organizer"}
                      {campaign.categoryName ? ` · ${campaign.categoryName}` : ""}
                    </p>
                  </div>
                  <span className="flex shrink-0 flex-wrap gap-2 print:hidden">
                    <Link href={`/discover?q=${encodeURIComponent(campaign.creatorName)}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-line px-5 py-2.5 font-bold text-teal-dark hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand">
                      More by this organizer
                    </Link>
                    <Link href="/contact"
                      className="inline-flex min-h-11 items-center rounded-full border-2 border-teal-brand px-6 py-2.5 font-bold text-teal-dark hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand">
                      Contact
                    </Link>
                  </span>
                </section>
              </>
            )}
            updates={(
              <CampaignUpdates campaignId={campaign.id} creatorId={campaign.creatorId}
                initialUpdates={updates} initialHasMore={updatesHasMore}
                acceptingUpdates={["live", "funded", "closed"].includes(campaign.status)} />
            )}
            supporters={(
              <section aria-label="Recent supporters">
                <h2 className="text-xl font-bold text-heading">Recent supporters</h2>
                {recentSupporters.length === 0 ? (
                  <div className="mt-3 rounded-2xl border border-dashed border-line bg-card px-5 py-8 text-center">
                    <p aria-hidden="true" className="text-3xl">🤝</p>
                    <p className="mt-2 font-semibold text-heading">{campaign.status === "closed"
                      ? "No supporters."
                      : "No supporters yet"}</p>
                    {campaign.status !== "closed" && (
                      <p className="mt-1 text-sm text-muted">Be the first to help — early supporters inspire others to give.</p>
                    )}
                  </div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {recentSupporters.map((s) => {
                      const displayName = s.isAnonymous ? "Anonymous" : s.supporterName;
                      return (
                        <li key={s.id}
                          className="flex items-start gap-3 rounded-2xl border border-line bg-card p-4">
                          <span aria-hidden="true"
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-brand font-bold text-white">
                            {initialOf(displayName)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span dir="auto" className="font-semibold break-words [overflow-wrap:anywhere]">
                              {displayName}
                              {s.isOrganizer && !s.isAnonymous && (
                                <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 align-middle text-xs font-bold text-teal-dark">
                                  Organizer
                                </span>
                              )}
                            </span>
                            <span className="block break-words [overflow-wrap:anywhere] text-sm text-muted">
                              <time dateTime={s.createdAt}
                                title={new Date(s.createdAt).toLocaleDateString("en-US",
                                  { month: "long", day: "numeric", year: "numeric" })}>
                                {relativeTime(s.createdAt)}
                              </time>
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
                      );
                    })}
                  </ul>
                )}
                {supportersTotal > recentSupporters.length && (
                  <p className="mt-3 text-sm text-muted">
                    {`Showing the latest ${recentSupporters.length} of ${supportersTotal} contributions.`}
                  </p>
                )}
              </section>
            )}
          />
        </div>
      </div>
      {similar.length > 0 && (
        <section aria-label="Similar campaigns" className="mt-12 print:hidden">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="text-2xl font-bold text-heading">
              Similar {campaign.categoryName ? `${campaign.categoryName} ` : ""}campaigns
            </h2>
            <Link href={`/discover?category=${encodeURIComponent(campaign.categorySlug)}`}
              className="inline-flex min-h-11 items-center text-sm font-bold text-teal-dark">
              See all in this category →
            </Link>
          </div>
          <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {similar.map((c) => <CampaignCard key={c.id} campaign={c} />)}
          </div>
        </section>
      )}
      {/* P2 mobile sticky Contribute bar: raised + % always in reach
          while reading the story; tapping scrolls to the panel. It
          sits directly above the fixed MobileNav (69px + safe area)
          so neither bar covers the other, and the spacer below keeps
          the footer clear of it at the end of the scroll. */}
      {contributable && (
        <>
          <div aria-hidden="true" className="h-20 lg:hidden print:hidden" />
          <div className="fixed inset-x-0 bottom-[calc(4.3125rem+env(safe-area-inset-bottom))] z-40 border-t border-line bg-card pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-4px_16px_rgba(13,42,67,0.12)] lg:hidden print:hidden">
            <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1">
                <span className="block truncate font-bold text-heading">
                  {formatUSD(campaign.raised)} raised
                </span>
                <span className="block truncate text-sm text-muted">
                  {percent}% of {formatUSD(campaign.goalAmount)} · USD demo
                </span>
              </p>
              <a href="#contribute"
                aria-label="Contribute to this campaign (demo contribution in USD, no real money)"
                className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand">
                Contribute
              </a>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
