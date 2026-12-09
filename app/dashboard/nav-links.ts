// The JKM HQ navigation, kept apart from nav.tsx so it can be unit-tested.

export const NAV_LINKS = [
  { href: "/dashboard", label: "Today" },
  { href: "/dashboard/pipeline", label: "Pipeline" },
  { href: "/dashboard/clients", label: "Clients" },
  { href: "/dashboard/tasks", label: "Tasks" },
  { href: "/dashboard/checklist", label: "Checklist" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

export const ARCHIVE_LINK = { href: "/dashboard/archive", label: "Archive" } as const;

/** "page" on the link's own page, "true" on a page below it (e.g. a client's preview), else undefined. */
export function currentState(pathname: string, href: string): "page" | "true" | undefined {
  if (pathname === href) return "page";
  if (href !== "/dashboard" && pathname.startsWith(`${href}/`)) return "true";
  return undefined;
}
