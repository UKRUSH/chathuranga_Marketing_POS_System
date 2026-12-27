import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { ClipboardList, PackageOpen, Truck, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { BackLink } from "@/components/back-link";
import { DocFooter, DocHeader, DocPanels, DocSignatures } from "@/components/print-document";
import { fullTripReport, type FullTripReport } from "@/lib/data/trip-report";
import { TripDetail, TripDetailPrint } from "./trip-detail";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { routeDay, type RouteDay } from "@/lib/data/route-day";
import { firstParam } from "@/lib/data/search";
import { tripMoney } from "@/lib/data/trips";
import { getDb, schema } from "@/lib/db";
import { DELIVERY_STATUS, TEAM_ROLES } from "@/lib/delivery-labels";
import { Badge } from "@/components/ui/badge";
import { addDaysIso, formatDate, formatMoney, todayIso } from "@/lib/format";

export const metadata: Metadata = { title: "Trips report" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Money = NonNullable<Awaited<ReturnType<typeof tripMoney>>>;

export default function Page(props: Props) {
  return (
    <div className="grid gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <TripsReport {...props} />
      </Suspense>
    </div>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

async function TripsReport({ searchParams }: Props) {
  const user = await requireUser();
  if (user.role !== "admin") return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const asked = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const db = await getDb();
  const visits = await db
    .select({ routeId: schema.routeVisits.routeId })
    .from(schema.routeVisits)
    .innerJoin(schema.routes, eq(schema.routes.id, schema.routeVisits.routeId))
    .where(eq(schema.routeVisits.visitDate, date))
    .orderBy(asc(schema.routes.code));
  const days = (await Promise.all(visits.map((v) => routeDay(v.routeId, date)))).filter((x): x is RouteDay => !!x);
  // Money is per vehicle and day (all its routes), so count each vehicle once.
  const vehicleIds = [...new Set(days.flatMap((d) => (d.vehicle ? [d.vehicle.id] : [])))];
  const money = new Map<string, Money>();
  for (const id of vehicleIds) {
    const m = await tripMoney(id, date);
    if (m) money.set(id, m);
  }
  // The full trip of each vehicle (as on its daily report).
  const trips = (await Promise.all(vehicleIds.map((id) => fullTripReport(id, date)))).filter((x): x is FullTripReport => !!x);
  const shown = new Set<string>();
  const rows = days.map((d) => {
    const done = d.deliveries.filter((x) => x.status === "delivered" || x.status === "partially_delivered").length;
    const failed = d.deliveries.filter((x) => x.status === "failed").length;
    const open = d.deliveries.length - done - failed;
    const m = d.vehicle && !shown.has(d.vehicle.id) ? money.get(d.vehicle.id) ?? null : null;
    if (d.vehicle) shown.add(d.vehicle.id);
    return { d, done, failed, open, m, sharedVehicle: !!d.vehicle && !m && money.has(d.vehicle.id) };
  });
  const sum = (f: (m: Money) => number) => round2([...money.values()].reduce((s, m) => s + f(m), 0));
  const totals = {
    deliveries: rows.reduce((s, r) => s + r.d.deliveries.length, 0),
    done: rows.reduce((s, r) => s + r.done, 0),
    failed: rows.reduce((s, r) => s + r.failed, 0),
    samples: rows.reduce((s, r) => s + r.d.samples.length, 0),
    delivered: sum((m) => m.delivered), pos: sum((m) => m.pos), income: sum((m) => m.income),
    collected: sum((m) => m.collected), expenses: sum((m) => m.expenses), net: sum((m) => m.net),
  };
  const crewText = (d: RouteDay) => (d.crew.length ? d.crew.map((m) => `${TEAM_ROLES[m.role]}: ${m.fullName}`).join(", ") : "No crew");

  return (
    <>
      <BackLink href="/routes#calendar" />
      <Card className="animate-in">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <p className="text-xs font-bold tracking-wider text-primary uppercase">Trips report · admin</p>
              <CardTitle className="text-2xl">{formatDate(date)}{date === today ? " (today — still running)" : ""}</CardTitle>
              <CardDescription>Every route that ran that day: its vehicle and crew, deliveries, samples, money taken and the trip expenses.</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form action="/routes/trips" className="flex gap-2">
                <Input type="date" name="date" defaultValue={date} max={today} key={date} aria-label="Day" />
                <Button type="submit" variant="outline" size="sm">Show</Button>
              </form>
              <Link href={`/routes/trips?date=${addDaysIso(date, -1)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>← Day before</Link>
              {addDaysIso(date, 1) <= today && <Link href={`/routes/trips?date=${addDaysIso(date, 1)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>Day after →</Link>}
              <PrintButton label="Print report" variant="primary" />
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          {[
            { label: "Trips", value: String(rows.length) },
            { label: "Delivered", value: `${totals.done} / ${totals.deliveries}` },
            { label: "Samples given", value: String(totals.samples) },
            { label: "Income", value: formatMoney(totals.income) },
            { label: "Expenses", value: formatMoney(totals.expenses) },
            { label: "Income − expenses", value: formatMoney(totals.net) },
          ].map((x) => (
            <span key={x.label} className="surface-muted grid rounded-lg px-3 py-2">
              <span className="text-[11px] text-subtle">{x.label}</span>
              <span className="text-lg font-extrabold tabular-nums">{x.value}</span>
            </span>
          ))}
        </CardContent>
      </Card>

      {rows.length === 0 ? (
        <Card><EmptyState icon={Truck} title={`No trips on ${formatDate(date)}`} description="No route ran that day." /></Card>
      ) : (
        <Card className="animate-in overflow-hidden">
          <Table aria-label="Trips">
            <THead>
              <TR>
                <TH>Route · vehicle · crew</TH>
                <TH className="text-right">Orders</TH>
                <TH className="text-right">Deliveries</TH>
                <TH className="text-right">Samples</TH>
                <TH className="text-right">Delivered value</TH>
                <TH className="text-right">POS sales</TH>
                <TH className="text-right">Collected</TH>
                <TH className="text-right">Expenses</TH>
                <TH className="text-right">Net</TH>
                <TH className="text-right"><span className="sr-only">Open</span></TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ d, done, failed, open, m, sharedVehicle }) => (
                <TR key={d.route.id}>
                  <TD>
                    <Link href={`/routes/${d.route.id}`} className="font-semibold hover:text-primary"><span className="font-mono text-xs text-subtle">{d.route.code}</span> {d.route.name}</Link>
                    <span className="block font-mono text-xs">{d.vehicle?.registrationNo ?? "No vehicle"}</span>
                    <span className="block max-w-72 text-xs text-subtle">{crewText(d)}</span>
                  </TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">
                    <strong>{d.deliveries.length + d.waiting.length}</strong>
                    {d.waiting.length > 0 && <span className="block text-xs text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">{d.waiting.length} not on a delivery yet</span>}
                  </TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">
                    <strong>{done} / {d.deliveries.length}</strong>
                    {failed > 0 && <span className="block text-xs text-destructive">{failed} failed</span>}
                    {open > 0 && <span className="block text-xs text-subtle">{open} not finished</span>}
                  </TD>
                  <TD className="text-right tabular-nums">{d.samples.length || "—"}</TD>
                  {m ? (
                    <>
                      <TD className="text-right tabular-nums">{formatMoney(m.delivered)}</TD>
                      <TD className="text-right tabular-nums">{m.pos ? formatMoney(m.pos) : "—"}</TD>
                      <TD className="text-right tabular-nums">{formatMoney(m.collected)}</TD>
                      <TD className="text-right tabular-nums">{m.expenses ? formatMoney(m.expenses) : "—"}</TD>
                      <TD className={`text-right font-bold tabular-nums ${m.net < 0 ? "text-destructive" : ""}`}>{formatMoney(m.net)}</TD>
                    </>
                  ) : (
                    <TD colSpan={5} className="text-center text-xs text-subtle">{sharedVehicle ? "Same vehicle as above — money counted there" : "No vehicle"}</TD>
                  )}
                  <TD className="text-right">
                    <div className="flex justify-end gap-1">
                      <Link href={`/routes/${d.route.id}/day?date=${date}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} title="Load sheet"><ClipboardList /><span className="sr-only">Load sheet</span></Link>
                      <Link href={`/routes/${d.route.id}/day/return?date=${date}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} title="Unload check"><PackageOpen /><span className="sr-only">Unload check</span></Link>
                      {d.vehicle && <Link href={`/vehicles/${d.vehicle.id}/daily-report?date=${date}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} title="Daily trip report"><Wallet /><span className="sr-only">Daily trip report</span></Link>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
            <tfoot className="border-t-2 border-border bg-[var(--surface-muted-bg)]">
              <TR>
                <TD className="font-bold">Total</TD>
                <TD className="text-right font-bold tabular-nums">{rows.reduce((s, r) => s + r.d.deliveries.length + r.d.waiting.length, 0)}</TD>
                <TD className="text-right font-bold tabular-nums">{totals.done} / {totals.deliveries}</TD>
                <TD className="text-right font-bold tabular-nums">{totals.samples}</TD>
                <TD className="text-right font-bold tabular-nums">{formatMoney(totals.delivered)}</TD>
                <TD className="text-right font-bold tabular-nums">{formatMoney(totals.pos)}</TD>
                <TD className="text-right font-bold tabular-nums">{formatMoney(totals.collected)}</TD>
                <TD className="text-right font-bold tabular-nums">{formatMoney(totals.expenses)}</TD>
                <TD className="text-right font-extrabold tabular-nums">{formatMoney(totals.net)}</TD>
                <TD />
              </TR>
            </tfoot>
          </Table>
        </Card>
      )}

      {rows.some((r) => r.d.deliveries.length + r.d.waiting.length + r.d.samples.length > 0) && (
        <>
          <h2 className="mt-2 text-lg font-extrabold">Orders and samples per route</h2>
          {rows.filter((r) => r.d.deliveries.length + r.d.waiting.length + r.d.samples.length > 0).map(({ d }) => (
            <Card key={d.route.id} className="animate-in overflow-hidden">
              <CardHeader className="pb-3 sm:pb-3">
                <CardTitle className="text-base"><span className="font-mono text-xs text-subtle">{d.route.code}</span> {d.route.name} · <span className="font-mono">{d.vehicle?.registrationNo ?? "No vehicle"}</span></CardTitle>
              </CardHeader>
              {d.deliveries.length + d.waiting.length > 0 && (
                <Table aria-label={`Orders · ${d.route.code}`}>
                  <THead><TR><TH>Order</TH><TH>Customer</TH><TH>Products</TH><TH>Status</TH><TH className="text-right">Collect / collected</TH></TR></THead>
                  <TBody>
                    {d.deliveries.map((x) => (
                      <TR key={x.id}>
                        <TD><Link href={`/orders/${x.orderId}`} className="font-mono text-primary">{x.orderNumber}</Link><span className="block font-mono text-xs text-subtle">{x.number}</span></TD>
                        <TD>{x.shop ?? x.customer}</TD>
                        <TD className="text-xs">{x.packageLabel && <div className="font-semibold">{x.packageLabel}</div>}{x.items.map((i, n) => <div key={n}>{i.name} × {i.quantity} {i.unit}</div>)}</TD>
                        <TD><Badge variant={DELIVERY_STATUS[x.status].variant}>{DELIVERY_STATUS[x.status].label}</Badge></TD>
                        <TD className="text-right tabular-nums">{formatMoney(x.status === "delivered" || x.status === "partially_delivered" ? x.collected : x.payment.toCollect)}</TD>
                      </TR>
                    ))}
                    {d.waiting.map((w) => (
                      <TR key={w.orderId}>
                        <TD><Link href={`/orders/${w.orderId}`} className="font-mono text-primary">{w.number}</Link></TD>
                        <TD>{w.shop ?? w.customer}</TD>
                        <TD className="text-xs">{w.items.map((i, n) => <div key={n}>{i.name} × {i.quantity} {i.unit}</div>)}</TD>
                        <TD><Badge variant="warning">Not on a delivery yet</Badge></TD>
                        <TD />
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
              {d.samples.length > 0 && (
                <Table aria-label={`Samples · ${d.route.code}`}>
                  <THead><TR><TH>Sample</TH><TH>Customer</TH><TH>Package &amp; products</TH><TH>Delivered</TH></TR></THead>
                  <TBody>
                    {d.samples.map((x) => (
                      <TR key={x.id}>
                        <TD className="font-mono font-semibold">SMP-{x.number}</TD>
                        <TD>{x.customer.shop || x.customer.name}</TD>
                        <TD className="text-xs"><div className="font-semibold">{x.packageName}</div>{x.lines.map((l) => <div key={l.productId}>{l.name} × {l.quantity} {l.unit}</div>)}</TD>
                        <TD>{x.deliveredAt ? <Badge variant="success">Delivered</Badge> : <Badge variant="warning">Not yet</Badge>}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </Card>
          ))}
        </>
      )}

      {trips.length > 0 && (
        <>
          <h2 className="mt-2 text-lg font-extrabold">Full report per vehicle</h2>
          {trips.map((t) => <TripDetail key={t.vehicle.id} trip={t} date={date} />)}
        </>
      )}

      <PrintPortal>
        <PrintPage>
          <DocHeader title="Trips report" number={formatDate(date)} lines={[`${rows.length} trips`]} />
          <DocPanels panels={[
            { title: "Deliveries", lines: [`${totals.done} delivered of ${totals.deliveries}`, `${totals.failed} failed`, `${totals.samples} samples given`] },
            { title: "Money", lines: [`Income ${formatMoney(totals.income)}`, `Collected ${formatMoney(totals.collected)}`, `Expenses ${formatMoney(totals.expenses)}`, `Net ${formatMoney(totals.net)}`] },
          ]} />
          <table className="doc-table">
            <thead><tr><th>Route / vehicle / crew</th><th className="num">Delivered</th><th className="num">Samples</th><th className="num">Income</th><th className="num">Collected</th><th className="num">Expenses</th><th className="num">Net</th></tr></thead>
            <tbody>
              {rows.map(({ d, done, m }) => (
                <tr key={d.route.id}>
                  <td><span className="font-semibold">{d.route.code} {d.route.name}</span><span className="sub">{d.vehicle?.registrationNo ?? "No vehicle"} · {crewText(d)}</span></td>
                  <td className="num">{done} / {d.deliveries.length}</td>
                  <td className="num">{d.samples.length}</td>
                  <td className="num">{m ? formatMoney(m.income) : "—"}</td>
                  <td className="num">{m ? formatMoney(m.collected) : "—"}</td>
                  <td className="num">{m ? formatMoney(m.expenses) : "—"}</td>
                  <td className="num font-bold">{m ? formatMoney(m.net) : "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total</td><td className="num">{totals.done} / {totals.deliveries}</td><td className="num">{totals.samples}</td><td className="num">{formatMoney(totals.income)}</td><td className="num">{formatMoney(totals.collected)}</td><td className="num">{formatMoney(totals.expenses)}</td><td className="num font-extrabold">{formatMoney(totals.net)}</td></tr></tfoot>
          </table>
          {trips.map((t) => <TripDetailPrint key={t.vehicle.id} trip={t} />)}
          <DocSignatures items={["Team leaders", "Checked by (admin)"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
