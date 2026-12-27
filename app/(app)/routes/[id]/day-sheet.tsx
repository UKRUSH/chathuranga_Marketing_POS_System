import Link from "next/link";
import { Banknote, Boxes, Gift, PackageCheck, Truck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DocFooter, DocHeader, DocPanels, DocSignatures } from "@/components/print-document";
import { PrintPage } from "@/components/print-portal";
import type { RouteDay } from "@/lib/data/route-day";
import { DELIVERY_STATUS, TEAM_ROLES, VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";

/** Count tiles for a route day. */
export function DayTiles({ day }: { day: RouteDay }) {
  const tiles = [
    { label: "Products to load", value: String(day.combined.length), icon: Boxes },
    { label: `Deliveries${day.loaded ? ` · ${day.loaded} loaded` : ""}`, value: String(day.deliveries.length), icon: PackageCheck },
    { label: "Samples issued", value: String(day.samples.length), icon: Gift },
    { label: day.collected ? `To collect · ${formatMoney(day.collected)} collected` : "To collect", value: formatMoney(day.toCollect), icon: Banknote },
    { label: "Crew", value: String(day.crew.length), icon: Users },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {tiles.map(({ label, value, icon: Icon }) => (
        <div key={label} className="surface-muted flex items-center gap-3 rounded-xl p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary"><Icon className="size-4" aria-hidden /></span>
          <span className="grid leading-tight"><span className="text-xl font-extrabold tabular-nums">{value}</span><span className="text-xs text-subtle">{label}</span></span>
        </div>
      ))}
    </div>
  );
}

/** Crew of the day's vehicle, by role. */
export function DayCrew({ day, vehicleOnly = false }: { day: RouteDay; vehicleOnly?: boolean }) {
  if (!day.vehicle) return <p className="text-sm text-destructive">No vehicle for this day yet.</p>;
  return (
    <div className="grid gap-1 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <Truck className="size-4 text-primary" aria-hidden />
        <Link href={`/vehicles/${day.vehicle.id}`} className="font-mono font-semibold hover:text-primary">{day.vehicle.registrationNo}</Link>
        <Badge variant={VEHICLE_STATUS[day.vehicle.status].variant}>{VEHICLE_STATUS[day.vehicle.status].label}</Badge>
        {!day.vehicle.isActive && <Badge variant="destructive">Deactivated</Badge>}
        <Badge variant={day.customCrew ? "warning" : "muted"}>{day.customCrew ? "Crew set for this day" : "Regular crew"}</Badge>
      </p>
      {vehicleOnly ? null : day.crew.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {day.crew.map((m) => (
            <li key={m.employeeId}><span className="text-subtle">{TEAM_ROLES[m.role]}:</span> <strong>{m.fullName}</strong>{m.phone ? <span className="text-subtle"> · {formatPhone(m.phone)}</span> : null}</li>
          ))}
        </ul>
      ) : <p className="text-destructive">No crew for this day yet — the office adds it on the route&apos;s day sheet (or on this load sheet).</p>}
    </div>
  );
}

