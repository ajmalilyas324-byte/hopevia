import { ForgotPasswordForm } from "@/components/PasswordRecovery";

// Loop 160: forgot-password + resend-confirmation (generic answers).
export const metadata = { title: "Forgot password" };

export default function Page() {
  return <ForgotPasswordForm />;
}
