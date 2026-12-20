import AuthForm from "@/components/AuthForm";
import { getBranding } from "@/lib/server/branding";

// Loop 143: "New to <site>" follows the admin branding name.
export default async function Page() {
  const { siteName } = await getBranding();
  return <AuthForm kind="signup" siteName={siteName} />;
}
