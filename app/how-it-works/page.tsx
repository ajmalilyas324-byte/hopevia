import Link from "next/link";
import { getBranding } from "@/lib/server/branding";

// Loop 149: canonical address.
export const metadata = { alternates: { canonical: "/how-it-works" } };

// Loop 143: site name from admin branding, and step 3 says plainly
// that contributing needs a free account (guests get 401 by design).
function steps(siteName: string) {
  return [
  { title: "1. Create a campaign", body: "Tell your story, set a goal in USD and an end date, and add a photo. Save it as a draft or submit it for review." },
  { title: "2. Admin review", body: "An admin checks every campaign before it goes live. Approved campaigns are published; rejected ones come back with a clear reason so you can fix and resubmit." },
  { title: "3. Supporters contribute", body: "Create a free account, then contribute in a few taps and watch progress update within moments: amount raised, percentage, supporters and days left. In this demo, contributions are simulated — no real money moves." },
  { title: "4. Keep what you raise", body: `${siteName} follows the keep-what-you-raise model: even a half-funded goal still helps. When the end date passes, the campaign closes; campaigns that reach their goal are marked Funded.` },
  ];
}
export default async function HowItWorksPage() {
  const { siteName } = await getBranding();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">How {siteName} works</h1>
      <p className="mt-3 text-lg text-muted">
        Small help from many people becomes one big change. Here is the whole journey.
      </p>
      <div className="mt-8 space-y-4">
        {steps(siteName).map((s) => (
          <section key={s.title} className="rounded-2xl border border-line bg-card p-6">
            <h2 className="text-xl font-bold text-heading">{s.title}</h2>
            <p className="mt-2 leading-relaxed text-muted">{s.body}</p>
          </section>
        ))}
      </div>
      <p className="mt-8 rounded-2xl bg-teal-50 px-6 py-5 font-medium text-teal-dark">
        Demo note: this internship build records contributions in the database and updates
        progress within moments, but no real money moves and no card details are ever collected.
        A production version would connect a regulated payment provider such as Stripe.
      </p>
      {/* UIR7: FAQ accordion (GoFundMe/Kickstarter help pattern) —
          native <details>, no JavaScript, answers stay honest
          about the demo payment step. */}
      <h2 className="mt-12 text-2xl font-bold text-heading">Common questions</h2>
      <div className="mt-4 space-y-3">
        {[
          { q: "Does real money move when I contribute?",
            a: "No. This is a demo contribution — no real money, and no card details are ever collected. Your contribution is recorded so progress, supporters and notifications work exactly like the real thing." },
          { q: "Can I contribute anonymously?",
            a: "Yes. Tick the anonymous option when you contribute and the public supporters list shows “Anonymous” instead of your name. Organizers contributing to their own campaign are always labelled “Organizer”." },
          { q: "Can a creator change the goal or end date after going live?",
            a: "No — the goal, end date and category lock at approval, so supporters can trust what they saw. The story and photo can still be improved, and the page shows an “Edited after launch” note." },
          { q: "What does “Verified creator” mean?",
            a: "An admin has checked the creator and marked the account verified. It is shown on their campaigns so supporters can spot checked organizers quickly." },
          { q: "What if a campaign looks wrong or misleading?",
            a: "Use the Report link on the campaign page. An admin reviews reports and can archive the campaign; contributions to a removed campaign can be refunded in the records." },
          { q: "What happens when the end date passes?",
            a: "The campaign closes and stops accepting contributions. If it reached its goal it is marked Funded. Either way the creator keeps what was raised in the records." },
        ].map((f) => (
          <details key={f.q} className="group rounded-2xl border border-line bg-card px-6 py-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-bold text-heading [&::-webkit-details-marker]:hidden">
              {f.q}
              <span aria-hidden="true" className="shrink-0 text-teal-dark transition group-open:rotate-45">＋</span>
            </summary>
            <p className="mt-2 leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/discover" className="inline-flex min-h-11 items-center rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
          Browse campaigns
        </Link>
        <Link href="/create" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-8 py-3.5 font-bold text-heading hover:border-teal-brand">
          Start a campaign
        </Link>
      </div>
    </div>
  );
}
