import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, HandCoins, MapPinOff, Route as RouteIcon, Store, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can, type Role } from "@/lib/auth/permissions";
import { listRoutes, nextRouteCode, routeCoverage, routeVehicleOptions } from "@/lib/data/routes";
import { firstParam } from "@/lib/data/search";
import { formatMoney, todayIso } from "@/lib/format";
import { describeVisit, isMonth, monthOf } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { DeleteRouteButton, RouteFormButton } from "./route-controls";
import { ChangeVisitButton } from "./change-visit-button";
import { RoutesCalendar } from "./routes-calendar";
import { vehicleChoices } from "./vehicle-choices";
import { RouteVehicleSelect } from "./visit-vehicle-select";
import { isTeamScoped } from "@/lib/data/delivery";
import { mySheets } from "@/lib/day-crew";

export const metadata: Metadata = { title: "Routes" };

const canSeeMoney = (role: Role) => can(role, "payments.view") || can(role, "payments.collect");

export default function RoutesPage({ searchParams }: PageProps<"/routes">) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Routes"
        description="The rounds your sales team makes. Each route lists its shops in visiting order, and every customer can be on one route."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        }
      >
        <Routes searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HeaderActions() {
  const { user, allowed } = await authorize("routes.view", "customers.view");
  if (!allowed || !can(user.role, "routes.manage")) return null;
  return <RouteFormButton today={todayIso()} suggestedCode={await nextRouteCode()} />;
}

