"use client";
import { useEffect, useState } from "react";
import CharCount from "@/components/CharCount";
import { api, fetchMe } from "@/lib/client/api";
import type { Profile } from "@/lib/types";

/**
 * Loop 162: contact form that works WITHOUT an account — a
 * deactivated user cannot sign in, so this is their way to reach
 * the admin. Signed-in senders are identified from their profile
 * (name/email fields hidden); guests give a name + reply email.
 */
export default function ContactForm() {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [result, setResult] = useState("");

  useEffect(() => {
    fetchMe().then((me) => setProfile(me.profile)).catch(() => setProfile(null));
  }, []);

  async function submit() {
    setState("working"); setResult("");
    try {
      const res = await api<{ message: string }>("/api/contact", {
        method: "POST",
        body: JSON.stringify(
          profile ? { message } : { name, email, message }),
      });
      setState("done");
      setResult(res.message);
      setMessage("");
    } catch (e) {
      setState("error");
      setResult(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
  }

  if (profile === undefined)
    return <p role="status" className="mt-6 text-muted">Loading…</p>;
  if (state === "done")
    return (
      <p role="status" className="mt-6 rounded-2xl bg-teal-50 px-5 py-4 font-medium text-teal-dark">
        {result}
      </p>
    );

  const inputClass =
    "mt-1.5 w-full rounded-xl border border-line bg-page px-4 py-3 outline-none focus:border-teal-brand";
  return (
    <form className="mt-6 rounded-2xl border border-line bg-card p-6 shadow-sm"
      onSubmit={(e) => { e.preventDefault(); if (state !== "working") void submit(); }}>
      {profile ? (
        <p className="text-sm text-muted">
          Sending as <span className="font-semibold text-heading">{profile.name}</span>
          {" "}({profile.email}). The admin reply goes to this email.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-sm font-semibold text-heading" htmlFor="contact-name">
              Your name
            </label>
            <input id="contact-name" value={name} autoComplete="name"
              onChange={(e) => setName(e.target.value)} className={inputClass} />
            <CharCount value={name} max={80} min={2} />
          </div>
          <div>
            <label className="text-sm font-semibold text-heading" htmlFor="contact-email">
              Your email (for the reply)
            </label>
            <input id="contact-email" type="email" value={email} autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </div>
        </div>
      )}
      <div className="mt-4">
        <label className="text-sm font-semibold text-heading" htmlFor="contact-message">
          Message
        </label>
        <textarea id="contact-message" value={message} rows={5}
          onChange={(e) => setMessage(e.target.value)} className={inputClass}
          placeholder="How can the admin help?" />
        <CharCount value={message} max={1000} min={10} />
      </div>
      {state === "error" && (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 font-medium text-red-700">
          {result}
        </p>
      )}
      <button type="submit" disabled={state === "working"}
        className="mt-5 w-full rounded-2xl bg-teal-brand py-4 text-lg font-bold text-white hover:bg-teal-dark disabled:opacity-60 sm:w-auto sm:px-10">
        {state === "working" ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
