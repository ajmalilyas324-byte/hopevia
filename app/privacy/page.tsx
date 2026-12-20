import Link from "next/link";
import { getBranding } from "@/lib/server/branding";

// Loop 161: the site collects a name + email, so what happens to that
// data must be written down where anyone can read it (footer link).
export const metadata = {
  title: "Privacy",
  alternates: { canonical: "/privacy" },
};

export default async function PrivacyPage() {
  const { siteName } = await getBranding();
  const h2 = "mt-8 scroll-mt-24 text-xl font-bold text-heading";
  const p = "mt-3 leading-relaxed text-muted";
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">Privacy — {siteName}</h1>
      <p className={p}>
        {siteName} is a crowdfunding demo built as an internship project.
        Contributions are simulated: no real money moves and no card or
        bank details are ever asked for or stored.
      </p>

      {/* UIR15: on-this-page anchors so a visitor can jump straight
          to download/delete/cookies instead of scanning the page. */}
      <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-2">
        {[
          ["#what-we-store", "What we store"],
          ["#what-others-see", "What others can see"],
          ["#download", "Download your data"],
          ["#delete", "Delete your account"],
          ["#cookies", "Cookies"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-4 text-sm font-bold text-heading hover:border-teal-brand">
            {label}
          </a>
        ))}
      </nav>

      <h2 id="what-we-store" className={h2}>What we store</h2>
      <p className={p}>
        When you create an account we store your display name and email
        address. Your password is stored only as a secure hash by the
        authentication service (Supabase Auth) — nobody here can read it.
        We also store the campaigns you create, the demo contributions you
        make (amount, optional message, and the name you choose to show),
        and notifications about your campaigns and contributions.
      </p>

      <h2 id="what-others-see" className={h2}>What other people can see</h2>
      <p className={p}>
        Your display name and verified-creator label appear on your live
        campaigns. On a campaign you support, the supporter name and
        message you typed are public — unless you tick
        &ldquo;contribute anonymously&rdquo;, in which case your name is
        hidden. Your email address is never shown publicly; only site
        admins can see it, to manage accounts.
      </p>

      <h2 id="download" className={h2}>Download your data</h2>
      <p className={p}>
        Signed in, open{" "}
        <Link href="/settings" className="font-bold text-teal-dark">Settings</Link>{" "}
        and choose &ldquo;Download my data&rdquo; to get a JSON file with
        your profile, campaigns, campaign updates, contributions,
        reports you filed and notifications.
      </p>

      <h2 id="delete" className={h2}>Delete your account</h2>
      <p className={p}>
        In Settings you can delete your account (your password is asked
        again to confirm). Your name is replaced with &ldquo;Deleted
        user&rdquo;, your supporter messages, campaign stories and
        campaign updates are removed, your draft campaigns are
        deleted and your other campaigns are archived so
        they leave the public site. Other people&rsquo;s contributions to
        your campaigns keep their amounts, so campaign totals never change
        under other supporters — but nothing public keeps your name.
        A deleted account cannot be restored; you would sign up again as
        a new account.
      </p>

      <h2 id="cookies" className={h2}>Cookies</h2>
      <p className={p}>
        One cookie keeps you signed in. There are no advertising or
        tracking cookies.
      </p>
    </div>
  );
}
