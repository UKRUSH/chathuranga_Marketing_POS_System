"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, Boxes, Camera, Clock, FileDown, History, Landmark, Search, SearchX, Truck, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type HubReport = { slug: string; title: string; description: string; section: string; snapshot: boolean; days: number | null };
export type HubSection = { section: string; description: string };
export type QuickRange = { key: string; label: string; from: string; to: string };

const ICONS: Record<string, typeof BarChart3> = { Sales: BarChart3, Inventory: Boxes, Delivery: Truck, Financial: Landmark };
const RECENT_KEY = "cms-recent-reports";
const RECENT_MAX = 4;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function remember(slug: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([slug, ...readRecent().filter((s) => s !== slug)].slice(0, RECENT_MAX)));
  } catch {
    /* storage unavailable — recents are a convenience only */
  }
}

/** Report hub: search, section filter, recently opened, and one card per report with quick ranges. */
export function ReportHub({ reports, sections, ranges }: { reports: HubReport[]; sections: HubSection[]; ranges: QuickRange[] }) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  // Browser storage is only readable after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring from browser storage after mount
    setRecent(readRecent().filter((slug) => reports.some((r) => r.slug === slug)));
  }, [reports]);

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () => reports.filter((r) => (!section || r.section === section) && (!q || `${r.title} ${r.description} ${r.section}`.toLowerCase().includes(q))),
    [reports, section, q],
  );
  const recentReports = recent.map((slug) => reports.find((r) => r.slug === slug)).filter((r): r is HubReport => !!r);
  const count = (s: string) => reports.filter((r) => r.section === s).length;

  return (
    <div className="grid gap-6">
      <div className="rep-toolbar surface grid gap-3 rounded-xl p-4 sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a report — e.g. stock, profit, collections…" aria-label="Find a report" className="h-11 pr-10 pl-11" type="search" />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-subtle hover:bg-accent" aria-label="Clear search">
              <X className="size-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Section">
          <button type="button" className="rep-chip" data-active={!section ? "" : undefined} aria-pressed={!section} onClick={() => setSection("")}>
            All reports <span className="rep-chip-count">{reports.length}</span>
          </button>
          {sections.map((s) => {
            const Icon = ICONS[s.section] ?? BarChart3;
            const n = count(s.section);
            if (!n) return null;
            return (
              <button key={s.section} type="button" className="rep-chip" data-section={s.section} data-active={section === s.section ? "" : undefined} aria-pressed={section === s.section} onClick={() => setSection(section === s.section ? "" : s.section)}>
                <Icon className="size-3.5" aria-hidden /> {s.section} <span className="rep-chip-count">{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {recentReports.length > 0 && !q && !section && (
        <section aria-label="Recently opened" className="grid gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-subtle uppercase">
            <History className="size-3.5" aria-hidden /> Recently opened
          </h2>
          <ul className="flex flex-wrap gap-2">
            {recentReports.map((r) => {
              const Icon = ICONS[r.section] ?? BarChart3;
              return (
                <li key={r.slug}>
                  <Link href={`/reports/${r.slug}`} onClick={() => remember(r.slug)} className="rep-recent" data-section={r.section}>
                    <Icon className="size-3.5" aria-hidden /> {r.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {visible.length === 0 ? (
        <div className="surface flex flex-col items-center gap-3 rounded-xl px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <SearchX className="size-6" aria-hidden />
          </span>
          <p className="font-semibold">No report matches “{query}”</p>
          <button
            type="button"
            className="text-sm font-semibold text-primary hover:underline"
            onClick={() => {
              setQuery("");
              setSection("");
            }}
          >
            Show all reports
          </button>
        </div>
      ) : (
        sections.map(({ section: name, description }) => {
          const list = visible.filter((r) => r.section === name);
          if (!list.length) return null;
          const Icon = ICONS[name] ?? BarChart3;
          return (
            <section key={name} className="grid gap-3" aria-labelledby={`sec-${name}`} data-section={name}>
              <div className="flex items-center gap-2.5">
                <span className="rep-section-icon flex size-9 items-center justify-center rounded-xl" data-section={name}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <div>
                  <h2 id={`sec-${name}`} className="font-bold">
                    {name} <span className="ml-1 text-xs font-medium text-subtle">{list.length}</span>
                  </h2>
                  <p className="text-xs text-subtle">{description}</p>
                </div>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((r, i) => (
                  <li key={r.slug} className="rep-card relative flex flex-col rounded-xl" data-section={r.section} style={{ "--i": i } as CSSProperties}>
                    <div className="grid flex-1 content-start gap-1.5 p-4 pb-3">
                      <Link href={`/reports/${r.slug}`} onClick={() => remember(r.slug)} className="flex items-start justify-between gap-2 font-semibold after:absolute after:inset-0 hover:text-primary">
                        <span>{r.title}</span>
                        <ArrowRight className="rep-arrow mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
                      </Link>
                      <p className="text-sm text-subtle">{r.description}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3 text-[11px] text-subtle">
                      <span className="rep-tag">
                        {r.snapshot ? <Camera className="size-3" aria-hidden /> : <Clock className="size-3" aria-hidden />}
                        {r.snapshot ? "Snapshot · as of now" : `Last ${r.days ?? 30} days by default`}
                      </span>
                      <span className="rep-tag">
                        <FileDown className="size-3" aria-hidden /> Excel · CSV · PDF
                      </span>
                    </div>
                    {!r.snapshot && (
                      <div className="rep-ranges relative z-10 flex flex-wrap items-center gap-1 border-t border-border px-3 py-2">
                        <span className="mr-1 text-[11px] font-semibold text-subtle">Open for</span>
                        {ranges.map((x) => (
                          <Link key={x.key} href={`/reports/${r.slug}?from=${x.from}&to=${x.to}`} onClick={() => remember(r.slug)} className={cn("rep-range")}>
                            {x.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
