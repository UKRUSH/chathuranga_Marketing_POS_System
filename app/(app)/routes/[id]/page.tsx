import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, CalendarDays, HandCoins, MapPin, Phone, Route as RouteIcon, Store, UserMinus, UserPlus, Users } from "lucide-react";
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
import { routeOrders } from "@/lib/data/orders";
import { CUSTOMER_TYPES, ORDER_STATUS } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { describeVisit } from "@/lib/route-labels";
import { cn } from "@/lib/utils";
import { moveRouteStop, removeCustomerFromRoute } from "../actions";
import { DeleteRouteButton, RouteFormButton } from "../route-controls";
import { RouteVisitCalendar } from "../visit-calendar";
import { busyByDay, vehicleChoices } from "../vehicle-choices";
import { RouteVehicleSelect } from "../visit-vehicle-select";
import { AssignCustomersButton } from "./assign-dialog";

export const metadata: Metadata = { title: "Route" };

type Props = PageProps<"/routes/[id]">;

const canSeeMoney = (role: Role) => can(role, "payments.view") || can(role, "payments.collect");

export default function RoutePage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/routes" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Routes
      </Link>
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
  const { user, allowed } = await authorize("customers.view");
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
  const [stops, visits, plannedVehicles, vehicleRows, activity] = await Promise.all([
    routeStops(route.id),
    routeVisitDates(route.id),
    routeVisitVehicles(route.id, today),
    routeVehicleOptions(),
    routeOrders(route, user),
  ]);
  const showSamples = can(user.role,"samples.manage");
  const dates = Array.from(new Set([...activity.orders, ...activity.unlinked].map(row => row.date))).sort().reverse();
  const selected = firstParam(sp.date);
  const day = selected && dates.includes(selected) ? selected : "";
  const orders = activity.orders.filter(row => !day || row.date === day);
  const samples = activity.unlinked.filter(row => !day || row.date === day);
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

      {(can(user.role,"orders.view") || showSamples) && <Card id="route-orders" className="overflow-hidden">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Route orders ({orders.length})</CardTitle>
            <form action={"/routes/"+route.id+"#route-orders"} className="flex items-center gap-2">
              <select aria-label="Filter by date" name="date" defaultValue={day} key={day}
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <option value="">All dates</option>
                {dates.map(date=><option key={date} value={date}>{formatDate(date)}</option>)}
              </select>
              <button className={buttonVariants({size:"sm"})}>Apply</button>
            </form>
          </div>
          <CardDescription>Orders by delivery date{showSamples && " and unassigned samples by issue date"}. Monthly rows show the delivery month and plan length{money && ", with the full plan total and current balance"}.</CardDescription>
        </CardHeader>
        {orders.length ? <Table>
          <THead><TR>
            <TH>Delivery date</TH><TH>Order ID</TH><TH>Customer</TH>
            {showSamples && <TH>Sample</TH>}<TH>Status</TH><TH className="text-center">Months</TH>
            {money && <><TH className="text-right">Total</TH><TH className="text-right">Remaining</TH></>}
          </TR></THead>
          <TBody>{orders.map(row=><TR key={row.id}>
            <TD className="whitespace-nowrap">{formatDate(row.date)}</TD>
            <TD><Link className="whitespace-nowrap font-semibold text-primary" href={"/orders/"+row.id}>{row.number}</Link></TD>
            <TD>{row.shop || row.customer}</TD>
            {showSamples && <TD>{row.sampleId ?
              <Link href={"/samples?id="+row.sampleId} className="text-primary">SMP-{row.sample}
                <span className="block text-xs text-subtle">{row.packageName} / {formatDate(row.issued)}</span>
              </Link> : "-"}</TD>}
            <TD><Badge variant={ORDER_STATUS[row.status].variant}>{ORDER_STATUS[row.status].label}</Badge></TD>
            <TD className="text-center whitespace-nowrap tabular-nums">
              {row.monthIndex ? <span aria-label={`Month ${row.monthIndex} of ${row.months}`}>
                <strong>{row.monthIndex}</strong> / {row.months}
              </span> : row.months}
            </TD>
            {money && <><TD className="text-right whitespace-nowrap tabular-nums">{formatMoney(row.total)}</TD>
              <TD className="text-right font-semibold whitespace-nowrap tabular-nums">{row.remaining === undefined ? "-" : formatMoney(row.remaining)}</TD></>}
          </TR>)}</TBody>
        </Table> : <CardContent>No orders found.</CardContent>}
        {samples.length > 0 && <CardContent className="grid gap-2 pt-4">
          <strong>Samples awaiting an order ({samples.length})</strong>
          {samples.map(row=><Link key={row.id} href={"/samples?id="+row.id}
            className="flex flex-wrap gap-3 border-t border-border py-2 text-sm">
            <span>{formatDate(row.date)}</span><strong className="text-primary">SMP-{row.number}</strong>
            <span>{row.shop || row.customer}</span><span className="text-subtle">{row.packageName}</span>
          </Link>)}
        </CardContent>}
      </Card>}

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
