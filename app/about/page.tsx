import Link from "next/link";
export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">About Hopevia</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted">
        Hopevia is an international crowdfunding platform where a creator publishes a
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
        Hopevia is being built by Ajmal Ilyas as a full-stack internship project
        (AarYou Task 01). This demo uses simulated contributions — no real money moves.
      </p>
      <Link href="/discover" className="mt-8 inline-block rounded-full bg-teal-brand px-8 py-3.5 font-bold text-white hover:bg-teal-dark">
        Discover campaigns
      </Link>
    </div>
  );
}
