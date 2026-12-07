import type { DailyStat } from "@/lib/portal-data";
import { formatCount, niceMax } from "@/lib/portal-data";

// Daily emails sent and replies, as two small multiples sharing one date axis.
// Replies run at a few percent of sends, so one y-scale would flatten them;
// each panel gets its own scale instead (never a dual axis). Plain SVG,
// rendered on the server: no chart library, no scripts. Hovering a day shows
// a native tooltip; the same numbers are in the table below the chart.

// Validated with the dataviz palette checker against the #09090b surface.
const SENT = "#4f7cc9";
const REPLIES = "#1ea896";

const W = 720;
const LEFT = 36;
const RIGHT = 8;
const PLOT_W = W - LEFT - RIGHT;
const SENT_TOP = 22;
const SENT_H = 110;
const REPLIES_TOP = SENT_TOP + SENT_H + 34;
const REPLIES_H = 56;
const AXIS_Y = REPLIES_TOP + REPLIES_H;
const H = AXIS_Y + 22;

const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }).format(new Date(`${day}T00:00:00Z`));

/** A column with a 4px rounded top and a square base. */
function columnPath(x: number, baseline: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height);
  const top = baseline - height;
  return [
    `M${x},${baseline}`,
    `V${top + r}`,
    `Q${x},${top} ${x + r},${top}`,
    `H${x + width - r}`,
    `Q${x + width},${top} ${x + width},${top + r}`,
    `V${baseline}`,
    "Z",
  ].join(" ");
}

function Panel({
  days,
  values,
  color,
  top,
  height,
  title,
}: {
  days: DailyStat[];
  values: number[];
  color: string;
  top: number;
  height: number;
  title: string;
}) {
  const max = niceMax(Math.max(...values, 0));
  const baseline = top + height;
  const band = PLOT_W / days.length;
  const barW = Math.max(2, Math.min(24, band - 2)); // 2px surface gap between neighbours
  return (
    <g>
      <text x={0} y={top - 10} className="fill-zinc-400 text-[11px]">
        {title}
      </text>
      {[max, max / 2].map((tick) => (
        <g key={tick}>
          <line x1={LEFT} x2={W - RIGHT} y1={baseline - (tick / max) * height} y2={baseline - (tick / max) * height} className="stroke-zinc-800" strokeWidth={1} />
          <text x={LEFT - 6} y={baseline - (tick / max) * height + 3.5} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
            {Number.isInteger(tick) ? formatCount(tick) : ""}
          </text>
        </g>
      ))}
      <line x1={LEFT} x2={W - RIGHT} y1={baseline} y2={baseline} className="stroke-zinc-700" strokeWidth={1} />
      <text x={LEFT - 6} y={baseline + 3.5} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
        0
      </text>
      {values.map((value, i) =>
        value > 0 ? (
          <path key={days[i].day} d={columnPath(LEFT + i * band + (band - barW) / 2, baseline, barW, (value / max) * height)} fill={color} />
        ) : null,
      )}
    </g>
  );
}

export function ActivityChart({ days, rangeLabel }: { days: DailyStat[]; rangeLabel: string }) {
  const band = PLOT_W / days.length;
  const totalSent = days.reduce((t, d) => t + d.sent, 0);
  const totalReplies = days.reduce((t, d) => t + d.replies, 0);
  // Label every day for a week; for a month, every 7th day counting back from today.
  const labelled = (i: number) => days.length <= 7 || (days.length - 1 - i) % 7 === 0;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-labelledby="activity-title activity-desc"
      className="block h-auto w-full min-w-[560px]"
    >
      {/* Single strings: React requires <title> children to be one text value. */}
      <title id="activity-title">{`Emails sent and replies per day, ${rangeLabel}`}</title>
      <desc id="activity-desc">
        {`${formatCount(totalSent)} emails sent and ${formatCount(totalReplies)} replies in total. The same figures are in the table below the chart.`}
      </desc>
      <Panel days={days} values={days.map((d) => d.sent)} color={SENT} top={SENT_TOP} height={SENT_H} title="Sent" />
      <Panel days={days} values={days.map((d) => d.replies)} color={REPLIES} top={REPLIES_TOP} height={REPLIES_H} title="Replies" />
      {days.map((d, i) =>
        labelled(i) ? (
          <text key={d.day} x={LEFT + i * band + band / 2} y={AXIS_Y + 15} textAnchor="middle" className="fill-zinc-500 text-[10px]">
            {dayLabel(d.day, days.length <= 7 ? { weekday: "short" } : { day: "numeric", month: "short" })}
          </text>
        ) : null,
      )}
      {/* Hover targets: one full-height column per day, larger than the bars. */}
      {days.map((d, i) => (
        <rect
          key={d.day}
          x={LEFT + i * band}
          y={SENT_TOP - 4}
          width={band}
          height={AXIS_Y - SENT_TOP + 4}
          className="fill-transparent transition-colors hover:fill-white/[0.04]"
        >
          <title>
            {`${dayLabel(d.day, { weekday: "short", day: "numeric", month: "short" })}: ${formatCount(d.sent)} sent, ${formatCount(d.replies)} ${d.replies === 1 ? "reply" : "replies"}`}
          </title>
        </rect>
      ))}
    </svg>
  );
}

export function ActivityLegend() {
  return (
    <ul className="flex gap-4 text-xs text-zinc-400">
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SENT }} />
        Sent
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: REPLIES }} />
        Replies
      </li>
    </ul>
  );
}
