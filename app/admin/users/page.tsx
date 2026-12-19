"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "@/components/AdminNav";
import { api, fetchMe } from "@/lib/client/api";
import { adminDisplayName } from "@/lib/display-name";
import { formatUSD } from "@/lib/progress";
import type { Profile } from "@/lib/types";

interface AdminUser extends Profile {
  campaigns: number; raised: number; contributed: number;
}
interface UsersResponse { items: AdminUser[]; total: number; mode: string; }

type Action = "deactivate" | "reactivate" | "promote" | "demote" | "verify" | "unverify";
const CONFIRM: Partial<Record<Action, (u: AdminUser) => string>> = {
  deactivate: (u) => `Deactivate ${adminDisplayName(u.name, u.email)}? They will be signed out and cannot sign in until reactivated.`,
  demote: (u) => `Remove admin role from ${adminDisplayName(u.name, u.email)}?`,
  promote: (u) => `Make ${adminDisplayName(u.name, u.email)} an admin? Admins can approve campaigns and manage users.`,
};

export default function AdminUsersPage() {
  const router = useRouter();
  const [data, setData] = useState<UsersResponse | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");

  const load = useCallback(async (q = { search: "", role: "all", status: "all" }) => {
    const meRes = await fetchMe();
    if (!meRes.profile) { router.replace("/login?next=/admin/users"); return; }
    setMe(meRes.profile);
    if (meRes.profile.role !== "admin") {
      setError("Only an admin can open this page. Your account role is “user”.");
      return;
    }
    const params = new URLSearchParams(q);
    setData(await api<UsersResponse>(`/api/admin/users?${params}`));
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function applyFilters(next = { search, role, status }) {
    setError("");
    try { await load(next); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load."); }
  }

  async function act(user: AdminUser, action: Action) {
    const confirmText = CONFIRM[action]?.(user);
    if (confirmText && !window.confirm(confirmText)) return;
    setBusyId(user.id); setError(""); setNotice("");
    try {
      const res = await api<{ message: string }>(`/api/admin/users/${user.id}`, {
        method: "POST", body: JSON.stringify({ action }),
      });
      setNotice(res.message);
      await load({ search, role, status });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally { setBusyId(""); }
  }

  if (error && !data)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Admin users</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/my-campaigns" className="mt-5 inline-block font-bold text-teal-dark">
          ← Back to My campaigns
        </Link>
      </div>
    );
  if (!data)
    return <p className="px-4 py-16 text-center text-muted">Loading users…</p>;

  const activeAdmins = data.items.filter((u) => u.role === "admin" && u.isActive).length;
  const btn = "rounded-full border-2 border-line px-3.5 py-1.5 text-sm font-bold text-heading disabled:opacity-50";

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Admin users</h1>
      <p className="mt-2 text-muted">
        Deactivate or reactivate accounts, change roles, and verify creators.
        You cannot deactivate or demote yourself, and the last active admin
        is always protected.
      </p>
      <AdminNav active="users" />

      <form className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
        <label className="min-w-52 flex-1 text-sm font-bold text-heading">
          Search name or email
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Lena or lena@example.com"
            className="mt-1.5 w-full rounded-xl border border-line bg-card px-4 py-2.5 font-normal outline-none focus:border-teal-brand" />
        </label>
        <label className="text-sm font-bold text-heading">
          Role
          <select value={role} onChange={(e) => { setRole(e.target.value); applyFilters({ search, role: e.target.value, status }); }}
            className="mt-1.5 block rounded-xl border border-line bg-card px-3 py-2.5 font-normal outline-none focus:border-teal-brand">
            <option value="all">All roles</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label className="text-sm font-bold text-heading">
          Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); applyFilters({ search, role, status: e.target.value }); }}
            className="mt-1.5 block rounded-xl border border-line bg-card px-3 py-2.5 font-normal outline-none focus:border-teal-brand">
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
          </select>
        </label>
        <button type="submit"
          className="rounded-full bg-teal-brand px-5 py-2.5 font-bold text-white hover:bg-teal-dark">
          Search
        </button>
      </form>

      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">{notice}</p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      <p className="mt-5 text-sm text-muted">
        Showing {data.items.length} of {data.total} users · {activeAdmins} active
        admin{activeAdmins === 1 ? "" : "s"} in this view
      </p>

      {data.items.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-line bg-card px-6 py-10 text-center text-muted">
          No users match this search. Try a different name, email or filter.
        </p>
      ) : (
        <section className="mt-4 space-y-4" aria-label="Users">
          {data.items.map((u) => {
            const isSelf = me?.id === u.id;
            const isLastAdmin = u.role === "admin" && u.isActive && activeAdmins <= 1;
            const protect = isSelf || isLastAdmin;
            return (
              <article key={u.id}
                className="rounded-2xl border border-line bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words text-lg font-bold text-heading">
                      {adminDisplayName(u.name, u.email)}
                      {isSelf && <span className="text-muted"> (you)</span>}
                    </h2>
                    <p className="break-all text-sm text-muted">
                      {u.email || "Email in Supabase Auth"}
                      <span className="block whitespace-nowrap sm:inline">
                        {" "}· joined{" "}
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString("en-US",
                          { year: "numeric", month: "short", day: "numeric" }) : "—"}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className={`rounded-full px-3 py-1 ${u.role === "admin" ? "bg-navy text-white" : "bg-page text-heading"}`}>
                      {u.role === "admin" ? "Admin" : "User"}
                    </span>
                    <span className={`rounded-full px-3 py-1 ${u.isActive ? "bg-teal-50 text-teal-dark" : "bg-red-50 text-red-700"}`}>
                      {u.isActive ? "Active" : "Deactivated"}
                    </span>
                    {u.isVerified && (
                      <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">
                        ✓ Verified creator
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-sm text-muted">
                  {u.campaigns} campaign{u.campaigns === 1 ? "" : "s"} · raised{" "}
                  {formatUSD(u.raised)} · contributed {formatUSD(u.contributed)} (demo)
                </p>
                {protect && u.role === "admin" && (
                  <p className="mt-2 text-sm text-muted">
                    {isSelf
                      ? "Your own account: demote/deactivate is blocked for safety."
                      : "Last active admin: demote/deactivate is blocked."}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {u.isActive ? (
                    <button type="button" className={btn} disabled={busyId === u.id || protect}
                      title={protect ? "Protected account" : undefined}
                      onClick={() => act(u, "deactivate")}>Deactivate</button>
                  ) : (
                    <button type="button" className={btn} disabled={busyId === u.id}
                      onClick={() => act(u, "reactivate")}>Reactivate</button>
                  )}
                  {u.role === "admin" ? (
                    <button type="button" className={btn} disabled={busyId === u.id || protect}
                      title={protect ? "Protected account" : undefined}
                      onClick={() => act(u, "demote")}>Make user</button>
                  ) : (
                    <button type="button" className={btn} disabled={busyId === u.id || !u.isActive}
                      title={!u.isActive ? "Reactivate first" : undefined}
                      onClick={() => act(u, "promote")}>Make admin</button>
                  )}
                  {u.isVerified ? (
                    <button type="button" className={btn} disabled={busyId === u.id}
                      onClick={() => act(u, "unverify")}>Remove verified</button>
                  ) : (
                    <button type="button" className={btn} disabled={busyId === u.id}
                      onClick={() => act(u, "verify")}>Verify creator</button>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
