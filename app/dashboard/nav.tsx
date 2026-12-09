"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ARCHIVE_LINK, currentState, NAV_LINKS } from "./nav-links";

export function DashboardNav() {
  const pathname = usePathname();
  const link = (href: string, label: string, muted = false) => {
    const current = currentState(pathname, href);
    return (
      <Link
        href={href}
        aria-current={current}
        className={
          current
            ? "border-b border-zinc-100 pb-2.5 text-zinc-100"
            : `border-b border-transparent pb-2.5 hover:text-zinc-100 ${muted ? "text-zinc-600" : "text-zinc-400"}`
        }
      >
        {label}
      </Link>
    );
  };

  return (
    <nav
      aria-label="JKM HQ"
      className="mx-auto mt-3 flex max-w-7xl items-center gap-x-3 overflow-x-auto overflow-y-hidden px-4 text-sm [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden"
    >
      {NAV_LINKS.map(({ href, label }, i) => (
        <span key={href} className="flex items-center gap-x-3 whitespace-nowrap">
          {i > 0 && (
            <span aria-hidden="true" className="pb-2.5 text-zinc-700">
              ·
            </span>
          )}
          {link(href, label)}
        </span>
      ))}
      <span className="ml-auto whitespace-nowrap pl-3">{link(ARCHIVE_LINK.href, ARCHIVE_LINK.label, true)}</span>
    </nav>
  );
}
