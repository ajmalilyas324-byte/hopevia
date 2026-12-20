"use client";

// Loop 209: "Try again" reloads the page the user was on instead of
// throwing them back to the home page.
export default function TryAgainButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="min-h-11 rounded-full bg-teal-brand px-6 py-3 font-semibold text-white hover:bg-teal-dark"
    >
      Try again
    </button>
  );
}
