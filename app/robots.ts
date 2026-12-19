import type { MetadataRoute } from "next";
import { siteBaseUrl } from "@/lib/site-url";

/**
 * robots.txt (Loop 59): public pages crawlable, private/API areas not.
 * Points crawlers at the sitemap when the live base URL is known
 * (Loop 102); locally the Sitemap line is omitted. force-dynamic so
 * the base URL is read at request time, not frozen at build time.
 */
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  const base = siteBaseUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin", "/dashboard", "/my-campaigns",
        "/my-contributions", "/notifications", "/settings", "/create",
        "/login", "/signup"],
    },
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}