async function Routes({ searchParams }: Pick<PageProps<"/routes">, "searchParams">) {
  const { user, allowed } = await authorize("routes.view", "customers.view");
  if (!allowed) return <AccessDenied />;
  const manage = can(user.role, "routes.manage");
  const money = canSeeMoney(user.role);
  const sp = await searchParams;
  const deleted = firstParam(sp.deleted);
  const kept = Number(firstParam(sp.kept)) || 0;
  const today = todayIso();
  const monthParam = firstParam(sp.month);
  const month = isMonth(monthParam) ? monthParam : monthOf(today);
  const [allRoutes, coverage, vehicleRows] = await Promise.all([listRoutes(today), routeCoverage(), routeVehicleOptions()]);
  // A crew member (team leader, sales rep) only sees the routes they run today.
  const crewView = isTeamScoped(user) && !manage;
  const mine = crewView ? new Set((await mySheets(user.employeeId, today, 0)).filter((x) => x.date === today).map((x) => x.routeId)) : null;
  const routes = mine ? allRoutes.filter((r) => mine.has(r.id)) : allRoutes;
  const vehicles = vehicleChoices(vehicleRows);
  const suggestedCode = manage && routes.length === 0 ? await nextRouteCode() : undefined;
  const runningToday = routes.filter((r) => r.nextVisit === today);

  const tiles = [
    { label: "Routes", value: String(routes.length), icon: RouteIcon },
    { label: "Running today", value: String(runningToday.length), icon: CalendarDays, href: runningToday.length ? "#calendar" : undefined },
    { label: "Active customers on a route", value: String(coverage.onRoute), icon: Users },
    {
      label: "Active customers on no route",
      value: String(coverage.noRoute),
      icon: MapPinOff,
      href: coverage.noRoute ? "/customers?route=none" : undefined,
      danger: coverage.noRoute > 0,
    },
  ];

  return (
    <>
      {deleted && (
        <Alert variant="success" title={`Route "${deleted}" deleted`}>
          {kept ? `Its ${kept} customer${kept === 1 ? " was" : "s were"} kept and can be added to another route.` : "It had no customers."}
        </Alert>
      )}
      <div className={cn("grid grid-cols-2 gap-4 lg:grid-cols-4", crewView && "hidden")}>
        {tiles.map(({ label, value, icon: Icon, href, danger }) => {
          const body = (
            <CardContent className="flex items-center gap-3 p-4">
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", danger ? "bg-destructive/12 text-destructive" : "bg-primary/12 text-primary")}>
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 leading-tight">
                <span className="truncate text-lg font-extrabold tabular-nums">{value}</span>
                <span className="text-xs text-subtle">{label}</span>
              </div>
            </CardContent>
          );
          return (
            <Card key={label} className={cn("animate-in", href && "transition-colors hover:border-primary/40")}>
              {href ? (
                <Link href={href} title="Show these customers">
                  {body}
                </Link>
              ) : (
                body
              )}
            </Card>
          );
        })}
      </div>

      {routes.length === 0 ? (
        <Card className="animate-in">
          <EmptyState
            icon={RouteIcon}
            title={crewView ? "No route for you today" : "No routes yet"}
            description={crewView ? "You aren't on a vehicle that runs a route today. Your coming days are on Today's run." : manage ? "Create a route, then add the customers it visits — new ones or customers you already have." : "An administrator hasn't set up any routes yet."}
            action={manage ? <RouteFormButton today={today} suggestedCode={suggestedCode} size="sm" /> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {routes.map((r) => {
            const runs = r.nextVisit === today;
            return (
              <Card key={r.id} className="animate-in relative flex flex-col transition-colors hover:border-primary/40">
                <CardContent className="grid flex-1 content-start gap-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid min-w-0 gap-1">
                      <span className="font-mono text-xs font-semibold text-subtle">{r.code}</span>
                      <Link href={`/routes/${r.id}`} className="truncate text-lg font-bold tracking-tight after:absolute after:inset-0 hover:text-primary">
                        {r.name}
                      </Link>
                      {r.description && <p className="line-clamp-2 text-sm text-subtle">{r.description}</p>}
                    </div>
                    {runs && <Badge variant="success">Today</Badge>}
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
                    {r.nextVisit ? (
                      <span>
                        Next visit <strong className="font-semibold">{describeVisit(r.nextVisit, today)}</strong>
                        <span className="text-xs text-subtle">
                          {" "}
                          · {r.upcoming.length} planned
                          {r.nextVehicle ? ` · ${r.nextVehicle}` : ""}
                        </span>
                      </span>
                    ) : (
                      <span className="text-subtle">No visits planned</span>
                    )}
                  </div>
                  {(r.monthlyDay || r.nextMonthOverride) && (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {r.monthlyDay && <Badge variant="muted">Monthly on day {r.monthlyDay}</Badge>}
                      {r.nextMonthOverride && <Badge variant="success">
                        One-time visit / {describeVisit(r.nextMonthOverride, today)}
                      </Badge>}
                    </div>
                  )}
                  {/* Above the card's link overlay so the dropdown can be used. */}
                  <div className="relative z-10 grid gap-1">
                    <span className="text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">Route vehicle</span>
                    <RouteVehicleSelect key={`${r.id}-${r.vehicleId ?? ""}`} routeId={r.id} value={r.vehicleId} vehicles={vehicles} editable={manage} className="max-w-72" />
                    {r.vehicleId && r.daysWithoutVehicle > 0 && (
                      <span className="text-xs text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">
                        {r.daysWithoutVehicle} upcoming day{r.daysWithoutVehicle === 1 ? " has" : "s have"} no vehicle — the route&apos;s vehicle is on another route then.
                      </span>
                    )}
                  </div>
                  <dl className="grid gap-1.5 text-sm">
                    <div className="flex items-center gap-2">
                      <Users className="size-4 shrink-0 text-subtle" aria-hidden />
                      <dt className="sr-only">Customers</dt>
                      <dd>
                        <strong className="tabular-nums">{r.customerCount}</strong> customer{r.customerCount === 1 ? "" : "s"}
                        {r.customerCount > r.activeCount && <span className="text-xs text-subtle"> · {r.customerCount - r.activeCount} inactive</span>}
                      </dd>
                      {r.wholesaleCount > 0 && (
                        <dd className="flex items-center gap-1 text-xs text-subtle">
                          <Store className="size-3.5" aria-hidden />
                          {r.wholesaleCount} wholesale
                        </dd>
                      )}
                    </div>
                    {money && (
                      <div className="flex items-center gap-2">
                        <HandCoins className="size-4 shrink-0 text-subtle" aria-hidden />
                        <dt className="sr-only">Owing</dt>
                        <dd className={r.owing > 0.005 ? "font-semibold text-destructive tabular-nums" : "text-subtle"}>{r.owing > 0.005 ? `${formatMoney(r.owing)} owed` : "Nothing owed"}</dd>
                      </div>
                    )}
                  </dl>
                </CardContent>
                {manage && (
                  <div className="relative z-10 flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
                    <ChangeVisitButton route={r.id} name={r.name} today={today} visits={r.upcoming} />
                    <RouteFormButton
                      route={{ id: r.id, code: r.code, name: r.name, description: r.description, upcoming: r.upcoming }}
                      today={today}
                      variant="ghost"
                    />
                    <DeleteRouteButton id={r.id} name={r.name} customerCount={r.customerCount} />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {routes.length > 0 && !crewView && <RoutesCalendar month={month} today={today} routeOrder={routes.map((r) => r.id)} manage={manage} admin={user.role === "admin"} />}
    </>
  );
}
