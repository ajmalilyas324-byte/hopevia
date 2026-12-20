import type { MetadataRoute } from "next";
import { getRepository } from "@/lib/data/repository";
import { siteBaseUrl } from "@/lib/site-url";

/**
 * sitemap.xml (Loop 59, fixed Loop 102): public pages + live/funded
 * campaigns. force-dynamic so campaign URLs are read at request time —
 * as a static route it was frozen at build time, and a build without
 * DEMO_MODE/Supabase env baked in only the 4 static pages forever.
 * Absolute URLs need SITE_URL (live domain); on Vercel the
 * deployment URL is used as a fallback (see lib/site-url.ts). Without
 * either, paths stay relative for the local demo check.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteBaseUrl();
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/discover`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/how-it-works`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/about`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/privacy`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/terms`, changeFrequency: "monthly", priority: 0.4 },
  ];
  try {
    // One lightweight slug/updated_at fetch for every live/funded
    // campaign (SitemapFavicon verify Notes 1+2): paging listCampaigns
    // re-ran Supabase fetchAll() per page, and 500 pages x 100 plus the
    // 4 static entries could exceed the 50,000-URL protocol limit.
    // listSitemapCampaigns caps campaign URLs at 49,996; the slice is
    // a belt-and-braces guard so the total can never pass 50,000.
    const campaigns = await getRepository().listSitemapCampaigns();
    for (const c of campaigns)
      entries.push({
        url: `${base}/campaigns/${c.slug}`,
        lastModified: c.updatedAt, changeFrequency: "daily", priority: 0.8,
      });
  } catch { /* unconfigured: static pages only */ }
  return entries.slice(0, 50000);
}
