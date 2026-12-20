"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import CharCount from "@/components/CharCount";
import PasswordInput from "@/components/PasswordInput";
import { api, fetchMe, notifyAuthChanged, type Mode } from "@/lib/client/api";
import { safeNextPath } from "@/lib/safe-next";
import type { Profile } from "@/lib/types";

const inputCls =
  "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 text-base outline-none focus:border-teal-brand";

function AuthFormInner({ kind, siteName }: { kind: "login" | "signup"; siteName: string }) {
  const router = useRouter();
  const params = useSearchParams();
  // Loop 131: backslash/tab tricks must not turn next into an
  // off-site redirect after a real login (see lib/safe-next.ts).
  const next = safeNextPath(params.get("next"));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetchMe().then((me) => {
      setMode(me.mode);
      // Loop 127: already signed in — no login/signup form on top of a
      // logged-in header; go where the user was headed.
      if (me.profile) router.replace(next);
    }).catch(() => null);
    // next is derived from the URL once; router is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await api<{ profile: Profile | null; message: string }>(
        kind === "signup" ? "/api/auth/signup" : "/api/auth/login",
        { method: "POST", body: JSON.stringify({ name, email, password }) });
      if (!result.profile) { setMessage(result.message); setBusy(false); return; }
      notifyAuthChanged();
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-center text-3xl font-bold text-heading">
        {kind === "signup" ? "Create your account" : "Welcome back"}
      </h1>
      <p className="mt-2 text-center text-muted">
        One account can both contribute and create campaigns.
      </p>
      <form onSubmit={submit}
        className="mt-7 space-y-4 rounded-2xl border border-line bg-card p-6 shadow-sm">
        {kind === "signup" && (
          <div>
            <label className="block font-bold text-heading" htmlFor="auth-name">Your name</label>
            <input id="auth-name" name="name" dir="auto" className={inputCls} value={name} autoComplete="name"
              onChange={(e) => setName(e.target.value)} placeholder="e.g. Alex Morgan" required />
            <CharCount value={name} max={80} />
          </div>
        )}
        <div>
          <label className="block font-bold text-heading" htmlFor="auth-email">Email</label>
          <input id="auth-email" name="email" className={inputCls} type="email" value={email}
            autoComplete="email" onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com" required />
        </div>
        <div>
          <label className="block font-bold text-heading" htmlFor="auth-password">Password</label>
          <PasswordInput id="auth-password" name="password" value={password}
            autoComplete={kind === "signup" ? "new-password" : "current-password"}
            onChange={setPassword}
            placeholder={kind === "signup" ? "8–72 characters" : "Your password"} required />
          {/* UIR16: rule as visible text, not placeholder-only
              (placeholder disappears while typing). */}
          {kind === "signup" && (
            <p className="mt-1.5 text-sm text-muted">
              Use 8–72 characters. You will use this password to sign in
              and to confirm sensitive changes in Settings.
            </p>
          )}
        </div>
        {kind === "login" && (
          <p className="text-right text-sm">
            <Link href="/forgot-password" className="font-bold text-teal-dark">
              Forgot password?
            </Link>
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>
        )}
        {message && (
          <p role="status" className="rounded-xl bg-teal-50 px-4 py-3 text-sm font-medium text-teal-dark">{message}</p>
        )}
        <button type="submit" disabled={busy || mode === "unconfigured"}
          className="w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60">
          {busy ? "Please wait…" : kind === "signup" ? "Create account" : "Sign in"}
        </button>
        {/* UIR16: what the account is for + the rules, before the
            account exists (onboarding trust, no hidden terms). */}
        {kind === "signup" && (
          <p className="text-center text-sm text-muted">
            With one account you can contribute (demo — no real money),
            start a campaign, and track your giving. By creating an
            account you agree to the{" "}
            <Link href="/terms" className="font-bold text-teal-dark">Terms</Link>{" "}
            and{" "}
            <Link href="/privacy" className="font-bold text-teal-dark">Privacy page</Link>.
          </p>
        )}
        <p className="text-center text-sm text-muted">
          {kind === "signup" ? (
            <>Already have an account?{" "}
              <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-bold text-teal-dark">Sign in</Link></>
          ) : (
            <>New to {siteName}?{" "}
              <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-bold text-teal-dark">Create account</Link></>
          )}
        </p>
      </form>

      {mode === "demo" && (
        <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
          aria-label="Demo accounts">
          <h2 className="font-bold">Demo mode accounts</h2>
          <p className="mt-1">
            Supabase is not configured yet, so these local demo accounts are
            available (demo-only passwords, data resets on server restart):
          </p>
          <ul className="mt-2 space-y-1 font-mono text-[13px]">
            <li>user@hopevia.demo / demo1234</li>
            <li>admin@hopevia.demo / admin1234</li>
          </ul>
          <p className="mt-2">Or create a new demo account above.</p>
        </section>
      )}
      {mode === "unconfigured" && (
        <section className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900"
          aria-label="Not configured">
          <h2 className="font-bold">{siteName} is not configured yet</h2>
          <p className="mt-1">
            Sign-in is disabled until the Supabase env vars are set, or
            DEMO_MODE=true is set for a deliberate demo deployment. Demo
            accounts are never enabled automatically.
          </p>
        </section>
      )}
    </div>
  );
}

export default function AuthForm({ kind, siteName }: { kind: "login" | "signup"; siteName: string }) {
  return (
    <Suspense fallback={<p role="status" className="px-4 py-16 text-center text-muted">Loading…</p>}>
      <AuthFormInner kind={kind} siteName={siteName} />
    </Suspense>
  );
}
