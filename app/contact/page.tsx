import Link from "next/link";
import ContactForm from "@/components/ContactForm";
import { getBranding } from "@/lib/server/branding";

// Loop 162: there was no contact/support route at all, while the
// deactivated-account message said "contact the admin". This page is
// public and the form works without signing in, so a deactivated
// user can still reach the admin. No support email is invented —
// messages go to the admin's notifications inside the site.
export const metadata = {
  title: "Contact",
  alternates: { canonical: "/contact" },
};

export default async function ContactPage() {
  const { siteName } = await getBranding();
  const h2 = "mt-8 text-xl font-bold text-heading";
  const p = "mt-3 leading-relaxed text-muted";
  const link = "font-bold text-teal-dark";
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-heading">Contact {siteName}</h1>
      <p className={p}>
        Need help, or spotted something wrong? Send the {siteName} admin a
        message below. You do not need an account — if your account was
        deactivated and you cannot sign in, this form is how you reach the
        admin; include the email you signed up with so they can find your
        account and reply.
      </p>
      <p className={p}>
        {siteName} is a demo project: contributions are simulated and no
        real money moves, so there are no payments, cards or bank details
        to ask about. A demo contribution you made by mistake can be
        refunded yourself from{" "}
        <Link href="/my-contributions" className={link}>My Contributions</Link>.
      </p>

      {/* UIR15: topic routing cards (GoFundMe/Kickstarter help-centre
          pattern) — most visitors need one of these four routes, not
          the form. Every route named here already exists; no response
          time is promised because none is guaranteed. */}
      <h2 className={h2}>What do you need help with?</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {[
          {
            title: "A campaign looks wrong",
            body: "Open the campaign and use \u201CReport this campaign\u201D on its page \u2014 an admin reviews every report. Reporting from the campaign page is faster than writing here.",
            href: "/discover",
            cta: "Find the campaign",
          },
          {
            title: "Refund a demo contribution",
            body: "Made a demo contribution by mistake? You can refund it yourself \u2014 no need to wait for the admin.",
            href: "/my-contributions",
            cta: "My Contributions",
          },
          {
            title: "Account or password",
            body: "Forgot your password? Reset it from the sign-in page. If your account was deactivated, use the form below and include your sign-up email.",
            href: "/forgot-password",
            cta: "Forgot password",
          },
          {
            title: "How campaigns are reviewed",
            body: `Every ${siteName} campaign is admin-reviewed before it goes live. See the steps, and what \u201Cverified creator\u201D means.`,
            href: "/how-it-works",
            cta: "How it works",
          },
        ].map((c) => (
          <section key={c.title} className="rounded-2xl border border-line bg-card p-5">
            <h3 className="font-bold text-heading">{c.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
            <Link href={c.href} className="mt-3 inline-flex min-h-11 items-center font-bold text-teal-dark">
              {c.cta} &rarr;
            </Link>
          </section>
        ))}
      </div>
      <p className={p}>
        Your data rights:{" "}
        <Link href="/privacy" className={link}>Privacy</Link> and{" "}
        <Link href="/terms" className={link}>Terms</Link>.
      </p>

      <h2 className={h2}>Message the admin</h2>
      <p className={p}>
        Before you write, include what the admin needs to find your case
        first time: the exact email you signed up with, the campaign
        title or link if your message is about one, and what happened.
        Never include a password or payment details — {siteName} will
        never ask for them.
      </p>
      <ContactForm />
    </div>
  );
}
