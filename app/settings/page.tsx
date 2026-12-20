"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import CharCount from "@/components/CharCount";
import PasswordInput from "@/components/PasswordInput";
import { api, fetchMe, notifyAuthChanged } from "@/lib/client/api";
import type { Profile } from "@/lib/types";

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mode, setMode] = useState("unconfigured");
  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const me = await fetchMe();
    if (!me.profile) { router.replace("/login?next=/settings"); return; }
    setProfile(me.profile);
    setMode(me.mode);
    setName(me.profile.name);
  }, [router]);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [load]);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy("name"); setError(""); setNotice("");
    try {
      const res = await api<{ profile: Profile; message: string }>("/api/settings", {
        method: "PATCH", body: JSON.stringify({ name }),
      });
      setProfile(res.profile);
      setNotice(res.message);
      notifyAuthChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(""); }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy("password"); setError(""); setNotice("");
    try {
      const res = await api<{ message: string }>("/api/settings/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      setNotice(res.message);
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(""); }
  }

  async function saveEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy("email"); setError(""); setNotice("");
    try {
      const res = await api<{ profile: Profile; message: string }>(
        "/api/settings/email", {
          method: "POST",
          body: JSON.stringify({ email: newEmail, currentPassword: emailPassword }),
        });
      setProfile(res.profile);
      setNotice(res.message);
      setNewEmail(""); setEmailPassword("");
      notifyAuthChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(""); }
  }

  async function downloadData() {
    setBusy("export"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/me/export", { cache: "no-store" });
      if (!res.ok) throw new Error("Download failed. Please try again.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "hopevia-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      setNotice("Your data file has been downloaded.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(""); }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!window.confirm(
      "Delete your account for good? Your name, messages, campaign " +
      "stories and updates are removed, " +
      "draft campaigns deleted and other campaigns archived. " +
      "This cannot be undone.")) return;
    setBusy("delete"); setError(""); setNotice("");
    try {
      await api<{ message: string }>("/api/me/delete", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: deletePassword, confirm: deleteConfirm,
        }),
      });
      notifyAuthChanged();
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy("");
    }
  }

  if (error && !profile)
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold text-heading">Settings</h1>
        <p role="alert" className="mt-5 rounded-2xl bg-red-50 px-6 py-8 font-medium text-red-700">{error}</p>
        <Link href="/login?next=/settings" className="mt-5 inline-flex min-h-11 items-center font-bold text-teal-dark">
          Sign in →
        </Link>
      </div>
    );
  if (!profile)
    return <p role="status" className="px-4 py-16 text-center text-muted">Loading settings…</p>;

  const inputCls =
    "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 text-base outline-none focus:border-teal-brand";

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-3xl font-bold text-heading">Settings</h1>
      <p className="mt-2 text-muted">
        Your profile and password. Role and verified status are managed by
        an admin.
      </p>
      {/* UIR16: settings is one long page (Patreon/Ko-fi use tabs);
          on-this-page anchors give the same jump-to-section path. */}
      <nav className="mt-5 flex flex-wrap gap-2" aria-label="On this page">
        {[
          ["#profile", "Profile"], ["#email", "Email"],
          ["#password", "Password"], ["#your-data", "Your data"],
          ["#delete-account", "Delete account"],
        ].map(([href, label]) => (
          <a key={href} href={href}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 py-2 text-sm font-bold text-heading">
            {label}
          </a>
        ))}
      </nav>
      {mode === "demo" && (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          Demo mode: this is a local demo account. Name and password changes
          work here, but demo data resets when the server restarts.
        </p>
      )}
      {notice && (
        <p role="status" className="mt-5 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-dark">{notice}</p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">{error}</p>
      )}

      <section className="mt-6 scroll-mt-24 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        id="profile" aria-label="Profile">
        <h2 className="text-xl font-bold text-heading">Profile</h2>
        <dl className="mt-3 space-y-1 text-sm text-muted">
          <div className="flex flex-wrap gap-2">
            <dt className="font-bold text-heading">Email</dt>
            <dd className="break-all">{profile.email}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="font-bold text-heading">Role</dt>
            <dd>{profile.role === "admin" ? "Admin" : "User"}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="font-bold text-heading">Creator</dt>
            <dd>{profile.isVerified ? "✓ Verified creator" : "Not verified yet"}</dd>
          </div>
        </dl>
        <form onSubmit={saveName} className="mt-5">
          <label className="block text-sm font-bold text-heading" htmlFor="settings-name">
            Display name
          </label>
          <input id="settings-name" name="name" dir="auto" required value={name}
            onChange={(e) => setName(e.target.value)} className={inputCls}
            autoComplete="name" />
          <CharCount value={name} max={80} />
          <p className="mt-1.5 text-sm text-muted">
            Shown on your campaigns and contributions. If you change it, past contributions that used your old name update too; a different name you typed for one contribution stays as typed.
          </p>
          <button type="submit" disabled={busy === "name" || name.trim() === profile.name}
            className="mt-4 rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
            Save name
          </button>
        </form>
      </section>

      <section className="mt-6 scroll-mt-24 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        id="email" aria-label="Email">
        <h2 className="text-xl font-bold text-heading">Change email</h2>
        <p className="mt-1 text-sm text-muted">
          {mode === "demo"
            ? "Demo account email — changed in the local demo store only."
            : "A confirmation link is sent to the new email. Your sign-in email changes only after you open that link."}
          {" "}Your current password is required.
        </p>
        <form onSubmit={saveEmail} className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="new-email">
              New email
            </label>
            <input id="new-email" required name="email" type="email" value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)} className={inputCls}
              autoComplete="email" placeholder="you@example.com" />
          </div>
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="email-current-password">
              Current password
            </label>
            <PasswordInput id="email-current-password" required name="current-password"
              value={emailPassword}
              onChange={setEmailPassword}
              autoComplete="current-password" />
          </div>
          <button type="submit" disabled={busy === "email"}
            className="rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
            Change email
          </button>
        </form>
      </section>

      <section className="mt-6 scroll-mt-24 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        id="password" aria-label="Password">
        <h2 className="text-xl font-bold text-heading">Change password</h2>
        <p className="mt-1 text-sm text-muted">
          {mode === "demo"
            ? "Demo account password — changed in the local demo store only."
            : "Your password is stored by Supabase Auth (bcrypt). Enter your current password to confirm."}
        </p>
        <form onSubmit={savePassword} className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="current-password">
              Current password
            </label>
            <PasswordInput id="current-password" required name="current-password" value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password" />
          </div>
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="new-password">
              New password (8–72 characters)
            </label>
            <PasswordInput id="new-password" required name="new-password" value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password" />
          </div>
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="confirm-password">
              Confirm new password
            </label>
            <PasswordInput id="confirm-password" required name="confirm-password" value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password" />
          </div>
          <button type="submit" disabled={busy === "password"}
            className="rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
            Change password
          </button>
        </form>
      </section>

      <section className="mt-6 scroll-mt-24 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
        id="your-data" aria-label="Your data">
        <h2 className="text-xl font-bold text-heading">Your data</h2>
        <p className="mt-1 text-sm text-muted">
          Download everything stored about you — profile, campaigns,
          campaign updates, contributions, reports you filed and
          notifications — as one JSON file. See the{" "}
          <Link href="/privacy" className="font-bold text-teal-dark">Privacy page</Link>{" "}
          for what is stored and what other people can see.
        </p>
        <button type="button" onClick={downloadData} disabled={busy === "export"}
          className="mt-4 rounded-full bg-teal-brand px-6 py-3 font-bold text-white hover:bg-teal-dark disabled:opacity-60">
          Download my data
        </button>
      </section>

      <section className="mt-6 scroll-mt-24 rounded-2xl border border-red-200 bg-card p-5 shadow-sm sm:p-6"
        id="delete-account" aria-label="Delete account">
        <h2 className="text-xl font-bold text-red-700">Delete my account</h2>
        <p className="mt-1 text-sm text-muted">
          This cannot be undone. Your name becomes &ldquo;Deleted
          user&rdquo;, your supporter messages, campaign stories and
          campaign updates are removed, draft campaigns are deleted
          and your other campaigns are archived (supporters keep
          their contribution records and totals).
          Enter your password and type DELETE to confirm.
        </p>
        <form onSubmit={deleteAccount} className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="delete-password">
              Current password
            </label>
            <PasswordInput id="delete-password" required name="delete-password"
              value={deletePassword} onChange={setDeletePassword}
              autoComplete="current-password" />
          </div>
          <div>
            <label className="block text-sm font-bold text-heading" htmlFor="delete-confirm">
              Type DELETE to confirm
            </label>
            <input id="delete-confirm" required name="delete-confirm" type="text"
              value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)}
              className={inputCls} autoComplete="off" placeholder="DELETE" />
          </div>
          <button type="submit"
            disabled={busy === "delete" || deleteConfirm !== "DELETE"}
            className="rounded-full bg-red-600 px-6 py-3 font-bold text-white hover:bg-red-700 disabled:opacity-60">
            Delete my account
          </button>
        </form>
      </section>

      <p className="mt-6 flex flex-wrap gap-4 text-sm font-bold text-teal-dark">
        <Link href="/dashboard" className="inline-flex min-h-11 items-center">Dashboard</Link>
        <Link href="/my-campaigns" className="inline-flex min-h-11 items-center">My campaigns</Link>
        <Link href="/my-contributions" className="inline-flex min-h-11 items-center">My Contributions</Link>
        {profile.role === "admin" && <Link href="/admin" className="inline-flex min-h-11 items-center">Admin</Link>}
      </p>
    </div>
  );
}
