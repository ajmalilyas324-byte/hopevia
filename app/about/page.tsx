import Link from "next/link";
import { getBranding } from "@/lib/server/branding";

// Loop 149: canonical address.
export const metadata = { alternates: { canonical: "/about" } };

// Loop 143: the site name is admin-branding, never hardcoded — a rename
// must show here too, not only in the header/footer.
export default async function AboutPage() {
  const { siteName } = await getBranding();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">About {siteName}</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted">
        {siteName} is an international crowdfunding platform where a creator publishes a
        campaign with a clear goal and deadline, supporters contribute in a few taps, and
        everyone sees live progress. An admin reviews every campaign before it goes live,
        so trust is built into the system rather than added later.
      </p>
      <p className="mt-4 leading-relaxed text-muted">
        The design follows lessons from Kickstarter (locked goal, deadline, urgency),
        GoFundMe (story-first pages, keep-what-you-raise) and Indiegogo (backer
        protection). One account can both contribute to campaigns and create its own.
      </p>
      <p className="mt-4 leading-relaxed text-muted">
        {siteName} is being built by Ajmal Ilyas as a full-stack internship project
        (AarYou Task 01). This demo uses simulated contributions — no real money moves.
      </p>
      {/* UIR7: trust principles as scannable cards (GlobalGiving/
          JustGiving trust pattern) — only claims the system
          actually enforces today, demo payment stated plainly. */}
      <h2 className="mt-10 text-2xl font-bold text-heading">How trust works here</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {[
          { title: "🛡️ Admin review", body: "Every campaign is checked by an admin before it goes live. Rejected campaigns get a clear reason." },
          { title: "✓ Verified creators", body: "Checked organizers carry a Verified badge on every campaign they run." },
          { title: "🚩 Report & refund", body: "Anyone can report a campaign. Admins can archive it and refund contributions in the records." },
        ].map((c) => (
          <section key={c.title} className="rounded-2xl border border-line bg-card p-5">
            <h3 className="font-bold text-heading">{c.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
          </section>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/discover" className="inline-flex min-h-11 items-center rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
          Discover campaigns
        </Link>
        <Link href="/how-it-works" className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-8 py-3.5 font-bold text-heading hover:border-teal-brand">
          How it works
        </Link>
      </div>
    </div>
  );
}
