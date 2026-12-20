/**
 * Whole-dollar amount typing (Loop 133).
 * type="number" silently accepted e-notation ("1e3" -> $1,000) and
 * silently emptied Arabic/Urdu digits ("١٢٣" -> "" -> default $25).
 * Amount boxes are type="text" + inputMode="numeric" now: Arabic-Indic
 * (٠-٩) and Extended Arabic-Indic (۰-۹) digits are converted to English
 * digits as the user types, and only plain digits (with optional $,
 * commas, spaces, leading +) parse — anything else is an error the
 * user sees, never a silently different amount.
 */
export function normalizeAmountDigits(raw: string): string {
  return raw.replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}

/** Parse a typed whole-dollar amount; null = not plain digits. */
export function parseWholeDollars(raw: string): number | null {
  const cleaned = normalizeAmountDigits(raw)
    .trim()
    .replace(/^\$/, "")
    .replace(/[,\s]/g, "")
    .replace(/^\+/, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) ? value : null;
}
