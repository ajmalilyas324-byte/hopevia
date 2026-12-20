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
      <Link href="/discover" className="mt-8 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
        Discover campaigns
      </Link>
    </div>
  );
}
