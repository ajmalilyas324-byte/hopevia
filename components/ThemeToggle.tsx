"use client";
import { useEffect, useState } from "react";

const KEY = "hopevia-theme";

/** Appearance: one tap flips light <-> dark.
 *  First visit follows the phone (system); after the first tap the
 *  explicit choice is saved on this device. The layout inline script
 *  applies the saved/system choice before paint (no flash). */
export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const saved = window.localStorage.getItem(KEY);
      if (saved !== "light" && saved !== "dark") {
        document.documentElement.classList.toggle("dark", mq.matches);
        setDark(mq.matches);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  function flip() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem(KEY, next ? "dark" : "light");
  }
  return (
    <button type="button" onClick={flip}
      aria-label={dark ? "Dark appearance. Tap for light." : "Light appearance. Tap for dark."}
      title={dark ? "Tap for light appearance" : "Tap for dark appearance"}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-semibold text-heading">
      {dark ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
      <span className="hidden sm:inline">{dark ? "Light" : "Dark"}</span>
    </button>
  );
}
