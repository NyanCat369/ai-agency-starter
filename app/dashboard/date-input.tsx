import { formatHqDate, formatHqTime } from "@/lib/hq-format";

// HQ date field. A plain text input, not the native date input: a browser's
// date picker follows the browser's locale (month first in US English), and HQ
// dates are always day first. Accepts "9.12.2026", "09.12.2026" or "2026-12-09"; the
// server parses it with parseHqDate (lib/hq-format.ts), which is the real check
// (it rejects 31.04.2026 etc.); this pattern only catches obvious typos.
//
// No backslashes on purpose: "\d" in a JS string literal silently becomes "d",
// which is how an earlier version matched only the text "dd.dd.dddd". Browsers
// compile `pattern` as ^(?:…)$ with the "v" flag; [0-9] and [.] are valid there.
// tests/hq-date-input.test.ts checks this exact string.
export const HQ_DATE_PATTERN = "[0-9]{1,2}[.][0-9]{1,2}[.][0-9]{4}|[0-9]{4}-[0-9]{2}-[0-9]{2}";

/** 24-hour "H:MM" or "HH:MM"; the server (parseHqTime) checks the range. Same no-backslash rule. */
export const HQ_TIME_PATTERN = "[0-9]{1,2}:[0-9]{2}";

/**
 * HQ time field: 24-hour, Ljubljana time, text not a native time picker
 * (which can show AM/PM). `stored` is an ISO timestamp; its Ljubljana time is shown.
 */
export function TimeInput({ name, typed, stored, className }: { name: string; typed?: string; stored?: string | null; className: string }) {
  return (
    <input
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="HH:MM"
      pattern={HQ_TIME_PATTERN}
      title="24-hour time, e.g. 14:30"
      defaultValue={typed ?? (stored ? formatHqTime(stored) : "")}
      className={`tabular-nums ${className}`}
    />
  );
}

export function DateInput({
  name,
  typed,
  stored,
  className,
  label,
}: {
  name: string;
  /** What was typed before a failed save, shown again as is. */
  typed?: string;
  /** The stored YYYY-MM-DD value. */
  stored?: string | null;
  className: string;
  /** Accessible name when there is no visible <label> around the input. */
  label?: string;
}) {
  return (
    <input
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="dd.mm.yyyy"
      pattern={HQ_DATE_PATTERN}
      title="Day.month.year, e.g. 09.12.2026"
      aria-label={label}
      defaultValue={typed ?? (stored ? formatHqDate(stored, "short") : "")}
      className={`tabular-nums ${className}`}
    />
  );
}
