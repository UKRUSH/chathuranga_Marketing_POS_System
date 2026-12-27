import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, CalendarDays, HandCoins, MapPin, Phone, Route as RouteIcon, Store, UserMinus, UserPlus, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, type Role } from "@/lib/auth/permissions";
import { getRoute, routeStops, routeVehicleOptions, routeVisitDates, routeVisitVehicles, vehicleBookings } from "@/lib/data/routes";
import { firstParam } from "@/lib/data/search";
import { formatDate, formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { listOrders } from "@/lib/data/orders";
import { sampleStatusCounts } from "@/lib/samples";
import { CUSTOMER_TYPES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { describeVisit } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { moveRouteStop, removeCustomerFromRoute } from "../actions";
import { DeleteRouteButton, RouteFormButton } from "../route-controls";
import { RouteVisitCalendar } from "../visit-calendar";
import { busyByDay, vehicleChoices } from "../vehicle-choices";
import { RouteVehicleSelect, VisitVehicleSelect, type VehicleChoice } from "../visit-vehicle-select";
import { routeDay } from "@/lib/data/route-day";
import { dayCandidates } from "@/lib/day-crew";
import { DayCrewEditor } from "./day-crew-editor";
import { DayTiles, LoadTable } from "./day-sheet";
import { TripMoneyCard } from "./trip-money";
import type { CurrentUser } from "@/lib/auth/dal";
import { ClipboardList, Printer } from "lucide-react";
import { AssignCustomersButton } from "./assign-dialog";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Route" };

type Props = PageProps<"/routes/[id]">;

const canSeeMoney = (role: Role) => can(role, "payments.view") || can(role, "payments.collect");

export default function RoutePage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <BackLink href="/routes" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-36 rounded-xl" />
            <CardSkeleton />
          </div>
        }
      >
        <RouteDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function RouteDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("routes.view", "customers.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getRoute(id);
  if (!data) notFound();
  const { route, createdByName } = data;
  const manage = can(user.role, "routes.manage");
  const canAddCustomer = manage && can(user.role, "customers.manage");
  const money = canSeeMoney(user.role);
  const today = todayIso();
  const [stops, visits, plannedVehicles, vehicleRows, routeOrderList] = await Promise.all([
    routeStops(route.id),
    routeVisitDates(route.id),
    routeVisitVehicles(route.id, today),
    routeVehicleOptions(),
    can(user.role, "orders.view") ? listOrders({ routeId: route.id, page: 1 }, user) : Promise.resolve({ total: 0 }),
  ]);
  const showSamples = can(user.role,"samples.manage");
  const orderCount = routeOrderList.total;
  const sampleCount = showSamples ? Object.values(await sampleStatusCounts({ route: route.id }, true)).reduce((a, b) => a + (b ?? 0), 0) : 0;
  const upcoming = visits.filter((d) => d >= today);
  const bookings = await vehicleBookings(upcoming);
  const plan = Object.fromEntries(plannedVehicles.map((p) => [p.date, p.vehicleId]));
  const vehicles = vehicleChoices(vehicleRows);
  const daysWithoutVehicle = plannedVehicles.filter((p) => !p.vehicleId).length;
  const nextVisit = upcoming[0] ?? null;
  const now = requestTime();
  const active = stops.filter((s) => s.isActive).length;
  const owed = stops.reduce((sum, s) => sum + Math.max(s.balance, 0), 0);
  const owingCount = stops.filter((s) => s.balance > 0.005).length;

  const tiles = [
    { label: "Customers", value: String(stops.length), icon: Users },
    { label: "Active", value: String(active), icon: Store },
    { label: upcoming.length ? `Next visit · ${upcoming.length} planned` : "Next visit", value: describeVisit(nextVisit, today) ?? "None planned", icon: CalendarDays },
    money
      ? { label: owingCount ? `Owed by ${owingCount} customer${owingCount === 1 ? "" : "s"}` : "Owed", value: owed > 0.005 ? formatMoney(owed) : "Nothing", icon: HandCoins }
      : { label: "Wholesale", value: String(stops.filter((s) => s.type === "wholesale").length), icon: Store },
  ];

  return (
    <>
      {firstParam(sp.added) && <Alert variant="success">New customer saved and added as the last stop on this route.</Alert>}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <RouteIcon className="size-7" aria-hidden />
            </span>
            <div className="grid min-w-0 gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-foreground/8 px-2 py-0.5 font-mono text-xs font-semibold text-subtle">{route.code}</span>
                <h1 className="text-2xl font-extrabold tracking-tight">{route.name}</h1>
                {nextVisit === today && <Badge variant="success">Runs today</Badge>}
              </div>
              {route.description && <p className="max-w-2xl text-sm whitespace-pre-line text-subtle">{route.description}</p>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-subtle">
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold tracking-[0.06em] uppercase">Vehicle</span>
                  <RouteVehicleSelect key={route.vehicleId ?? "none"} routeId={route.id} value={route.vehicleId} vehicles={vehicles} editable={manage} className="w-60" />
                  {route.vehicleId && daysWithoutVehicle > 0 && (
                    <span className="text-xs text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">
                      {daysWithoutVehicle} upcoming day{daysWithoutVehicle === 1 ? "" : "s"} without a vehicle
                    </span>
                  )}
                </span>
                <span>
                  Created {formatDate(route.createdAt)}
                  {createdByName ? ` by ${createdByName}` : ""}
                </span>
              </div>
            </div>
          </div>
          {manage && (
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {canAddCustomer && (
                <Link href={`/customers/new?route=${route.id}`} className={buttonVariants({ size: "sm" })}>
                  <UserPlus /> New customer
                </Link>
              )}
              <AssignCustomersButton routeId={route.id} routeName={route.name} />
              <RouteFormButton today={today} route={{ id: route.id, code: route.code, name: route.name, description: route.description, upcoming }} />
              <DeleteRouteButton id={route.id} name={route.name} customerCount={stops.length} goToList />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(({ label, value, icon: Icon }) => (
          <Card key={label} className="animate-in">
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 leading-tight">
                <span className="text-lg font-extrabold break-words tabular-nums">{value}</span>
                <span className="text-xs text-subtle">{label}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <DaySheetCard
        routeId={route.id}
        visits={visits}
        today={today}
        asked={firstParam(sp.day)}
        manage={manage}
        crewManage={can(user.role, "delivery.manage")}
        user={user}
        vehicles={vehicles}
        busy={busyByDay(bookings, route.id)}
      />

      <Card className="animate-in">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle className="flex items-center gap-2">
            <CalendarDays className="size-4 text-primary" aria-hidden /> Visit calendar
          </CardTitle>
          <CardDescription>The days this route runs.</CardDescription>
        </CardHeader>
        <CardContent>
          <RouteVisitCalendar
            routeId={route.id}
            dates={visits}
            today={today}
            manage={manage}
            vehicles={vehicles}
            plan={plan}
            busy={busyByDay(bookings, route.id)}
          />
        </CardContent>
      </Card>

      {(can(user.role, "orders.view") || showSamples) && (
        <Card id="route-orders" className="animate-in">
          <CardHeader className="pb-3 sm:pb-3">
            <CardTitle>Orders and samples</CardTitle>
            <CardDescription>The orders and the samples of this route&apos;s stops, on the Orders and samples pages.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {can(user.role, "orders.view") && (
              <Link href={`/orders?route=${route.id}&status=all`} className="surface-muted flex items-center justify-between gap-3 rounded-xl p-4 hover:bg-accent">
                <span className="grid"><span className="text-2xl font-extrabold tabular-nums">{orderCount}</span><span className="text-sm text-subtle">Orders on this route</span></span>
                <span className={buttonVariants({ size: "sm" })}>Open orders</span>
              </Link>
            )}
            {showSamples && (
              <Link href={`/orders/samples?route=${route.id}`} className="surface-muted flex items-center justify-between gap-3 rounded-xl p-4 hover:bg-accent">
                <span className="grid"><span className="text-2xl font-extrabold tabular-nums">{sampleCount}</span><span className="text-sm text-subtle">Samples given on this route</span></span>
                <span className={buttonVariants({ size: "sm" })}>Open samples</span>
              </Link>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>Stops</CardTitle>
          <CardDescription>In visiting order. Open a customer to see their full profile.{manage ? " Use the arrows to change the order." : ""}</CardDescription>
        </CardHeader>
        {stops.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No customers on this route yet"
            description={manage ? "Add a brand-new customer, or pick customers you already have." : "An administrator can add customers to this route."}
            action={
              manage ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {canAddCustomer && (
                    <Link href={`/customers/new?route=${route.id}`} className={buttonVariants({ size: "sm" })}>
                      <UserPlus /> New customer
                    </Link>
                  )}
                  <AssignCustomersButton routeId={route.id} routeName={route.name} />
                </div>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Stop · customer</TH>
                <TH>Phone</TH>
                <TH>Address</TH>
                <TH>Type</TH>
                <TH>Last order</TH>
                {money && <TH className="text-right">Balance</TH>}
                {manage && (
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {stops.map((s, i) => {
                const name = s.businessName ?? s.name;
                const over = s.creditLimit > 0 && s.balance > s.creditLimit + 0.005;
                return (
                  <TR key={s.id} className={cn(!s.isActive && "opacity-60")}>
                    <TD>
                      <div className="flex min-w-52 items-center gap-3">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-bold text-primary tabular-nums" title={`Stop ${i + 1}`}>
                          {i + 1}
                        </span>
                        <div className="grid min-w-0 leading-tight">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Link href={`/customers/${s.id}`} className="font-semibold hover:text-primary">
                              {name}
                            </Link>
                            {!s.isActive && <Badge variant="muted">Inactive</Badge>}
                          </span>
                          <span className="text-xs text-subtle">
                            {s.businessName ? `${s.name} · ` : ""}
                            <span className="font-mono">{s.code}</span>
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                        <Phone className="size-3.5" aria-hidden />
                        {formatPhone(s.phone)}
                      </a>
                    </TD>
                    <TD className="text-sm">
                      <div className="grid max-w-64 leading-tight">
                        <span className="truncate" title={s.address ?? undefined}>
                          {s.address ?? <span className="text-subtle">—</span>}
                        </span>
                        {s.areaName && (
                          <span className="inline-flex items-center gap-1 text-xs text-subtle">
                            <MapPin className="size-3" aria-hidden />
                            {s.areaName}
                          </span>
                        )}
                      </div>
                    </TD>
                    <TD className="text-sm whitespace-nowrap">{CUSTOMER_TYPES[s.type]}</TD>
                    <TD className="text-xs whitespace-nowrap text-subtle">{s.lastOrderAt ? formatRelative(s.lastOrderAt, now) : "Never"}</TD>
                    {money && (
                      <TD className="text-right whitespace-nowrap tabular-nums">
                        {s.balance > 0.005 ? (
                          <span className={cn("font-semibold", over && "text-destructive")} title={over ? "Over credit limit" : undefined}>
                            {formatMoney(s.balance)}
                          </span>
                        ) : s.balance < -0.005 ? (
                          <span className="text-xs text-subtle">{formatMoney(-s.balance)} credit</span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </TD>
                    )}
                    {manage && (
                      <TD>
                        <div className="flex justify-end gap-1">
                          <ActionButton variant="ghost" size="icon-sm" action={moveRouteStop.bind(null, route.id, s.id, "up")} className={cn(i === 0 && "invisible")}>
                            <ArrowUp />
                            <span className="sr-only">Move {name} earlier</span>
                          </ActionButton>
                          <ActionButton
                            variant="ghost"
                            size="icon-sm"
                            action={moveRouteStop.bind(null, route.id, s.id, "down")}
                            className={cn(i === stops.length - 1 && "invisible")}
                          >
                            <ArrowDown />
                            <span className="sr-only">Move {name} later</span>
                          </ActionButton>
                          <ActionButton
                            variant="ghost"
                            size="icon-sm"
                            className="text-destructive hover:bg-destructive/8 hover:text-destructive"
                            action={removeCustomerFromRoute.bind(null, route.id, s.id)}
                            confirm={{
                              title: `Remove ${name} from "${route.name}"?`,
                              description: "The customer and all their history are kept — they just won't be on this route.",
                              confirmLabel: "Remove from route",
                              destructive: true,
                            }}
                          >
                            <UserMinus />
                            <span className="sr-only">Remove {name} from route</span>
                          </ActionButton>
                        </div>
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

/* ---------------- Day sheet: vehicle, crew and what to load for one visit day ---------------- */

async function DaySheetCard({ routeId, visits, today, asked, manage, crewManage, vehicles, busy, user }: {
  routeId: string; visits: string[]; today: string; asked: string; manage: boolean; crewManage: boolean;
  vehicles: VehicleChoice[]; busy: Record<string, Record<string, string>>; user: CurrentUser;
}) {
  if (!visits.length) return null;
  const date = visits.includes(asked) ? asked : visits.find((d) => d >= today) ?? visits[visits.length - 1];
  const day = await routeDay(routeId, date);
  if (!day) return null;
  const editable = crewManage && !!day.vehicle?.isActive && date >= today;
  const candidates = editable ? await dayCandidates(date) : [];
  const near = visits.filter((d) => d >= addDays(today, -31) && d <= addDays(today, 62));
  if (!near.includes(date)) near.push(date);
  near.sort();
  return (
    <>
    <Card id="day-sheet" className="animate-in overflow-hidden">
      <CardHeader className="pb-3 sm:pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2"><ClipboardList className="size-4 text-primary" aria-hidden /> Day sheet</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <form action={`/routes/${routeId}#day-sheet`} className="flex gap-2">
              <select name="day" defaultValue={date} key={date} aria-label="Visit day" className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                {near.map((d) => <option key={d} value={d}>{formatDate(d)}{d === today ? " (today)" : ""}</option>)}
              </select>
              <button className={buttonVariants({ size: "sm", variant: "outline" })}>Show</button>
            </form>
            <Link href={`/routes/${routeId}/day?date=${date}`} className={buttonVariants({ size: "sm" })}><Printer /> Load sheet &amp; report</Link>
          </div>
        </div>
        <CardDescription>The vehicle and crew for {formatDate(date)}, and everything to load: the deliveries plus the samples issued that day.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <span className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Vehicle for this day</span>
          {manage && date >= today
            ? <VisitVehicleSelect key={day.vehicle?.id ?? "none"} routeId={routeId} date={date} value={day.vehicle?.id ?? null} vehicles={vehicles} busy={busy[date] ?? {}} editable className="w-64" />
            : <span className="font-mono font-semibold">{day.vehicle?.registrationNo ?? "—"}</span>}
          {!day.vehicle && <p className="text-sm text-destructive">Choose a vehicle for this day to set its crew.</p>}
        </div>
        {day.vehicle && (
          <div className="grid gap-2">
            <span className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Crew for {formatDate(date)} on {day.vehicle.registrationNo}</span>
            <DayCrewEditor vehicleId={day.vehicle.id} plate={day.vehicle.registrationNo} date={date} custom={day.customCrew}
              members={day.crew.map((m) => ({ employeeId: m.employeeId, fullName: m.fullName, phone: m.phone, role: m.role }))}
              candidates={candidates} editable={editable} />
          </div>
        )}
        <DayTiles day={day} />
      </CardContent>
      <LoadTable day={day} />
    </Card>
    {/* The day's trip money: the team leader adds fuel / food / other expenses here. */}
    {day.vehicle && date <= today && <TripMoneyCard vehicleId={day.vehicle.id} plate={day.vehicle.registrationNo} date={date} user={user} />}
    </>
  );
}

function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
