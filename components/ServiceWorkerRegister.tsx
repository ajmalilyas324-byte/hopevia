"use client";
import { useEffect } from "react";

/** Loop 128: registers the offline-fallback service worker (production
 *  only). The worker is network-first and caches only the
 *  self-contained /offline.html, so it
 *  can never serve stale pages or demo data. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => null);
  }, []);
  return null;
}
