import { ResetPasswordForm } from "@/components/PasswordRecovery";

// Loop 160: landing page for the emailed Supabase recovery link.
// Must be on the Supabase redirect-URL whitelist (LIVE-CHECKLIST).
export const metadata = { title: "Set a new password", robots: { index: false } };

export default function Page() {
  return <ResetPasswordForm />;
}
