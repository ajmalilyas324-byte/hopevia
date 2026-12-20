"use client";
import { useState } from "react";

/**
 * Loop 213: every password field gets a show/hide eye button and a
 * Caps Lock warning. A long password typed blind on a phone fails
 * with only "Email or password is incorrect" — the user cannot see
 * a wrong character, a stray space, or Caps Lock. One shared
 * component so login, signup, settings and reset all behave alike.
 */
export default function PasswordInput({
  id,
  name,
  value,
  onChange,
  autoComplete,
  placeholder,
  required,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  placeholder?: string;
  required?: boolean;
}) {
  const [show, setShow] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  function checkCaps(e: React.KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === "function")
      setCapsLock(e.getModifierState("CapsLock"));
  }

  return (
    <div>
      <div className="relative">
        <input
          id={id}
          name={name}
          className="mt-1.5 w-full rounded-xl border border-line bg-page py-3 pl-4 pr-14 text-base outline-none focus:border-teal-brand"
          type={show ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={checkCaps}
          onKeyUp={checkCaps}
          onBlur={() => setCapsLock(false)}
        />
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          onClick={() => setShow((s) => !s)}
          className="absolute right-1 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:text-teal-dark focus-visible:outline-2 focus-visible:outline-teal-brand"
        >
          {show ? (
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
              <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
              <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
              <line x1="2" x2="22" y1="2" y2="22" />
            </svg>
          ) : (
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
      {capsLock && (
        <p role="status" className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
          Caps Lock is on.
        </p>
      )}
    </div>
  );
}
