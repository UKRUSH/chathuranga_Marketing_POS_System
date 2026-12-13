import { cn, initials } from "@/lib/utils";

const tones = [
  "from-[var(--chart-1)] to-[color-mix(in_oklch,var(--chart-1)_60%,var(--chart-2))]",
  "from-[var(--chart-2)] to-[color-mix(in_oklch,var(--chart-2)_60%,var(--chart-1))]",
  "from-[var(--chart-5)] to-[color-mix(in_oklch,var(--chart-5)_60%,var(--chart-3))]",
  "from-[var(--chart-4)] to-[color-mix(in_oklch,var(--chart-4)_55%,var(--chart-1))]",
  "from-[color-mix(in_oklch,var(--chart-3)_80%,var(--chart-5))] to-[var(--chart-5)]",
];

function toneFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return tones[h % tones.length];
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br text-xs font-bold text-white shadow-inner ring-2 ring-white/40 dark:ring-white/10",
        toneFor(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
