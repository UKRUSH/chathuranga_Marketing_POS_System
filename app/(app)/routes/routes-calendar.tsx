import type { CSSProperties } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, FileBarChart2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { routeVehicleOptions, routeVisitsBetween } from "@/lib/data/routes";
import { CALENDAR_WEEKDAYS, describeVisit, formatMonth, formatVisitDateLong, monthGrid, monthOf, shiftMonth } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { busyByDay, vehicleChoices } from "./vehicle-choices";
import { VisitVehicleSelect } from "./visit-vehicle-select";

/** Colour per route (stable by its place in the route list). */
const routeColor = (i: number) => ({ "--rc": `var(--chart-${(i % 5) + 1})` }) as CSSProperties;

/** Month calendar of every route's visits, with the month's visits listed underneath. */
export async function RoutesCalendar({ month, today, routeOrder, manage, admin = false }: { month: string; today: string; routeOrder: string[]; manage: boolean; admin?: boolean }) {
  const weeks = monthGrid(month);
  const from = weeks[0][0].iso;
  const to = weeks[weeks.length - 1][6].iso;
  const [visits, vehicleRows] = await Promise.all([routeVisitsBetween(from, to), routeVehicleOptions()]);
  const vehicles = vehicleChoices(vehicleRows);
  const byDay = new Map<string, typeof visits>();
  for (const v of visits) byDay.set(v.date, [...(byDay.get(v.date) ?? []), v]);
  const colorOf = (routeId: string) => routeColor(Math.max(routeOrder.indexOf(routeId), 0));
  const monthVisits = visits.filter((v) => monthOf(v.date) === month);
  const agenda = [...new Set(monthVisits.map((v) => v.date))].map((d) => ({ date: d, routes: byDay.get(d)! }));
  const href = (m: string) => (m === monthOf(today) ? "/routes" : `/routes?month=${m}`);

  return (
    <Card className="animate-in overflow-hidden" id="calendar">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-4 sm:pb-4">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="size-4 text-primary" aria-hidden /> Route calendar
          </CardTitle>
          <CardDescription>
            {monthVisits.length} visit{monthVisits.length === 1 ? "" : "s"} in {formatMonth(month)}. Open a route to change its dates
            {manage ? "; pick each day's vehicle below." : "."}
          </CardDescription>
        </div>
        <div className="flex items-center gap-1">
          <Link href={`${href(shiftMonth(month, -1))}#calendar`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Previous month" scroll={false}>
            <ChevronLeft />
          </Link>
          <span className="min-w-32 text-center text-sm font-bold">{formatMonth(month)}</span>
          <Link href={`${href(shiftMonth(month, 1))}#calendar`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Next month" scroll={false}>
            <ChevronRight />
          </Link>
          {month !== monthOf(today) && (
            <Link href="/routes#calendar" className={buttonVariants({ variant: "outline", size: "sm" })} scroll={false}>
              Today
            </Link>
          )}
        </div>
      </CardHeader>

      <div className="border-t border-border px-2 py-3 sm:px-4">
        <div className="grid grid-cols-7 gap-1">
          {CALENDAR_WEEKDAYS.map((d) => (
            <span key={d} className="py-1 text-center text-[11px] font-semibold text-subtle uppercase">
              {d}
            </span>
          ))}
          {weeks.flat().map((d) => {
            const day = byDay.get(d.iso) ?? [];
            const isToday = d.iso === today;
            return (
              <div
                key={d.iso}
                className={cn(
                  "grid min-h-14 min-w-0 content-start gap-1 rounded-lg border border-transparent p-1 sm:min-h-24 sm:p-1.5",
                  d.inMonth ? "bg-[var(--surface-muted-bg)]" : "opacity-40",
                  d.iso < today && "opacity-60",
                  isToday && "border-primary",
                )}
                aria-label={`${formatVisitDateLong(d.iso)}: ${day.length ? day.map((v) => v.name).join(", ") : "no routes"}`}
              >
                <span className={cn("text-xs font-semibold tabular-nums", isToday ? "text-primary" : "text-subtle")}>{d.day}</span>
                {/* Phones: one dot per route. Wider screens: route names. */}
                <span className="flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                  {day.map((v) => (
                    <span key={v.routeId} className="size-1.5 rounded-full bg-[var(--rc)]" style={colorOf(v.routeId)} />
                  ))}
                </span>
                <span className="hidden min-w-0 gap-0.5 sm:grid">
                  {day.slice(0, 3).map((v) => (
                    <Link
                      key={v.routeId}
                      href={`/routes/${v.routeId}`}
                      style={colorOf(v.routeId)}
                      className="truncate rounded px-1 py-0.5 text-[11px] leading-tight font-semibold text-foreground [background:color-mix(in_oklch,var(--rc)_22%,transparent)] hover:[background:color-mix(in_oklch,var(--rc)_36%,transparent)]"
                      title={`${v.code} · ${v.name}${v.registrationNo ? ` · ${v.registrationNo}` : ""}`}
                    >
                      {v.code} {v.name}
                    </Link>
                  ))}
                  {day.length > 3 && <span className="px-1 text-[11px] text-subtle">+{day.length - 3} more</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {agenda.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {agenda.map(({ date, routes }) => {
            const past = date < today;
            return (
              <li key={date} className="grid gap-2 px-5 py-3 sm:grid-cols-[7rem_minmax(0,1fr)] sm:px-6">
                <span className={cn("grid content-start gap-1.5 pt-1 text-sm font-semibold", past && "text-subtle")}>
                  {describeVisit(date, today)}
                  {/* Past days and today: the day's trips report — admins only. */}
                  {date <= today && admin && (
                    <Link href={`/routes/trips?date=${date}`} className={buttonVariants({ variant: "outline", size: "sm", className: "justify-self-start" })}>
                      <FileBarChart2 /> Trips report
                    </Link>
                  )}
                </span>
                <ul className={cn("grid gap-1.5", past && "opacity-60")}>
                  {routes.map((v) => (
                    <li key={v.routeId} className="grid grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]">
                      <Link
                        href={`/routes/${v.routeId}`}
                        style={colorOf(v.routeId)}
                        className="inline-flex max-w-full min-w-0 items-center gap-1.5 justify-self-start overflow-hidden rounded-md px-2 py-1 text-xs font-semibold [background:color-mix(in_oklch,var(--rc)_18%,transparent)] hover:[background:color-mix(in_oklch,var(--rc)_32%,transparent)]"
                      >
                        <span className="size-2 shrink-0 rounded-full bg-[var(--rc)]" aria-hidden />
                        <span className="shrink-0 font-mono text-[11px]">{v.code}</span>
                        <span className="truncate">{v.name}</span>
                      </Link>
                      <VisitVehicleSelect
                        key={`${v.routeId}-${date}-${v.vehicleId ?? ""}`}
                        routeId={v.routeId}
                        date={date}
                        value={v.vehicleId}
                        vehicles={vehicles}
                        busy={busyByDay(routes, v.routeId)[date] ?? {}}
                        editable={manage && !past}
                      />
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
