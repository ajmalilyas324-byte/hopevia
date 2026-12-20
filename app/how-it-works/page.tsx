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
      <Link href="/discover" className="mt-8 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
        Browse campaigns
      </Link>
    </div>
  );
}
