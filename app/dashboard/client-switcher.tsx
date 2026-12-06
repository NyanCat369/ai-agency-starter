"use client";

import type { ClientOption } from "@/lib/admin-portal-data";

// A plain GET form, so it works without JavaScript (the Show button); with
// JavaScript, choosing an option submits it straight away. The server checks
// the slug against the client list, so an edited URL can't select anything else.
export function ClientSwitcher({ clients, selected }: { clients: ClientOption[]; selected: string | null }) {
  return (
    <form method="get" action="/dashboard" className="flex items-center gap-2">
      <label htmlFor="client-switcher" className="sr-only">
        View
      </label>
      <select
        id="client-switcher"
        name="client"
        defaultValue={selected ?? ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="max-w-[14rem] rounded-md border border-white/10 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-teal-500 focus:outline-none"
      >
        <option value="">JKM leads</option>
        {clients.map((c) => (
          <option key={c.id} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="rounded-md px-2 py-1.5 text-xs text-zinc-300 ring-1 ring-inset ring-white/10">
          Show
        </button>
      </noscript>
    </form>
  );
}
