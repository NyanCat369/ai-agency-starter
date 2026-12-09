import { formatHqDate } from "@/lib/hq-format";

// HQ date field. A plain text input, not the native date input: a browser's
// date picker follows the browser's locale (month first in US English), and HQ
// dates are always day first. Accepts "9.12.2026", "09.12.2026" or "2026-12-09"; the
// server parses it with parseHqDate (lib/hq-format.ts).
export const HQ_DATE_PATTERN = "\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2}";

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
