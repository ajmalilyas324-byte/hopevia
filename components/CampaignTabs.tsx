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
  // Loop 208 Note 2: deep-linkable tabs — #updates / #supporters in
  // the URL opens that tab (shareable, survives refresh), selecting a
  // tab writes the hash back without a scroll jump (no element carries
  // that bare id, and replaceState never scrolls), and Back/Forward
  // hash changes switch the tab too. Unknown hashes keep Story.
  useEffect(() => {
    setReady(true);
    const fromHash = () => {
      const id = window.location.hash.replace(/^#/, "");
      if (TABS.some((t) => t.id === id)) setActive(id as TabId);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  function select(id: TabId) {
    setActive(id);
    window.history.replaceState(null, "", `#${id}`);
  }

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
    select(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  const tabClass = (selected: boolean) =>
    `-mb-px inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand sm:px-4 sm:text-base ${selected
      ? "border-teal-brand text-teal-dark"
      : "border-transparent text-muted hover:text-heading"}`;

  return (
    <div>
      {/* Loop 211 Minor 1: before JS runs (or with JS off) the tabs
          were dead buttons claiming aria-selected while all three
          panels stood open. Until ready they are plain anchor links
          to the open panels — what shows, works — and nothing claims
          to be "selected". Same classes, so hydration shifts nothing. */}
      {!ready ? (
        <nav aria-label="Campaign sections"
          className="flex gap-1 border-b border-line print:hidden">
          {TABS.map((tab) => (
            <a key={tab.id} id={`campaign-tab-${tab.id}`}
              href={`#campaign-panel-${tab.id}`}
              className={tabClass(false)}>
              {tab.label}
              {counts[tab.id] !== null && (
                <span className="font-semibold">({counts[tab.id]})</span>
              )}
            </a>
          ))}
        </nav>
      ) : (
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
              onClick={() => select(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={tabClass(selected)}>
              {tab.label}
              {counts[tab.id] !== null && (
                <span className="font-semibold">({counts[tab.id]})</span>
              )}
            </button>
          );
        })}
      </div>
      )}
      {TABS.map((tab) => (
        <div key={tab.id} role="tabpanel"
          id={`campaign-panel-${tab.id}`}
          aria-labelledby={`campaign-tab-${tab.id}`}
          tabIndex={0}
          hidden={ready && active !== tab.id}
          className="scroll-mt-24 pt-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-brand print:block">
          {panels[tab.id]}
        </div>
      ))}
    </div>
  );
}
