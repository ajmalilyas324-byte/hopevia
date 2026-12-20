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

      <h2 className={h2}>Quick answers first</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-muted">
        <li>
          A campaign looks wrong or misleading? Open the campaign and use
          &ldquo;Report this campaign&rdquo; — an admin reviews every report.
        </li>
        <li>
          Forgot your password? Use{" "}
          <Link href="/forgot-password" className={link}>Forgot password</Link>{" "}
          on the sign-in page.
        </li>
        <li>
          How {siteName} works, step by step:{" "}
          <Link href="/how-it-works" className={link}>How it works</Link>.
          Your data rights:{" "}
          <Link href="/privacy" className={link}>Privacy</Link> and{" "}
          <Link href="/terms" className={link}>Terms</Link>.
        </li>
      </ul>

      <h2 className={h2}>Message the admin</h2>
      <ContactForm />
    </div>
  );
}
