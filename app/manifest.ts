import type { MetadataRoute } from "next";
import { getBranding } from "@/lib/server/branding";

// Loop 116 Note: no web app manifest, so phones could not offer
// "Add to Home Screen" with the site name/icon. Name, tagline and
// theme colour follow Admin branding. No service worker on purpose:
// offline caching could serve a stale demo after a deploy.
// Branding refresh cadence matches the root layout (30s).
export const revalidate = 30;

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await getBranding();
  // Loop 209 Note 2: home screens truncate short_name at ~12 chars,
  // so cap it here instead of letting a long admin site name be cut
  // mid-word by the phone. Full name stays in `name`.
  const shortName = branding.siteName.trim().slice(0, 12).trimEnd();
  return {
    name: branding.siteName,
    short_name: shortName || branding.siteName,
    description: branding.tagline,
    start_url: "/",
    display: "standalone",
    background_color: "#0D2A43",
    theme_color: branding.primaryColor,
    icons: [
      // Loop 209 Note 2: maskable so Android fills the icon shape
      // instead of shrinking it inside a white border. The heart sits
      // inside the maskable safe zone (centre 80%).
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
