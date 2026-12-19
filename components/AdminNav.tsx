import Link from "next/link";

/** Admin section tabs: Approvals / Users / Reports / Branding. */
export default function AdminNav(
  { active }: { active: "approvals" | "users" | "reports" | "branding" },
) {
  const tabs = [
    { key: "approvals", href: "/admin", label: "Approvals" },
    { key: "users", href: "/admin/users", label: "Users" },
    { key: "reports", href: "/admin/reports", label: "Reports" },
    { key: "branding", href: "/admin/branding", label: "Branding" },
  ] as const;
  return (
    <nav className="mt-5 flex flex-wrap gap-2" aria-label="Admin sections">
      {tabs.map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={active === tab.key ? "page" : undefined}
          className={`rounded-full px-5 py-2.5 text-sm font-bold ${
            active === tab.key
              ? "bg-navy text-white"
              : "border-2 border-line bg-card text-heading"}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
