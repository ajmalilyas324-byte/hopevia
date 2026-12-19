"use client";
import { useState } from "react";

/**
 * Share polish (Week 3): native share sheet where available, otherwise
 * copy-to-clipboard with a textarea fallback for older browsers, and a
 * clear copied / failed state. The shared text always carries the demo
 * label so a shared link never implies real money.
 */
export default function ShareButton({ title }: { title: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function share() {
    const url = window.location.href;
    const text = `${title} — support this campaign on Hopevia. Demo contribution — no real money.`;
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); return; }
      catch { /* user cancelled or share failed: fall through to copy */ }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2500);
  }
  return (
    <div>
      <button type="button" onClick={share}
        className="w-full rounded-2xl border-2 border-line bg-card py-3.5 font-bold text-heading hover:border-teal-brand">
        {state === "copied" ? "Link copied ✓" : "Share campaign"}
      </button>
      {state === "failed" && (
        <p role="status" className="mt-2 text-center text-sm text-red-700">
          Copy failed — please copy the address from your browser bar.
        </p>
      )}
    </div>
  );
}
