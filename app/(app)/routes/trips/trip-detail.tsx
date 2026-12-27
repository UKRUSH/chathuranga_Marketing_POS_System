import Link from "next/link";
import { Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { FullTripReport } from "@/lib/data/trip-report";
import { DELIVERY_STATUS, FAILURE_REASONS, TEAM_ROLES } from "@/lib/delivery-labels";
import { formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";

const EXPENSE = { food: "Food", fuel: "Fuel", other: "Other" } as const;
const routeText = (t: FullTripReport) => (t.routes.length ? t.routes.map((r) => `${r.code} ${r.name}`).join(", ") : "No route");
const crewText = (t: FullTripReport) =>
  t.crew.length ? t.crew.map((c) => `${c.name} (${c.role === "seller" ? "delivered" : TEAM_ROLES[c.role as keyof typeof TEAM_ROLES]})`).join(", ") : "No crew recorded";

/** One vehicle's full trip on screen (like its daily trip report). */
export function TripDetail({ trip, date }: { trip: FullTripReport; date: string }) {
  const facts = [
    { label: "Deliveries", value: `${trip.completed} delivered`, note: trip.failed ? `${trip.failed} not delivered` : "none failed" },
    { label: "Total", value: formatMoney(trip.income), note: "of the delivery bills" },
    { label: "Paid", value: formatMoney(trip.paid) },
    { label: "Remaining", value: formatMoney(trip.remaining), bad: trip.remaining > 0.005 },
    { label: "Expenses", value: formatMoney(trip.expenseTotal), note: `Fuel ${formatMoney(trip.expenseBy.fuel)} · Food ${formatMoney(trip.expenseBy.food)} · Other ${formatMoney(trip.expenseBy.other)}` },
    { label: "Income − expenses", value: formatMoney(trip.net), strong: true, bad: trip.net < 0 },
  ];
  return (
    <Card className="animate-in overflow-hidden break-inside-avoid">
      <CardHeader className="pb-3 sm:pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="grid gap-1">
            <CardTitle className="flex items-center gap-2"><Truck className="size-4 text-primary" aria-hidden /> <span className="font-mono">{trip.vehicle.registrationNo}</span> · {routeText(trip)}</CardTitle>
            <CardDescription>Crew: {crewText(trip)}</CardDescription>
          </div>
          <Link href={`/vehicles/${trip.vehicle.id}/daily-report?date=${date}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Open daily report</Link>
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {facts.map((f) => (
          <span key={f.label} className={cn("surface-muted grid rounded-lg px-3 py-2", f.strong && "bg-primary/8")}>
            <span className="text-[11px] text-subtle">{f.label}</span>
            <span className={cn("font-extrabold tabular-nums", f.strong ? "text-lg text-primary" : "", f.bad && "text-destructive")}>{f.value}</span>
            {f.note && <span className="truncate text-[11px] text-subtle" title={f.note}>{f.note}</span>}
          </span>
        ))}
      </CardContent>

      {trip.productRows.length > 0 && (
        <Table aria-label={`Products · ${trip.vehicle.registrationNo}`}>
          <THead><TR><TH>Product</TH><TH className="text-right">Loaded</TH><TH className="text-right">Sold</TH><TH className="text-right">Returned</TH><TH className="text-right">Price</TH><TH className="text-right">Total</TH></TR></THead>
          <TBody>
            {trip.productRows.map((r) => (
              <TR key={r.productId}>
                <TD><span className="font-semibold">{r.name}</span><span className="block font-mono text-xs text-subtle">{r.sku}</span></TD>
                <TD className="text-right tabular-nums">{r.loaded ? formatQty(r.loaded, r.unit) : "—"}</TD>
                <TD className="text-right font-semibold tabular-nums">{r.sold ? formatQty(r.sold, r.unit) : "—"}</TD>
                <TD className="text-right tabular-nums">{r.returned ? formatQty(r.returned, r.unit) : "—"}</TD>
                <TD className="text-right tabular-nums">{formatMoney(r.price)}</TD>
                <TD className="text-right font-bold tabular-nums">{r.value ? formatMoney(r.value) : "—"}</TD>
              </TR>
            ))}
          </TBody>
          <tfoot><tr className="border-t-2 border-border bg-[var(--surface-muted-bg)] font-bold"><td className="px-4 py-2.5 first:pl-6" colSpan={5}>Products total</td><td className="px-4 py-2.5 text-right tabular-nums last:pr-6">{formatMoney(trip.productTotal)}</td></tr></tfoot>
        </Table>
      )}

      <div className="grid gap-4 border-t border-border p-5 sm:p-6 lg:grid-cols-2">
        <section className="grid content-start gap-2">
          <h3 className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Deliveries ({trip.deliveries.length})</h3>
          {trip.deliveries.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {trip.deliveries.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-3 px-3 py-2">
                  <span className="min-w-0">
                    <Link href={`/deliveries/${d.id}`} className="font-mono font-semibold hover:text-primary">{d.number}</Link> · {d.businessName ?? d.customerName}
                    <span className="block text-xs text-subtle"><Badge variant={DELIVERY_STATUS[d.status].variant}>{DELIVERY_STATUS[d.status].label}</Badge> {d.status === "failed" ? FAILURE_REASONS[d.failureReason ?? ""] : d.receiverName ? `received by ${d.receiverName}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums">
                    <strong className="block text-sm">{formatMoney(d.deliveredValue)}</strong>
                    paid {formatMoney(d.collectedAmount)}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-subtle">No deliveries.</p>}
        </section>
        <section className="grid content-start gap-2">
          <h3 className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Expenses ({trip.expenses.length})</h3>
          {trip.expenses.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {trip.expenses.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span><Badge variant={x.category === "fuel" ? "default" : x.category === "food" ? "success" : "muted"}>{EXPENSE[x.category]}</Badge> {x.description ?? ""}<span className="block text-xs text-subtle">by {x.createdByName}</span></span>
                  <strong className="tabular-nums">{formatMoney(x.amount)}</strong>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-subtle">No expenses recorded.</p>}
          {trip.shortValue > 0 && <p className="text-sm text-destructive">Shortages at the return: {formatMoney(trip.shortValue)}</p>}
        </section>
      </div>
    </Card>
  );
}

/** The same trip on paper. */
export function TripDetailPrint({ trip }: { trip: FullTripReport }) {
  return (
    <section className="mt-6 break-before-page">
      <h2 className="mb-1 text-[11pt] font-extrabold">{trip.vehicle.registrationNo} · {routeText(trip)}</h2>
      <p className="mb-2 text-[8.5pt]">Crew: {crewText(trip)}</p>
      <table className="doc-table mb-3 text-[9pt]">
        <thead><tr><th className="idx">#</th><th>Product</th><th className="num">Loaded</th><th className="num">Sold</th><th className="num">Returned</th><th className="num">Price</th><th className="num">Total</th></tr></thead>
        <tbody>
          {trip.productRows.map((r, i) => (
            <tr key={r.productId}><td className="idx">{i + 1}</td><td><span className="font-semibold">{r.name}</span><span className="sub font-mono">{r.sku}</span></td><td className="num">{r.loaded ? formatQty(r.loaded, r.unit) : "—"}</td><td className="num">{r.sold ? formatQty(r.sold, r.unit) : "—"}</td><td className="num">{r.returned ? formatQty(r.returned, r.unit) : "—"}</td><td className="num">{formatMoney(r.price)}</td><td className="num font-bold">{r.value ? formatMoney(r.value) : "—"}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td /><td colSpan={5}>Total</td><td className="num">{formatMoney(trip.productTotal)}</td></tr></tfoot>
      </table>
      <div className="mb-3 grid grid-cols-2 gap-4 break-inside-avoid">
        <table className="doc-table">
          <thead><tr><th>Income</th><th className="num">Amount</th></tr></thead>
          <tbody><tr><td>Delivered orders ({trip.completed})<span className="sub">paid {formatMoney(trip.paid)} · remaining {formatMoney(trip.remaining)}</span></td><td className="num">{formatMoney(trip.deliveredValue)}</td></tr></tbody>
          <tfoot><tr><td>Income total</td><td className="num">{formatMoney(trip.income)}</td></tr></tfoot>
        </table>
        <table className="doc-table">
          <thead><tr><th>Expenses</th><th className="num">Amount</th></tr></thead>
          <tbody>{trip.expenses.length ? trip.expenses.map((x) => <tr key={x.id}><td>{EXPENSE[x.category]}{x.description ? ` — ${x.description}` : ""}</td><td className="num">{formatMoney(x.amount)}</td></tr>) : <tr><td colSpan={2}>None recorded</td></tr>}</tbody>
          <tfoot><tr><td>Expenses total</td><td className="num">{formatMoney(trip.expenseTotal)}</td></tr></tfoot>
        </table>
      </div>
      <p className="mb-3 flex justify-between border-y-2 border-black py-1 text-[10.5pt] font-extrabold"><span>Total (income − expenses)</span><span>{formatMoney(trip.net)}</span></p>
      {trip.deliveries.length > 0 && (
        <table className="doc-table text-[9pt]">
          <thead><tr><th className="idx">#</th><th>Delivery</th><th>Customer</th><th>Status</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Remaining</th></tr></thead>
          <tbody>{trip.deliveries.map((d, i) => <tr key={d.id}><td className="idx">{i + 1}</td><td className="font-mono">{d.number}</td><td>{d.businessName ?? d.customerName}</td><td>{DELIVERY_STATUS[d.status].label}</td><td className="num">{formatMoney(d.deliveredValue)}</td><td className="num">{formatMoney(d.collectedAmount)}</td><td className="num">{formatMoney(Math.max(0, d.deliveredValue - d.collectedAmount))}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}
