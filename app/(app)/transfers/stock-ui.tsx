import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared pieces for the Vehicle stock pages (loading, returns, discrepancies). Styles: .ldg-* in globals.css. */

export type StockTone = "primary" | "success" | "warning" | "danger" | "muted";

const TONE_ICON: Record<StockTone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
};

export type StockTile = { label: string; value: string | number; hint: string; icon: LucideIcon; tone: StockTone; href?: string };

/** "45 min", "3 h 10 min", "11 h", "2 d" (minutes are dropped from 10 hours on). */
export function duration(minutes: number) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 10 * 60) return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / (24 * 60))} d`;
}

export function StockTiles({ tiles }: { tiles: StockTile[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t, i) => {
        // An odd last tile fills the row on the two-column (phone) layout.
        const span = tiles.length % 2 === 1 && i === tiles.length - 1 ? "col-span-2 lg:col-span-1" : "";
        const body = (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-subtle">{t.label}</span>
              <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                <t.icon className="size-4" />
              </span>
            </span>
            <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
            <span className="truncate text-xs text-subtle" title={t.hint}>
              {t.hint}
            </span>
          </>
        );
        return t.href ? (
          <Link key={t.label} href={t.href} className={cn("ldg-tile ldg-tile-link surface grid gap-1.5 rounded-xl p-4", span)} data-tone={t.tone}>
            {body}
          </Link>
        ) : (
          <div key={t.label} className={cn("ldg-tile surface grid gap-1.5 rounded-xl p-4", span)} data-tone={t.tone}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** Status filter pills (tone dot + count). */
export function StockTabs({ tabs, active, label }: { tabs: { key: string; href: string; label: string; tone?: StockTone; count?: number }[]; active: string; label: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1.5 border-b border-border p-4 sm:px-5">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined} className="ldg-tab" data-tone={t.tone} data-active={active === t.key ? "" : undefined}>
          {t.tone && <span className="ldg-dot" aria-hidden />}
          {t.label}
          {!!t.count && <span className="ldg-tab-count">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
