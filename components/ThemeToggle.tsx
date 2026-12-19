"use client";
import { useEffect, useState } from "react";

type ThemeChoice = "light" | "dark" | "system";
const KEY = "hopevia-theme";
const NEXT: Record<ThemeChoice, ThemeChoice> = {
  light: "dark", dark: "system", system: "light",
};
const LABEL: Record<ThemeChoice, string> = {
  light: "Light", dark: "Dark", system: "System",
};

function apply(choice: ThemeChoice) {
  const dark = choice === "dark" ||
    (choice === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Appearance toggle: Light -> Dark -> System, saved on this device.
 *  The layout inline script applies the saved choice before paint. */
export default function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  useEffect(() => {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "system") {
      setChoice(saved);
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if ((window.localStorage.getItem(KEY) ?? "system") === "system") {
        apply("system");
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  function cycle() {
    const next = NEXT[choice];
    setChoice(next);
    window.localStorage.setItem(KEY, next);
    apply(next);
  }
  return (
    <button type="button" onClick={cycle}
      aria-label={`Appearance: ${LABEL[choice]}. Tap to change.`}
      title={`Appearance: ${LABEL[choice]}`}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-semibold text-heading">
      {choice === "dark" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      ) : choice === "light" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
        </svg>
      )}
      <span className="hidden sm:inline">{LABEL[choice]}</span>
    </button>
  );
}
