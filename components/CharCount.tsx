import { charCount } from "@/lib/validation";

/**
 * Loop 158: every capped field shows its limit BEFORE submit.
 * Fields deliberately have no maxLength (Loop 146: it counts UTF-16
 * units and would silently cut pasted text / miscount emoji), so
 * this counter is the visible guard: amber near the limit, red
 * with a plain "too long" note past it. Counts grapheme clusters
 * on the trimmed value, matching server validation.
 */
export default function CharCount({
  value, max, min, raw = false,
}: {
  value: string; max: number; min?: number; raw?: boolean;
}) {
  const n = raw ? value.trim().length : charCount(value.trim());
  const over = n > max;
  const near = !over && n >= Math.ceil(max * 0.9);
  return (
    <p
      className={`mt-1 text-right text-xs ${
        over ? "font-bold text-red-700"
          : near ? "font-bold text-amber-700" : "text-muted"}`}
      {...(over ? { role: "alert" as const } : {})}
    >
      {n.toLocaleString("en-US")} / {max.toLocaleString("en-US")} characters
      {min ? ` (minimum ${min})` : ""}
      {over ? " — too long, please shorten it" : ""}
    </p>
  );
}
