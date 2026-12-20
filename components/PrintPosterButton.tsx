"use client";

// UI round 10: offline share (JustGiving QR/poster pattern) —
// print this poster for a noticeboard, shop window or event.
export default function PrintPosterButton() {
  return (
    <button type="button" onClick={() => window.print()}
      className="min-h-11 rounded-full bg-teal-brand px-6 font-bold text-white hover:bg-teal-dark print:hidden">
      Print this poster
    </button>
  );
}
