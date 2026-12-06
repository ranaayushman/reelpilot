"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/posts", label: "Schedule" },
  { href: "/accounts", label: "Accounts" },
  { href: "/keys", label: "API keys" },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="flex gap-1" aria-label="Main">
      {links.map((l) => {
        const active = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
