"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";

/**
 * Loop 160: account recovery. Forgot-password + resend-confirmation
 * share one email field and always show the server's generic answer
 * (never whether the account exists). The reset form reads the
 * recovery token Supabase puts in the email link's URL hash, clears
 * the hash from the address bar, and posts it to our own API, which
 * verifies it server-side before changing anything.
 */
const inputCls =
  "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 text-base outline-none focus:border-teal-brand";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function send(kind: "forgot" | "resend") {
    setError(""); setMessage(""); setBusy(kind);
    try {
      const res = await api<{ message: string }>(
        kind === "forgot" ? "/api/auth/forgot" : "/api/auth/resend",
        { method: "POST", body: JSON.stringify({ email }) });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(""); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-center text-3xl font-bold text-heading">
        Forgot your password?
      </h1>
      <p className="mt-2 text-center text-muted">
        Enter your account email and we will send a link to set a new
        password. You can also resend the account confirmation email here.
      </p>
      <form
        onSubmit={(e) => { e.preventDefault(); void send("forgot"); }}
        className="mt-7 space-y-4 rounded-2xl border border-line bg-card p-6 shadow-sm">
        <div>
          <label className="block font-bold text-heading" htmlFor="recovery-email">
            Email
          </label>
          <input id="recovery-email" name="email" className={inputCls} type="email"
            value={email} autoComplete="email" required
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com" />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="rounded-xl bg-teal-50 px-4 py-3 text-sm font-medium text-teal-dark">
            {message}
          </p>
        )}
        <button type="submit" disabled={busy !== ""}
          className="w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60">
          {busy === "forgot" ? "Please wait…" : "Send password reset link"}
        </button>
        <button type="button" disabled={busy !== ""}
          onClick={() => void send("resend")}
          className="w-full rounded-2xl border border-line bg-card py-3 font-bold text-heading hover:border-teal-brand disabled:opacity-60">
          {busy === "resend" ? "Please wait…" : "Resend confirmation email"}
        </button>
        <p className="text-center text-sm text-muted">
          Remembered it?{" "}
          <Link href="/login" className="font-bold text-teal-dark">Sign in</Link>
        </p>
      </form>
    </div>
  );
}

export function ResetPasswordForm() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Supabase recovery links carry #access_token=…&type=recovery (or
    // #error=…&error_description=… for an expired/used link).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const token = hash.get("access_token") ?? "";
    const type = hash.get("type") ?? "";
    const errorCode = hash.get("error_code") ?? "";
    const error = hash.get("error") ?? "";
    // Never leave the token sitting in the address bar / history.
    window.history.replaceState(null, "", window.location.pathname);
    // Loop 205 Minor 1 (client half): when the link states its type,
    // only a recovery link may set a password here. (The server
    // enforces the same rule on the token itself; this just fails
    // fast and honestly. A missing type is left to the server.)
    if (token && (!type || type === "recovery")) {
      setAccessToken(token);
      return;
    }
    // Loop 205 Minor 2: never render the hash's error_description
    // verbatim — anyone could craft a link on this real domain
    // showing their own phishing text as an official error. Map
    // only known Supabase error codes to our own wording; anything
    // else gets the generic message.
    const knownErrors: Record<string, string> = {
      otp_expired:
        "This reset link has expired or was already used. Please request a new one.",
      access_denied:
        "This reset link is invalid or has expired. Please request a new one.",
    };
    setLinkError(knownErrors[errorCode] ?? knownErrors[error] ??
      "This reset link is invalid or has expired. Please request a new one.");
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMessage(""); setBusy(true);
    try {
      const res = await api<{ message: string }>("/api/auth/reset", {
        method: "POST",
        body: JSON.stringify({ accessToken, password, confirmPassword }),
      });
      setMessage(res.message);
      setAccessToken(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="text-center text-3xl font-bold text-heading">
        Set a new password
      </h1>
      {message ? (
        <div className="mt-7 rounded-2xl border border-line bg-card p-6 text-center shadow-sm">
          <p role="status" className="font-medium text-teal-dark">{message}</p>
          <Link href="/login"
            className="mt-5 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
            Sign in
          </Link>
        </div>
      ) : linkError ? (
        <div className="mt-7 rounded-2xl border border-line bg-card p-6 text-center shadow-sm">
          <p role="alert" className="font-medium text-red-700">{linkError}</p>
          <Link href="/forgot-password"
            className="mt-5 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
            Request a new reset link
          </Link>
        </div>
      ) : (
        <form onSubmit={submit}
          className="mt-7 space-y-4 rounded-2xl border border-line bg-card p-6 shadow-sm">
          <div>
            <label className="block font-bold text-heading" htmlFor="reset-password">
              New password (8–72 characters)
            </label>
            <input id="reset-password" name="password" className={inputCls}
              type="password" value={password} required
              autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8–72 characters" />
          </div>
          <div>
            <label className="block font-bold text-heading" htmlFor="reset-confirm">
              Confirm new password
            </label>
            <input id="reset-confirm" name="confirm-password" className={inputCls}
              type="password" value={confirmPassword} required
              autoComplete="new-password"
              onChange={(e) => setConfirmPassword(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !accessToken}
            className="w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60">
            {busy ? "Please wait…" : "Set new password"}
          </button>
          <p className="text-center text-sm text-muted">
            Link expired?{" "}
            <Link href="/forgot-password" className="font-bold text-teal-dark">
              Request a new one
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
