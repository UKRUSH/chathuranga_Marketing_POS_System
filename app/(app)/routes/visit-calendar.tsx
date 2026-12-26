"use client";

import { useOptimistic, useState, useTransition } from "react";
import { CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CALENDAR_WEEKDAYS, describeVisit, formatMonth, formatVisitDateLong, monthGrid, monthOf, shiftMonth } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { setRouteVisit } from "./actions";
import { VisitVehicleSelect, type VehicleChoice } from "./visit-vehicle-select";

/**
 * A month calendar of visit dates. Today and later can be clicked on and off (when `onToggle` is
 * given); earlier days are history — visits there show as done and can't be changed.
 */
export function VisitCalendar({
  selected,
  past,
  today,
  onToggle,
  className,
}: {
  selected: ReadonlySet<string>;
  past?: ReadonlySet<string>;
  today: string;
  onToggle?: (iso: string) => void;
  className?: string;
}) {
  const [month, setMonth] = useState(() => monthOf(today));
  const weeks = monthGrid(month);
  const inMonth = weeks.flat().filter((d) => d.inMonth && (selected.has(d.iso) || past?.has(d.iso))).length;

  return (
    <div className={cn("grid gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="icon-sm" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Previous month">
          <ChevronLeft />
        </Button>
        <div className="grid text-center leading-tight">
          <span className="text-sm font-bold" aria-live="polite">
            {formatMonth(month)}
          </span>
          <span className="text-[11px] text-subtle">
            {inMonth} visit{inMonth === 1 ? "" : "s"} this month
          </span>
        </div>
        <div className="flex items-center gap-1">
          {month !== monthOf(today) && (
            <Button variant="ghost" size="sm" onClick={() => setMonth(monthOf(today))}>
              Today
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Next month">
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div role="group" aria-label={`Visit dates, ${formatMonth(month)}`} className="grid gap-1">
        <div aria-hidden className="grid grid-cols-7 gap-1">
          {CALENDAR_WEEKDAYS.map((d) => (
            <span key={d} className="py-1 text-center text-[11px] font-semibold text-subtle uppercase">
              {d}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0].iso} className="grid grid-cols-7 gap-1">
            {week.map((d) => {
              const isPast = d.iso < today;
              const on = isPast ? !!past?.has(d.iso) : selected.has(d.iso);
              const editable = !!onToggle && !isPast;
              return (
                <button
                  key={d.iso}
                  type="button"
                  aria-pressed={editable ? on : undefined}
                  aria-label={`${formatVisitDateLong(d.iso)}${on ? (isPast ? ", visited" : ", visit planned") : ""}${d.iso === today ? ", today" : ""}`}
                  disabled={!editable}
                  onClick={() => onToggle?.(d.iso)}
                  className={cn(
                    "relative flex aspect-square min-h-9 items-center justify-center rounded-lg text-sm font-semibold tabular-nums transition-colors select-none",
                    "focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none",
                    !d.inMonth && "opacity-35",
                    editable && !on && "hover:bg-primary/10 hover:text-primary",
                    on && !isPast && "bg-primary text-primary-foreground shadow-sm hover:bg-[color-mix(in_oklch,var(--primary)_88%,black)]",
                    on && isPast && "bg-foreground/10 text-foreground",
                    !on && isPast && "text-subtle/60",
                    !editable && !on && "cursor-default",
                    d.iso === today && !on && "ring-1 ring-primary text-primary",
                    d.iso === today && on && "ring-2 ring-primary ring-offset-2 ring-offset-[var(--surface)]",
                  )}
                >
                  {d.day}
                  {on && isPast && <span aria-hidden className="absolute bottom-1 size-1 rounded-full bg-subtle" />}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded bg-primary" aria-hidden /> Planned visit
        </span>
        {past && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded bg-foreground/15" aria-hidden /> Past visit
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded ring-1 ring-primary" aria-hidden /> Today
        </span>
      </div>
    </div>
  );
}

/** The route page's calendar: managers click a day to add or remove a visit straight away. */
export function RouteVisitCalendar({
  routeId,
  dates,
  today,
  manage,
  vehicles,
  plan,
  busy,
}: {
  routeId: string;
  dates: string[];
  today: string;
  manage: boolean;
  vehicles: VehicleChoice[];
  /** Upcoming visit day → the vehicle booked for it. */
  plan: Record<string, string | null>;
  /** Day → vehicles on other routes that day. */
  busy: Record<string, Record<string, string>>;
}) {
  const [, startTransition] = useTransition();
  const upcoming = dates.filter((d) => d >= today);
  const past = new Set(dates.filter((d) => d < today));
  const [optimistic, toggleOptimistic] = useOptimistic(new Set(upcoming), (state: Set<string>, iso: string) => {
    const next = new Set(state);
    if (next.has(iso)) next.delete(iso);
    else next.add(iso);
    return next;
  });

  function toggle(iso: string) {
    const on = !optimistic.has(iso);
    startTransition(async () => {
      toggleOptimistic(iso);
      const result = await setRouteVisit(routeId, iso, on);
      if (result.status === "error") toast.error(result.message ?? "Couldn't change the visit.");
    });
  }

  const next = [...optimistic].sort().slice(0, 8);
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <VisitCalendar selected={optimistic} past={past} today={today} onToggle={manage ? toggle : undefined} />
      <div className="grid content-start gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <CalendarCheck className="size-4 text-primary" aria-hidden /> Upcoming visits
          <span className="font-normal text-subtle">({optimistic.size})</span>
        </h3>
        {next.length ? (
          <ul className="grid gap-1.5">
            {next.map((d) => (
              <li key={d} className="surface-muted grid grid-cols-[minmax(0,1fr)_minmax(0,13rem)] items-center gap-3 rounded-lg px-3 py-2 text-sm">
                <span className="grid min-w-0 leading-tight">
                  <span className="font-semibold">{describeVisit(d, today)}</span>
                  <span className="truncate text-xs text-subtle">{formatVisitDateLong(d)}</span>
                </span>
                {d in plan ? (
                  <VisitVehicleSelect
                    key={`${d}-${plan[d] ?? ""}`}
                    routeId={routeId}
                    date={d}
                    value={plan[d]}
                    vehicles={vehicles}
                    busy={busy[d] ?? {}}
                    editable={manage}
                  />
                ) : (
                  <span className="text-xs text-subtle">Saving…</span>
                )}
              </li>
            ))}
            {optimistic.size > next.length && <li className="px-1 text-xs text-subtle">+ {optimistic.size - next.length} more later</li>}
          </ul>
        ) : (
          <p className="text-sm text-subtle">No visits planned{manage ? " — click days on the calendar to add them." : "."}</p>
        )}
        {manage && <p className="text-xs text-subtle">Click a day to add or remove a visit, and pick the vehicle for each day. Changes save at once.</p>}
      </div>
    </div>
  );
}