/** The load list: every product with order and sample quantities, and the total to load. */
export function LoadTable({ day, big = false }: { day: RouteDay; big?: boolean }) {
  if (!day.combined.length) return <CardContent className="text-sm text-subtle">Nothing to load for this day yet.</CardContent>;
  return (
    <Table aria-label="Products to load">
      <THead>
        <TR>
          <TH>Product</TH>
          <TH className="text-right">For orders</TH>
          <TH className="text-right">Samples</TH>
          <TH className="text-right">Total to load</TH>
          <TH className="text-right">Drops</TH>
        </TR>
      </THead>
      <TBody>
        {day.combined.map((x) => (
          <TR key={x.productId + x.unit}>
            <TD><strong>{x.name}</strong>{x.sku && <span className="block font-mono text-xs text-subtle">{x.sku}</span>}</TD>
            <TD className="text-right tabular-nums">{x.orders ? formatQty(x.orders, x.unit) : "—"}</TD>
            <TD className="text-right tabular-nums">{x.samples ? formatQty(x.samples, x.unit) : "—"}</TD>
            <TD className={cn("text-right font-extrabold tabular-nums text-primary", big ? "text-2xl" : "text-lg")}>{formatQty(x.quantity, x.unit)}</TD>
            <TD className="text-right tabular-nums text-subtle">{x.drops}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** The full screen report: load list, drops, samples, orders waiting. */
export function DaySections({ day }: { day: RouteDay }) {
  return (
    <>
      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><Boxes className="size-4 text-primary" aria-hidden /> Load list</CardTitle>
          <CardDescription>Everything the vehicle takes out on {formatDate(day.date)}: the products for the deliveries plus the samples issued.</CardDescription>
        </CardHeader>
        <LoadTable day={day} big />
      </Card>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><PackageCheck className="size-4 text-primary" aria-hidden /> Drops ({day.deliveries.length})</CardTitle>
          <CardDescription>In stop order.</CardDescription>
        </CardHeader>
        {day.deliveries.length ? (
          <Table aria-label="Drops">
            <THead><TR><TH>Stop</TH><TH>Customer &amp; address</TH><TH>Delivery</TH><TH>Package &amp; products</TH><TH className="text-right">Payment</TH></TR></THead>
            <TBody>
              {day.deliveries.map((x) => (
                <TR key={x.id}>
                  <TD className="tabular-nums">{x.stop ?? "—"}</TD>
                  <TD><strong>{x.shop ?? x.customer}</strong><span className="block text-xs text-subtle">{x.code} · {formatPhone(x.phone)}</span><span className="block max-w-64 text-xs text-subtle">{x.address}</span></TD>
                  <TD className="whitespace-nowrap">
                    <Link href={`/deliveries/${x.id}`} className="font-mono text-primary">{x.number}</Link>
                    <span className="block font-mono text-xs text-subtle">{x.orderNumber}</span>
                    <Badge variant={DELIVERY_STATUS[x.status].variant}>{DELIVERY_STATUS[x.status].label}</Badge>
                    {x.onVehicle && <Badge variant="solid" className="ml-1">Loaded</Badge>}
                  </TD>
                  <TD>
                    {x.packageLabel && <div className="mb-0.5 font-semibold">{x.packageLabel}</div>}
                    {x.items.map((i, n) => <div key={n} className="whitespace-nowrap">{i.name} <strong>× {formatQty(i.quantity, i.unit)}</strong></div>)}
                  </TD>
                  <TD className="text-right whitespace-nowrap">
                    {x.status === "delivered" || x.status === "partially_delivered"
                      ? <><span className="text-xs text-subtle">Collected</span><div className="font-bold tabular-nums">{formatMoney(x.collected)}</div></>
                      : <><span className="text-xs text-subtle">Collect</span><div className="text-lg font-extrabold tabular-nums text-primary">{formatMoney(x.payment.toCollect)}</div></>}
                    <div className="text-xs text-subtle">
                      {x.payment.monthly ? `Monthly plan ${x.payment.planNumber} · ${x.payment.months} months` : `Order total ${formatMoney(x.payment.planTotal)}`}
                    </div>
                    <div className="text-xs text-subtle">Paid {formatMoney(x.payment.paid)}{x.payment.pending > 0 ? ` (+${formatMoney(x.payment.pending)} to verify)` : ""} · left {formatMoney(x.payment.remaining)}</div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : <CardContent className="text-sm text-subtle">No deliveries on this day.</CardContent>}
      </Card>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><Gift className="size-4 text-primary" aria-hidden /> Samples issued ({day.samples.length})</CardTitle>
          <CardDescription>Samples issued on {formatDate(day.date)} to customers on this route — included in the load list above.</CardDescription>
        </CardHeader>
        {day.samples.length ? (
          <Table aria-label="Samples issued">
            <THead><TR><TH>Sample</TH><TH>Customer</TH><TH>Package</TH><TH>Products</TH></TR></THead>
            <TBody>
              {day.samples.map((s) => (
                <TR key={s.id}>
                  <TD className="whitespace-nowrap"><Link href={`/samples?id=${s.id}`} className="font-mono font-semibold text-primary">SMP-{s.number}</Link><span className="block text-xs text-subtle">{formatDateTime(s.issuedAt)} · {s.issuer}</span></TD>
                  <TD><strong>{s.customer.shop || s.customer.name}</strong><span className="block text-xs text-subtle">{s.customer.code} · {formatPhone(s.customer.phone)}</span></TD>
                  <TD>{s.packageName}</TD>
                  <TD>{s.lines.map((l) => <div key={l.productId} className="whitespace-nowrap">{l.name} <strong>× {formatQty(l.quantity, l.unit)}</strong></div>)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : <CardContent className="text-sm text-subtle">No samples issued on this day.</CardContent>}
      </Card>

      {day.waiting.length > 0 && (
        <Card className="animate-in overflow-hidden border-[color-mix(in_oklch,var(--chart-3)_45%,var(--border))]">
          <CardHeader className="pb-3 sm:pb-3">
            <CardTitle>Orders not on a delivery yet ({day.waiting.length})</CardTitle>
            <CardDescription>Confirmed for this day but not assigned — they are not in the load list until the office assigns them.</CardDescription>
          </CardHeader>
          <Table>
            <THead><TR><TH>Stop</TH><TH>Order</TH><TH>Customer</TH><TH>Products</TH></TR></THead>
            <TBody>
              {day.waiting.map((w) => (
                <TR key={w.orderId}>
                  <TD>{w.stop ?? "—"}</TD>
                  <TD><Link href={`/orders/${w.orderId}`} className="font-mono text-primary">{w.number}</Link></TD>
                  <TD>{w.shop ?? w.customer}</TD>
                  <TD>{w.items.map((i, n) => <div key={n}>{i.name} × {formatQty(i.quantity, i.unit)}</div>)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}

/** Printed load sheet. */
export function DayPrint({ day }: { day: RouteDay }) {
  return (
    <PrintPage>
      <DocHeader title="Route load sheet" number={day.route.code} lines={[day.route.name, `Date ${formatDate(day.date)}`]} />
      <DocPanels
        panels={[
          { title: "Vehicle", lines: day.vehicle ? [day.vehicle.registrationNo, VEHICLE_STATUS[day.vehicle.status].label] : ["Not set"] },
          { title: "Crew", lines: day.crew.length ? day.crew.map((m) => `${TEAM_ROLES[m.role]}: ${m.fullName}${m.phone ? " · " + formatPhone(m.phone) : ""}`) : ["No crew"] },
          { title: "Summary", lines: [`${day.combined.length} products`, `${day.deliveries.length} deliveries`, `${day.samples.length} samples issued`, `To collect ${formatMoney(day.toCollect)}`] },
        ]}
      />
      <h2 className="mb-1 text-[9pt] font-bold uppercase">Products to load</h2>
      <table className="doc-table">
        <thead><tr><th className="idx">#</th><th>Product</th><th className="num">Orders</th><th className="num">Samples</th><th className="num">Total</th><th className="num w-20">Loaded ✓</th></tr></thead>
        <tbody>
          {day.combined.map((x, i) => (
            <tr key={x.productId + x.unit}>
              <td className="idx">{i + 1}</td>
              <td><span className="font-semibold">{x.name}</span>{x.sku && <span className="sub font-mono">{x.sku}</span>}</td>
              <td className="num">{x.orders ? formatQty(x.orders, x.unit) : "—"}</td>
              <td className="num">{x.samples ? formatQty(x.samples, x.unit) : "—"}</td>
              <td className="num text-[12pt] font-extrabold">{formatQty(x.quantity, x.unit)}</td>
              <td className="num box" />
            </tr>
          ))}
        </tbody>
      </table>
      {day.deliveries.length > 0 && (
        <>
          <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Drops</h2>
          <table className="doc-table">
            <thead><tr><th className="idx">Stop</th><th>Customer &amp; address</th><th>Delivery</th><th>Package &amp; products</th><th className="num">Collect</th><th className="num w-20">Collected</th></tr></thead>
            <tbody>
              {day.deliveries.map((x) => (
                <tr key={x.id}>
                  <td className="idx">{x.stop ?? "—"}</td>
                  <td><span className="font-semibold">{x.shop ?? x.customer}</span><span className="sub">{formatPhone(x.phone)} · {x.address}</span></td>
                  <td className="font-mono">{x.number}<span className="sub">{x.orderNumber}</span></td>
                  <td>{x.packageLabel && <div className="font-semibold">{x.packageLabel}</div>}{x.items.map((i, n) => <div key={n}>{i.name} × {formatQty(i.quantity, i.unit)}</div>)}</td>
                  <td className="num font-bold">{formatMoney(x.payment.toCollect)}<span className="sub">{x.payment.monthly ? `plan ${x.payment.planNumber}` : x.orderNumber} · left {formatMoney(x.payment.remaining)}</span></td>
                  <td className="num box" />
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td /><td colSpan={3}>{day.deliveries.length} deliveries</td><td className="num font-extrabold">{formatMoney(day.toCollect)}</td><td /></tr></tfoot>
          </table>
        </>
      )}
      {day.samples.length > 0 && (
        <>
          <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Samples issued</h2>
          <table className="doc-table">
            <thead><tr><th>Sample</th><th>Customer</th><th>Package</th><th>Products</th></tr></thead>
            <tbody>
              {day.samples.map((s) => (
                <tr key={s.id}>
                  <td className="font-mono">SMP-{s.number}</td>
                  <td><span className="font-semibold">{s.customer.shop || s.customer.name}</span><span className="sub">{formatPhone(s.customer.phone)}</span></td>
                  <td>{s.packageName}</td>
                  <td>{s.lines.map((l) => <div key={l.productId}>{l.name} × {formatQty(l.quantity, l.unit)}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <DocSignatures items={["Loaded by (store)", { label: "Checked by (team leader)", name: day.crew.find((m) => m.role === "leader")?.fullName }]} />
      <DocFooter />
    </PrintPage>
  );
}
