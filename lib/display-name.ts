/**
 * Admin-only display name (19 Dec 2026, second-Muse AdminUserName
 * Note 1+2): one helper for the admin users heading, confirm dialogs
 * and server action messages, so they never disagree. A real profile
 * name wins; the generic "Hopevia member" fallback resolves to the
 * email prefix (admin already sees the full email on the same card —
 * never use this on public pages, where the prefix must not show);
 * an empty email falls back to "Unnamed user" instead of a blank.
 */
export function adminDisplayName(name: string, email: string): string {
  const trimmed = (name ?? "").trim();
  if (trimmed && trimmed !== "Hopevia member") return trimmed;
  const prefix = (email ?? "").split("@")[0].trim();
  return prefix || "Unnamed user";
}
