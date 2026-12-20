import type { ReactNode } from "react";

/**
 * Loop 135: user-written text (campaign story, campaign update,
 * supporter message) is plain text, but a link inside it should still
 * be clickable — visitors on a phone cannot easily copy a long URL.
 * Only http(s)://, www. and email addresses become links; anything
 * else (javascript:, data:, bare words) stays plain text. React
 * escapes every text part, so no markup in the text can run.
 */
const TOKEN =
  /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** Sentence punctuation after a link is not part of the link. */
function trimTrailing(token: string): [string, string] {
  let end = token.length;
  while (end > 0 && ".,;:!?".includes(token[end - 1])) end -= 1;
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
  return [token.slice(0, end), token.slice(end)];
}

export default function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    const [link, trailing] = trimTrailing(match[0]);
    if (!link) continue;
    if (start > last) parts.push(text.slice(last, start));
    const isEmail = !link.includes("://") && !link.startsWith("www.");
    const href = isEmail
      ? `mailto:${link}`
      : link.startsWith("www.")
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
