"use client";
import type { Profile } from "../types";

export type Mode = "demo" | "supabase" | "unconfigured";
export interface MeResponse { profile: Profile | null; unread: number; mode: Mode; }

/** Same-origin API call; server errors arrive as clean { error } messages. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    // Loop 128: offline / DNS / dropped connection — never show the
    // browser's raw "Failed to fetch" in any form.
    throw new Error("Connection problem — check your internet and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      typeof body?.error === "string" ? body.error : "Something went wrong. Please try again.");
  return body as T;
}

export const fetchMe = () => api<MeResponse>("/api/me");

/** Tell the header (badge, name, sign-out) to refresh after auth changes. */
export function notifyAuthChanged() {
  window.dispatchEvent(new Event("hopevia-auth-changed"));
  // Loop 127: the storage event fires in OTHER tabs, so a login/logout
  // here refreshes their header too (no stale Dashboard/Sign out).
  try { window.localStorage.setItem("hopevia-auth", String(Date.now())); }
  catch { /* storage blocked: this tab still updates via the event */ }
}

export const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  pending: "Pending review",
  live: "Live",
  funded: "Funded",
  closed: "Closed",
  rejected: "Needs changes",
  archived: "Archived",
};
