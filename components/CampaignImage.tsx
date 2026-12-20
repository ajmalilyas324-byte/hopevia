"use client";

import { useState } from "react";
import { safeImageUrl } from "@/lib/validation";
import CampaignArt from "./CampaignArt";

/**
 * Loop 117: the creator's image URL was saved but never shown — card,
 * detail page and form preview always rendered category artwork.
 * Now a safe https image is shown (same fixed heights as the artwork,
 * so layout never shifts); no image, an unsafe URL, or a load failure
 * falls back to the category artwork.
 */
export default function CampaignImage({
  imageUrl, categorySlug, categoryName, alt, large = false,
}: {
  imageUrl: string | null;
  categorySlug: string;
  categoryName: string;
  alt: string;
  large?: boolean;
}) {
  const src = safeImageUrl(imageUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <CampaignArt categorySlug={categorySlug} categoryName={categoryName}
        large={large} />
    );
  }
  return (
    <div className={`relative overflow-hidden bg-line print:h-40 ${large ? "h-64 sm:h-80" : "h-40"}`}>
      {/* Plain <img>: creator-supplied external URL, CSP img-src https:. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
        onError={() => setFailedSrc(src)} />
      <span className="absolute left-4 top-4 rounded-full bg-card px-3 py-1 text-xs font-bold text-heading">
        {categoryName}
      </span>
    </div>
  );
}
