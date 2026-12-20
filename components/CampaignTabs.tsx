"use client";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * Story / Updates (n) / Supporters (n) tabs for the campaign detail
 * page (UI improvement P5, mockup 03).
 *
 * All three panels stay mounted (switching tabs must not lose the
 * owner's half-written update or a hide-message state) and are only
 * hidden once JavaScript is running — so with JS off, and in print,
 * the story, updates and supporters all still show in full.
 */
const TABS = [
  { id: "story", label: "Story" },
  { id: "updates", label: "Updates" },
  { id: "supporters", label: "Supporters" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function CampaignTabs({
  updatesCountLabel, supportersCount, story, updates, supporters,
}: {
  /** Exact count, or "5+" while older updates are still unloaded. */
  updatesCountLabel: string;
  supportersCount: number;
  story: ReactNode;
  updates: ReactNode;
  supporters: ReactNode;
}) {
  const [active, setActive] = useState<TabId>("story");
  const [ready, setReady] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  useEffect(() => { setReady(true); }, []);

  const counts: Record<TabId, string | null> = {
    story: null,
    updates: updatesCountLabel,
    supporters: supportersCount.toLocaleString("en-US"),
  };
  const panels: Record<TabId, ReactNode> = { story, updates, supporters };

  function onKeyDown(e: KeyboardEvent, index: number) {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActive(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label="Campaign sections"
        className="flex gap-1 border-b border-line print:hidden">
        {TABS.map((tab, i) => {
          const selected = active === tab.id;
          return (
            <button key={tab.id} type="button" role="tab"
              id={`campaign-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`campaign-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              ref={(el) => { tabRefs.current[i] = el; }}
              onClick={() => setActive(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`-mb-px inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand sm:px-4 sm:text-base ${selected
                ? "border-teal-brand text-teal-dark"
                : "border-transparent text-muted hover:text-heading"}`}>
              {tab.label}
              {counts[tab.id] !== null && (
                <span className="font-semibold">({counts[tab.id]})</span>
              )}
            </button>
          );
        })}
      </div>
      {TABS.map((tab) => (
        <div key={tab.id} role="tabpanel"
          id={`campaign-panel-${tab.id}`}
          aria-labelledby={`campaign-tab-${tab.id}`}
          hidden={ready && active !== tab.id}
          className="pt-5 print:block">
          {panels[tab.id]}
        </div>
      ))}
    </div>
  );
}
