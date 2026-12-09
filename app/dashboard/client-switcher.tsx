"use client";

import { usePathname, useRouter } from "next/navigation";
import type { ClientOption } from "@/lib/admin-portal-data";

// Opens a client's portal preview at /dashboard/clients/<slug>. Without
// JavaScript it is a plain GET form to /dashboard?client=<slug> (the Show
// button), which the server redirects to the same place, and only for a slug
// from the non-internal client list.
export function ClientSwitcher({ clients }: { clients: ClientOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const selected = /^\/dashboard\/clients\/([a-z0-9-]+)$/.exec(pathname)?.[1] ?? "";

  return (
    <form method="get" action="/dashboard" className="flex items-center gap-2">
      <label htmlFor="client-switcher" className="sr-only">
        Client portal preview
      </label>
      <select
        id="client-switcher"
        name="client"
        value={clients.some((c) => c.slug === selected) ? selected : ""}
        onChange={(e) => {
          const slug = e.currentTarget.value;
          if (clients.some((c) => c.slug === slug)) router.push(`/dashboard/clients/${slug}`);
        }}
        className="max-w-[14rem] rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
      >
        <option value="">Client portals…</option>
        {clients.map((c) => (
          <option key={c.id} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="rounded-md border border-zinc-800 px-2 py-1.5 text-xs text-zinc-300">
          Show
        </button>
      </noscript>
    </form>
  );
}
