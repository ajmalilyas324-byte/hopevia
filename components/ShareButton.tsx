"use client";
import { useEffect, useState } from "react";

/**
 * Share polish (Week 3): native share sheet where available, otherwise
 * copy-to-clipboard with a textarea fallback for older browsers, and a
 * clear copied / failed state. The shared text always carries the demo
 * label so a shared link never implies real money.
 */
export default function ShareButton({ title, siteName }: { title: string; siteName: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function share() {
    const url = window.location.href;
    const text = `${title} — support this campaign on ${siteName}. Demo contribution — no real money.`;
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); return; }
      catch (e) {
        // User cancelled the share sheet: respect that, do not silently
        // overwrite their clipboard (Loop118). Only a real share failure
        // falls through to copy.
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    try {
      // Copy carries the demo label too, not just the bare URL (Loop118).
      const copyText = `${text}\n${url}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = copyText;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        try {
          ta.select();
          if (!document.execCommand("copy")) throw new Error("copy failed");
        } finally {
          document.body.removeChild(ta);
        }
      }
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2500);
  }
  // Direct share links (UI round 2, GoFundMe share-step pattern).
  // Built after mount so SSR markup stays stable; text keeps demo label.
  const [links, setLinks] = useState<{ wa: string; x: string; fb: string } | null>(null);
  useEffect(() => {
    const url = window.location.href;
    const text = `${title} — support this campaign on ${siteName}. Demo contribution — no real money.`;
    setLinks({
      wa: `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`,
      x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      fb: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    });
  }, [title, siteName]);
  return (
    <div className="print:hidden">
      <button type="button" onClick={share}
        className="w-full rounded-2xl border-2 border-line bg-card py-3.5 font-bold text-heading hover:border-teal-brand">
        {state === "copied" ? "Link copied ✓" : "Share campaign"}
      </button>
      {state === "copied" && (
        <p role="status" className="sr-only">Link copied</p>
      )}
      {links && (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {([["WhatsApp", links.wa], ["X", links.x], ["Facebook", links.fb]] as const).map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noopener noreferrer"
              aria-label={`Share on ${label}`}
              className="flex min-h-11 items-center justify-center rounded-2xl border border-line bg-card px-2 text-sm font-bold text-heading hover:border-teal-brand">
              {label}
            </a>
          ))}
        </div>
      )}
      {/* UI round 10: offline sharing (JustGiving QR/poster pattern,
          print version) — print styles already produce a clean
          summary with the full URL; make it discoverable. */}
      <button type="button" onClick={() => window.print()}
        className="mt-2 flex min-h-11 w-full items-center justify-center rounded-2xl border border-line bg-card px-2 text-sm font-bold text-heading hover:border-teal-brand">
        Print poster (offline sharing)
      </button>
      {state === "failed" && (
        <p role="status" className="mt-2 text-center text-sm text-red-700">
          Copy failed — please copy the address from your browser bar.
        </p>
      )}
    </div>
  );
}
