"use client";

import { useSyncExternalStore } from "react";

// Meeting times in the viewer's own time zone. The server doesn't know it, so
// the server render (and the first client render, to match it) shows UTC,
// then the browser switches to local time. useSyncExternalStore gives that
// switch without a setState-in-effect re-render. The UTC text is built by hand
// rather than with Intl, so Node and the browser produce exactly the same
// string and hydration can't mismatch.

const subscribe = () => () => {};

export function LocalTime({ iso }: { iso: string | null }) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!iso) return <span className="text-zinc-500">Date to be confirmed</span>;

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return <span className="text-zinc-500">Date to be confirmed</span>;
  const text = inBrowser
    ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date)
    : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

  return (
    <time dateTime={iso} className="tabular-nums">
      {text}
    </time>
  );
}
