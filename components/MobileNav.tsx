import Link from "next/link";
const items = [
  { href: "/", label: "Home" },
  { href: "/discover", label: "Discover" },
  { href: "/create", label: "Create" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/my-contributions", label: "Giving" },
];
export default function MobileNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden" aria-label="Mobile">
      <div className="grid grid-cols-5">
        {items.map((item) => (
          <Link key={item.href} href={item.href}
            className="whitespace-nowrap px-0.5 py-3.5 text-center text-[12px] text-muted">
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
