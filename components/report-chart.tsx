import { compact, formatCell } from "@/lib/reports/format";
import type { ReportChart as ChartSpec, ReportRow } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

/**
 * Report chart in plain HTML/CSS so it stays sharp and readable on a phone.
 * - "bar": horizontal bars for categories (label · bar · value at the tip).
 * - "column": vertical columns for periods, oldest left, with a recessive grid.
 * One series = the primary hue and no legend (the title names it). Two series are stacked with a
 * 2px surface gap between segments and a legend. Every mark has a hover tooltip; the full numbers
 * are in the table below the chart.
 */
const SERIES_BG = ["bg-[var(--chart-1)]", "bg-[var(--chart-2)]"];

export function ReportChart({ chart, rows }: { chart: ChartSpec; rows: ReportRow[] }) {
  const data = chart.kind === "bar" ? rows.slice(0, chart.limit ?? 12) : rows;
  const value = (r: ReportRow, key: string) => Math.max(0, Number(r[key]) || 0);
  const totals = data.map((r) => chart.series.reduce((s, x) => s + value(r, x.key), 0));
  const max = Math.max(...totals, 0);
  if (!data.length || max <= 0) return <p className="py-8 text-center text-sm text-subtle">Nothing to chart for this selection.</p>;
  const fmt = (n: number) => formatCell(n, chart.format);

  return (
    <figure className="grid min-w-0 grid-cols-1 gap-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">{chart.title}</span>
        {chart.series.length > 1 && (
          <span className="flex flex-wrap gap-3 text-xs text-subtle">
            {chart.series.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className={cn("size-2.5 rounded-sm", SERIES_BG[i])} aria-hidden /> {s.label}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      {chart.kind === "bar" ? <Bars chart={chart} data={data} totals={totals} max={max} fmt={fmt} /> : <Columns chart={chart} data={data} totals={totals} max={max} fmt={fmt} />}
    </figure>
  );
}

type Props = { chart: ChartSpec; data: ReportRow[]; totals: number[]; max: number; fmt: (n: number) => string };

function Tooltip({ chart, row, total, fmt }: { chart: ChartSpec; row: ReportRow; total: number; fmt: (n: number) => string }) {
  return (
    <span className="surface-raised pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 rounded-lg px-3 py-2 text-xs whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block">
      <span className="block font-semibold">{String(row[chart.labelKey] ?? "")}</span>
      {chart.series.map((s, i) => (
        <span key={s.key} className="flex items-center gap-1.5 text-subtle">
          {chart.series.length > 1 && <span className={cn("size-2 rounded-sm", SERIES_BG[i])} aria-hidden />}
          {chart.series.length > 1 ? `${s.label}: ` : ""}
          <span className="font-semibold text-foreground tabular-nums">{fmt(Number(row[s.key]) || 0)}</span>
        </span>
      ))}
      {chart.series.length > 1 && <span className="block text-subtle">Total {fmt(total)}</span>}
    </span>
  );
}

function Bars({ chart, data, totals, max, fmt }: Props) {
  return (
    <ul className="grid gap-1.5">
      {data.map((row, i) => (
        <li key={i} className="grid grid-cols-[minmax(6rem,11rem)_1fr] items-center gap-3 text-xs sm:grid-cols-[minmax(8rem,14rem)_1fr]">
          <span className="truncate text-subtle" title={String(row[chart.labelKey] ?? "")}>
            {String(row[chart.labelKey] ?? "—")}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span tabIndex={0} className="group relative flex h-[18px] min-w-[2px] outline-none" style={{ width: `${(totals[i] / max) * 82}%` }}>
              {chart.series.map((s, si) => {
                const v = Math.max(0, Number(row[s.key]) || 0);
                if (!v) return null;
                const last = chart.series.slice(si + 1).every((x) => !(Number(row[x.key]) > 0));
                return <span key={s.key} className={cn("h-full", SERIES_BG[si], last ? "rounded-r" : "mr-0.5")} style={{ width: `${(v / totals[i]) * 100}%` }} />;
              })}
              <Tooltip chart={chart} row={row} total={totals[i]} fmt={fmt} />
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">{chart.format === "money" ? `Rs ${compact(totals[i])}` : fmt(totals[i])}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Columns({ chart, data, totals, max, fmt }: Props) {
  // Clean axis ticks: 0, ¼, ½, ¾, top (rounded up to a tidy number).
  const step = niceStep(max / 4);
  const top = step * 4;
  const every = Math.max(1, Math.ceil(data.length / 8));
  const peak = totals.indexOf(Math.max(...totals));
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 pt-4">
      <div className="relative h-48 w-12 text-right text-[10.5px] text-subtle tabular-nums" aria-hidden>
        {[0, 1, 2, 3, 4].map((t) => (
          <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `${t * 25}%` }}>
            {compact(t * step)}
          </span>
        ))}
      </div>
      <div className="relative h-48">
        {[0, 1, 2, 3, 4].map((t) => (
          <span key={t} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${t * 25}%` }} aria-hidden />
        ))}
        <div className="absolute inset-0 flex items-end gap-0.5">
          {data.map((row, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 items-end justify-center">
              <span tabIndex={0} className="group relative flex w-full max-w-6 flex-col-reverse outline-none" style={{ height: `${(totals[i] / top) * 100}%` }}>
                {chart.series.map((s, si) => {
                  const v = Math.max(0, Number(row[s.key]) || 0);
                  if (!v) return null;
                  const last = chart.series.slice(si + 1).every((x) => !(Number(row[x.key]) > 0));
                  return <span key={s.key} className={cn("w-full", SERIES_BG[si], last ? "rounded-t" : "mt-0.5")} style={{ height: `${(v / totals[i]) * 100}%` }} />;
                })}
                {i === peak && totals[i] > 0 && (
                  <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-[10.5px] font-semibold whitespace-nowrap tabular-nums">{chart.format === "money" ? `Rs ${compact(totals[i])}` : fmt(totals[i])}</span>
                )}
                <Tooltip chart={chart} row={row} total={totals[i]} fmt={fmt} />
              </span>
            </div>
          ))}
        </div>
      </div>
      <span />
      <div className="mt-1.5 flex gap-0.5 text-[10.5px] text-subtle" aria-hidden>
        {data.map((row, i) => (
          // Up to 8 labels on wider screens, half as many on a phone so they never touch.
          <span key={i} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
            {i % every === 0 && (
              <span className={cn(data.length > 4 && i % (every * 2) !== 0 && "max-sm:hidden")}>{shortLabel(String(row[chart.labelKey] ?? ""))}</span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function niceStep(raw: number) {
  if (raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/** "14 Dec 2026" → "14 Dec"; "Week of 8 Dec 2026" → "8 Dec"; "Dec 2026" stays. */
function shortLabel(label: string) {
  const m = label.replace(/^Week of /, "").match(/^(\d{1,2} \w{3}) \d{4}$/);
  return m ? m[1] : label;
}
