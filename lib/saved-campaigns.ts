/**
 * UI round 6 (Kickstarter "Remind me" / Indiegogo Follow / Buy Me a
 * Coffee free-follow pattern): a low-pressure way to keep a campaign
 * for later without contributing or creating an account.
 *
 * Honest limit: this is device-local only (localStorage). There is
 * no server follow, no email reminder and no cross-device sync —
 * the copy in the UI says exactly that. A real follow/reminder
 * feature needs a schema table + notification wiring (noted in
 * UI-IMPROVEMENT-PLAN.md, not built here).
 */
export type SavedCampaign = {
  slug: string;
  title: string;
  categoryName: string;
  savedAt: string;
  // UI round 9: end date captured at save time (it is locked once a
  // campaign is live), so /saved can warn "ending soon" with no
  // server fetch. Older saved entries have "" and show no badge.
  endDate: string;
};

export const SAVED_KEY = "hopevia-saved-campaigns";

export function readSavedCampaigns(): SavedCampaign[] {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedCampaign =>
        typeof item === "object" && item !== null &&
        typeof (item as SavedCampaign).slug === "string" &&
        typeof (item as SavedCampaign).title === "string",
    ).map((item) => ({
      slug: item.slug,
      title: item.title,
      categoryName: typeof item.categoryName === "string" ? item.categoryName : "",
      savedAt: typeof item.savedAt === "string" ? item.savedAt : "",
      endDate: typeof item.endDate === "string" ? item.endDate : "",
    }));
  } catch {
    return [];
  }
}

export function writeSavedCampaigns(items: SavedCampaign[]): boolean {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("hopevia-saved-changed"));
    return true;
  } catch {
    return false;
  }
}
