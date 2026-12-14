/**
 * Tiny trend line for a figure tile: one series, no axes. The tile's text carries the numbers,
 * so the line is decorative for screen readers.
 */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const w = 100;
  const h = 28;
  const max = Math.max(...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 2 - ((v - min) / span) * (h - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden className={className}>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} className="fill-[color-mix(in_oklch,var(--tile)_14%,transparent)]" />
      <path
        d={line}
        vectorEffect="non-scaling-stroke"
        className="fill-none stroke-[var(--tile)] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2]"
      />
      <circle cx={lx} cy={ly} r="2.2" vectorEffect="non-scaling-stroke" className="fill-[var(--tile)]" />
    </svg>
  );
}
