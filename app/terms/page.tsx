import Link from "next/link";
import { getBranding } from "@/lib/server/branding";

// Loop 161: plain-language terms, including the demo-payment rule and
// the account-deletion behaviour described on the Privacy page.
export const metadata = {
  title: "Terms",
  alternates: { canonical: "/terms" },
};

export default async function TermsPage() {
  const { siteName } = await getBranding();
  const h2 = "mt-8 scroll-mt-24 text-xl font-bold text-heading";
  const p = "mt-3 leading-relaxed text-muted";
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">Terms — {siteName}</h1>
      <p className={p}>
        {siteName} is a demonstration crowdfunding platform. By creating
        an account or a campaign you agree to the simple rules below.
      </p>

      {/* UIR15: on-this-page anchors (same pattern as Privacy). */}
      <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-2">
        {[
          ["#demo-contributions", "Demo contributions"],
          ["#campaigns", "Campaigns"],
          ["#accounts", "Accounts"],
          ["#no-guarantee", "No guarantee"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm font-bold text-heading hover:border-teal-brand">
            {label}
          </a>
        ))}
      </nav>

      <h2 id="demo-contributions" className={h2}>Demo contributions — no real money</h2>
      <p className={p}>
        Every contribution on {siteName} is simulated. No payment is
        taken, no card is charged, and no money reaches any campaign
        creator. Campaign totals show demo activity only. Never enter
        real payment details anywhere on this site — it will never ask
        for them.
      </p>

      <h2 id="campaigns" className={h2}>Campaigns</h2>
      <p className={p}>
        You are responsible for what you write in your campaign. An admin
        reviews every campaign before it goes live and may reject or
        archive a campaign that is misleading, unlawful or harmful. Once
        a campaign is approved, its goal, end date and category are
        locked so supporters always see the terms they supported.
        Campaigns that break these rules may be removed and the account
        deactivated.
      </p>

      <h2 id="accounts" className={h2}>Accounts</h2>
      <p className={p}>
        Keep your password to yourself. Use your own name — names that
        impersonate the site team (for example &ldquo;Admin&rdquo; or
        &ldquo;Anonymous&rdquo;) are not allowed. An admin may deactivate
        an account that breaks these terms. You can download your data
        or delete your account at any time from{" "}
        <Link href="/settings" className="font-bold text-teal-dark">Settings</Link>;
        see the{" "}
        <Link href="/privacy" className="font-bold text-teal-dark">Privacy page</Link>{" "}
        for exactly what deletion does.
      </p>

      <h2 id="no-guarantee" className={h2}>No guarantee</h2>
      <p className={p}>
        This demo is provided as-is for learning and evaluation. Campaign
        content belongs to its creators; {siteName} does not verify that
        a campaign&rsquo;s claims are true beyond the admin review above.
      </p>
    </div>
  );
}
