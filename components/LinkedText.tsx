import type { ReactNode } from "react";

/**
 * Loop 135: user-written text (campaign story, campaign update,
 * supporter message) is plain text, but a link inside it should still
 * be clickable — visitors on a phone cannot easily copy a long URL.
 * Only http(s)://, www. and email addresses become links; anything
 * else (javascript:, data:, bare words) stays plain text. React
 * escapes every text part, so no markup in the text can run.
 */
// Loop 212: the i flag matters — phones auto-capitalise, so "Www."
// and "Http://" must link too. The visible text stays as written.
const TOKEN =
  /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi;

/**
 * Sentence punctuation after a link is not part of the link. A
 * non-ASCII word stuck straight onto the end (Urdu written with no
 * space after the link) is not part of it either — cutting it keeps
 * the href openable; a unicode character inside the path stays.
 */
function trimTrailing(token: string): [string, string] {
  let end = token.length;
  // Repeat: cutting a bracket can expose punctuation or a stuck-on
  // word behind it, and the other way round.
  for (;;) {
    const before = end;
    while (
      end > 0 &&
      (".,;:!?".includes(token[end - 1]) || token.charCodeAt(end - 1) > 127)
    )
      end -= 1;
    // Drop a closing bracket the link itself never opened, e.g.
    // "(see https://example.com/report)".
    for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
      while (
        end > 0 &&
        token[end - 1] === close &&
        token.slice(0, end).split(close).length >
          token.slice(0, end).split(open).length
      ) {
        end -= 1;
      }
    }
    if (end === before) break;
  }
  return [token.slice(0, end), token.slice(end)];
}

/**
 * Loop 212: an unfinished link ("https://." or "www.,") must stay
 * plain text, not become a blue word that opens nothing. The host
 * needs a dot with real labels on both sides (localhost excepted).
 */
function hasRealHost(link: string): boolean {
  const lower = link.toLowerCase();
  // For the www. shorthand the dot must come after "www." itself,
  // so "www.example" (no dot left) stays plain text too.
  const rest = lower.includes("://")
    ? lower.slice(lower.indexOf("://") + 3)
    : lower.slice("www.".length);
  const host = rest.split(/[/?#]/)[0].split("@").pop()!.split(":")[0];
  if (host === "localhost") return true;
  const labels = host.split(".");
  return (
    labels.length >= 2 &&
    labels.every((label) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label)) &&
    /^[a-z]{2,}$/.test(labels[labels.length - 1])
  );
}

export default function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    const [link, trailing] = trimTrailing(match[0]);
    // "@" decides email: a trimmed-down "www" must not become one.
    const isEmail = link.includes("@") && !link.includes("://");
    // No real host: leave the whole token as plain text (last stays
    // put, so the text is copied through unchanged).
    if (!link || (!isEmail && !hasRealHost(link))) continue;
    if (start > last) parts.push(text.slice(last, start));
    const href = isEmail
      ? `mailto:${link}`
      : link.toLowerCase().startsWith("www.")
        ? `https://${link}`
        : link;
    parts.push(
      <a
        key={key++}
        href={href}
        {...(isEmail
          ? {}
          : { target: "_blank", rel: "noopener noreferrer nofollow ugc" })}
        className="font-medium text-teal-dark underline decoration-teal-brand/50 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-teal-brand"
      >
        {link}
      </a>,
    );
    if (trailing) parts.push(trailing);
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
