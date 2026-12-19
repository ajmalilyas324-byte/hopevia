import type { Metadata } from "next";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import MobileNav from "@/components/MobileNav";
import "./globals.css";

const siteTitle = "Hopevia — Small help. Big change.";
const siteDescription =
  "Hopevia is a crowdfunding platform for education, health and community campaigns. Demo project: contributions are simulated, no real money moves.";
export const metadata: Metadata = {
  title: siteTitle,
  description: siteDescription,
  // Share preview (Loop 59): og/twitter tags so a shared live-demo link
  // shows a proper title/description card instead of a bare URL.
  openGraph: {
    title: siteTitle, description: siteDescription,
    siteName: "Hopevia", type: "website",
  },
  twitter: { card: "summary", title: siteTitle, description: siteDescription },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <Header />
        <main className="pb-20 md:pb-0">{children}</main>
        <Footer />
        <MobileNav />
      </body>
    </html>
  );
}
