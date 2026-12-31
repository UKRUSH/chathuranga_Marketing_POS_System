import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AccessDenied } from "@/components/access-denied";
import { DocFacts, DocFooter, DocHeader, DocSignatures } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { firstParam } from "@/lib/data/search";
import { canSeeVehicle, dailyVehicleReport } from "@/lib/data/vehicle-stock";
import { vehicleRouteOn } from "@/lib/data/fleet";
import { canRecordTripExpenses, tripCrew, tripExpenses, tripProductSales } from "@/lib/data/trips";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import { ActionButton } from "@/components/action-button";
import { deleteTripExpense } from "./actions";
import { TripExpenseForm } from "./expense-form";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { FileText, Trash2, Users, Wallet } from "lucide-react";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Daily vehicle report" };

type Props = PageProps<"/vehicles/[id]/daily-report">;

export default function DailyReportPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
        <DailyReport params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}


async function DailyReport({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  if (!(await canSeeVehicle(user, id))) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const requested = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested <= today ? requested : today;
  const [report, routes, productSales, crew, expenses, mayAddExpense] = await Promise.all([
    dailyVehicleReport(id, date),
    vehicleRouteOn(id, date),
    tripProductSales(id, date),
    tripCrew(id, date),
    tripExpenses(id, date),
    canRecordTripExpenses(user, id, date, today),
  ]);
  if (!report) notFound();
  const { vehicle: v, products, deliveries, discrepancies, returns } = report;
  // What the trip billed: each order's value, or on a monthly plan just that month's installment.
  const deliveredValue = deliveries.reduce((s, d) => s + d.billValue, 0);
  const completed = deliveries.filter((d) => d.status !== "failed").length;
  // Monthly plans: what is left for the coming months (scheduled, not owed today).
  const planDeliveries = deliveries.filter((d) => d.status !== "failed" && d.plan);
  const planBalance = Math.round(planDeliveries.reduce((s, d) => s + (d.plan?.balance ?? 0), 0) * 100) / 100;
  const planNote = (d: (typeof deliveries)[number]) =>
    d.plan ? `Monthly plan${d.plan.seq ? ` · month ${d.plan.seq} of ${d.plan.months}` : ""} · ${formatMoney(d.plan.balance)} left on the plan` : "";
  const shortValue = discrepancies.filter((x) => x.discrepancy.quantity < 0).reduce((s, x) => s - x.discrepancy.value, 0);

  // Products: what went on board, what was sold or delivered, what came back — and what it earned.
  const moved = new Map(products.map((r) => [r.productId, r]));
  const productIds = [...new Set([...products.map((r) => r.productId), ...productSales.keys()])];
  const productRows = productIds
    .map((pid) => {
      const r = moved.get(pid);
      const sale = productSales.get(pid);
      // Sold = delivered order lines (from the vehicle or straight from the warehouse).
      const soldQty = sale?.quantity ?? 0;
      const value = sale?.value ?? 0;
      return {
        productId: pid,
        name: r?.name ?? sale!.name,
        sku: r?.sku ?? sale!.sku,
        unit: r?.unit ?? sale!.unit,
        loaded: r?.loaded ?? 0,
        sold: soldQty,
        returned: r ? Math.round(-r.returned * 1000) / 1000 : 0,
        price: soldQty > 0 ? value / soldQty : (r?.sellingPrice ?? sale?.sellingPrice ?? 0),
        value,
      };
    })
    .filter((r) => r.loaded || r.sold || r.returned)
    .sort((a, b) => a.name.localeCompare(b.name));
  const productTotal = Math.round(productRows.reduce((t, r) => t + r.value, 0) * 100) / 100;
  // Income is what the customers were charged (after invoice and order discounts).
  const income = Math.round(deliveredValue * 100) / 100;
  const discounts = Math.round((productTotal - income) * 100) / 100;
  // Delivery bills: paid when handed over vs. left on the customers' accounts.
  const deliveryPaid = Math.round(deliveries.reduce((t, d) => t + d.collectedAmount, 0) * 100) / 100;
  const deliveryRemaining = Math.round(deliveries.reduce((t, d) => t + (d.status === "failed" ? 0 : d.remaining), 0) * 100) / 100;
  const expenseBy = (c: "food" | "fuel" | "other") => expenses.filter((e) => e.category === c).reduce((t, e) => t + e.amount, 0);
  const expenseTotal = Math.round(expenses.reduce((t, e) => t + e.amount, 0) * 100) / 100;
  const net = Math.round((income - expenseTotal) * 100) / 100;
  const EXPENSE_LABEL = { food: "Food", fuel: "Fuel", other: "Other" } as const;
  const crewText = crew.length ? crew.map((c) => `${c.name} (${c.role === "seller" ? "delivered" : TEAM_ROLES[c.role as keyof typeof TEAM_ROLES]})`).join(", ") : "No crew recorded";
  const routeText = routes.length ? routes.map((r) => `${r.code} ${r.name}`).join(", ") : "No route";
  // The day at a glance: what was billed, paid and still owed on it, the costs and what is left.
  const billPaid = deliveryPaid;
  const billRemaining = deliveryRemaining;
  const summary: { label: string; value: string; note?: string; tone?: "good" | "bad" | "strong" }[] = [
    { label: "Route", value: routeText, note: crew.length ? `${crew.length} in the crew` : undefined },
    { label: "Deliveries", value: `${completed} delivered`, note: deliveries.length - completed ? `${deliveries.length - completed} not delivered` : "none failed" },
    { label: "Total", value: formatMoney(income), note: "of the delivery bills" },
    { label: "Paid", value: formatMoney(billPaid), note: "paid on these bills", tone: "good" },
    { label: "Remaining", value: formatMoney(billRemaining), note: "on the customers' accounts", tone: billRemaining > 0.005 ? "bad" : undefined },
    { label: "Expenses", value: formatMoney(expenseTotal), note: expenses.length ? `${expenses.length} item${expenses.length === 1 ? "" : "s"}` : "none recorded" },
    { label: "Total (income − expenses)", value: formatMoney(net), tone: "strong" },
    ...(planDeliveries.length
      ? [{ label: "Monthly plans", value: formatMoney(planBalance), note: `left for coming months · ${planDeliveries.length} plan${planDeliveries.length === 1 ? "" : "s"}` }]
      : []),
    ...(shortValue ? [{ label: "Shortages", value: formatMoney(shortValue), note: "missing stock at the return", tone: "bad" as const }] : []),
  ];

  return (
    <>
      <BackLink href={`/vehicles/${v.id}`} />
      <PageHeader
        eyebrow={`${v.registrationNo} · ${routeText}`}
        title={`Trip — ${formatDate(date)}`}
        description="The crew, what each product sold for, the delivery bills (total, paid, remaining) and the trip's expenses."
        actions={
          <>
            <Form action={`/vehicles/${v.id}/daily-report`} className="flex gap-2">
              <Input name="date" type="date" max={today} defaultValue={date} aria-label="Day" className="w-40" />
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </Form>
            <PrintButton label="Print" variant="primary" />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.map((s) => (
          <Card key={s.label} className={cn("animate-in", s.tone === "strong" && "border-primary/50 bg-primary/8")}>
            <CardContent className="grid gap-0.5 p-4">
              <span className="text-xs text-subtle">{s.label}</span>
              <span
                className={cn(
                  "truncate text-lg font-extrabold tabular-nums",
                  s.tone === "good" && "text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
                  s.tone === "bad" && "text-destructive",
                  s.tone === "strong" && "text-primary",
                )}
                title={s.value}
              >
                {s.value}
              </span>
              {s.note && <span className="truncate text-[11px] text-subtle" title={s.note}>{s.note}</span>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="animate-in">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2">
            <Users className="size-4 text-primary" aria-hidden /> Crew that day
          </CardTitle>
        </CardHeader>
        <CardContent>
          {crew.length === 0 ? (
            <p className="text-sm text-subtle">No crew recorded for this vehicle.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {crew.map((c) => (
                <li key={c.name} className="surface-muted grid rounded-lg px-3 py-2 text-sm leading-tight">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-xs text-subtle">
                    {c.role === "seller" ? "Recorded deliveries" : TEAM_ROLES[c.role as keyof typeof TEAM_ROLES]}
                    {c.sold ? ` · ${c.sold.invoices} deliver${c.sold.invoices === 1 ? "y" : "ies"}, ${formatMoney(c.sold.value)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>Products</CardTitle>
        </CardHeader>
        {productRows.length === 0 ? (
          <EmptyState icon={FileText} title="Nothing loaded or sold that day" className="py-10" />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">Loaded</TH>
                <TH className="text-right">Sold</TH>
                <TH className="text-right">Returned</TH>
              </TR>
            </THead>
            <TBody>
              {productRows.map((r) => (
                <TR key={r.productId}>
                  <TD>
                    <span className="font-semibold">{r.name}</span>
                    <span className="block font-mono text-xs text-subtle">{r.sku}</span>
                  </TD>
                  <TD className="text-right tabular-nums">{r.loaded ? formatQty(r.loaded, r.unit) : <span className="text-subtle">—</span>}</TD>
                  <TD className="text-right font-semibold tabular-nums">{r.sold ? formatQty(r.sold, r.unit) : <span className="font-normal text-subtle">—</span>}</TD>
                  <TD className="text-right tabular-nums">{r.returned ? formatQty(r.returned, r.unit) : <span className="text-subtle">—</span>}</TD>
                </TR>
              ))}
            </TBody>
            <tfoot>
              <tr className="border-t-2 border-border bg-[var(--surface-muted-bg)]">
                <td className="px-4 py-3 font-bold first:pl-6" colSpan={4}>
                  {productRows.length} product{productRows.length === 1 ? "" : "s"}
                </td>
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>

      <Card className="animate-in">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-primary" aria-hidden /> Income & expenses
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="grid content-start gap-2">
              <h3 className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Income</h3>
              <dl className="grid gap-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt>Delivered orders · {completed}</dt>
                  <dd className="tabular-nums">{formatMoney(deliveredValue)}</dd>
                </div>
                <div className="flex justify-between gap-3 pl-3 text-xs text-subtle">
                  <dt>paid on delivery · remaining on account</dt>
                  <dd className="tabular-nums">
                    {formatMoney(deliveryPaid)} · <span className={deliveryRemaining > 0.005 ? "font-semibold text-destructive" : ""}>{formatMoney(deliveryRemaining)}</span>
                  </dd>
                </div>
                {planDeliveries.length > 0 && (
                  <div className="flex justify-between gap-3 text-xs text-subtle">
                    <dt>
                      {planDeliveries.length} monthly plan{planDeliveries.length === 1 ? "" : "s"}: only this month&apos;s installment is counted · {formatMoney(planBalance)} left for coming months
                    </dt>
                  </div>
                )}
                {discounts > 0.005 && (
                  <div className="flex justify-between gap-3 text-xs text-subtle">
                    <dt>(after {formatMoney(discounts)} invoice / order discounts)</dt>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-border pt-2 font-bold">
                  <dt>Income total</dt>
                  <dd className="tabular-nums">{formatMoney(income)}</dd>
                </div>
              </dl>
            </section>
            <section className="grid content-start gap-2">
              <h3 className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Expenses</h3>
              {expenses.length === 0 ? (
                <p className="text-sm text-subtle">No expenses recorded.</p>
              ) : (
                <ul className="grid gap-1.5 text-sm">
                  {expenses.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <Badge variant={x.category === "fuel" ? "default" : x.category === "food" ? "success" : "muted"}>{EXPENSE_LABEL[x.category]}</Badge>{" "}
                        <span>{x.description ?? ""}</span>
                        <span className="block text-xs text-subtle">by {x.createdByName}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className="tabular-nums">{formatMoney(x.amount)}</span>
                        {mayAddExpense && (
                          <ActionButton
                            variant="ghost"
                            size="icon-sm"
                            action={deleteTripExpense.bind(null, x.id)}
                            confirm={{ title: "Remove this expense?", description: `${EXPENSE_LABEL[x.category]} ${formatMoney(x.amount)}`, confirmLabel: "Remove", destructive: true }}
                          >
                            <Trash2 />
                            <span className="sr-only">Remove expense</span>
                          </ActionButton>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <dl className="grid gap-1 border-t border-border pt-2 text-sm">
                <div className="flex justify-between gap-3 text-xs text-subtle">
                  <dt>Fuel · Food · Other</dt>
                  <dd className="tabular-nums">
                    {formatMoney(expenseBy("fuel"))} · {formatMoney(expenseBy("food"))} · {formatMoney(expenseBy("other"))}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 font-bold">
                  <dt>Expenses total</dt>
                  <dd className="tabular-nums">{formatMoney(expenseTotal)}</dd>
                </div>
              </dl>
            </section>
          </div>
          {mayAddExpense && (
            <div className="grid gap-2 border-t border-border pt-4">
              <h3 className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Add an expense</h3>
              <TripExpenseForm vehicleId={v.id} date={date} />
            </div>
          )}
          <div className={cn("flex flex-wrap items-baseline justify-between gap-3 rounded-xl px-4 py-3", net >= 0 ? "bg-success/12" : "bg-destructive/10")}>
            <span className="text-sm font-semibold">
              Total (income − expenses)
              <span className="block text-xs font-normal text-subtle">
                {formatMoney(income)} − {formatMoney(expenseTotal)}
              </span>
            </span>
            <span className={cn("text-2xl font-extrabold tabular-nums", net < 0 && "text-destructive")}>{formatMoney(net)}</span>
          </div>
        </CardContent>
      </Card>


      {deliveries.length > 0 && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>Deliveries</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Delivery</TH>
                <TH>Customer</TH>
                <TH>Outcome</TH>
                <TH className="text-right">Total</TH>
                <TH className="text-right">Paid</TH>
                <TH className="text-right">Remaining</TH>
              </TR>
            </THead>
            <TBody>
              {deliveries.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Link href={`/deliveries/${d.id}`} className="font-mono text-sm font-semibold hover:text-primary">
                      {d.number}
                    </Link>
                    <span className="block font-mono text-xs text-subtle">{d.orderNumber}</span>
                  </TD>
                  <TD>
                    {d.businessName ?? d.customerName}
                    {d.status !== "failed" && d.plan && <span className="block text-xs text-subtle">{planNote(d)}</span>}
                  </TD>
                  <TD>
                    <Badge variant={DELIVERY_STATUS[d.status].variant}>{DELIVERY_STATUS[d.status].label}</Badge>
                    <span className="block text-xs text-subtle">{d.status === "failed" ? FAILURE_REASONS[d.failureReason ?? ""] : d.receiverName ? `Received by ${d.receiverName}` : ""}</span>
                  </TD>
                  <TD className="text-right tabular-nums">{d.status === "failed" ? <span className="text-subtle">—</span> : formatMoney(d.billValue)}</TD>
                  <TD className="text-right tabular-nums">{d.status === "failed" ? <span className="text-subtle">—</span> : formatMoney(d.collectedAmount)}</TD>
                  <TD className={cn("text-right font-semibold tabular-nums", d.status !== "failed" && d.remaining > 0.005 && "text-destructive")}>
                    {d.status === "failed" ? <span className="font-normal text-subtle">—</span> : formatMoney(d.remaining)}
                    {d.status !== "failed" && (
                      <Link href={`/deliveries/${d.id}/bill`} className="block text-xs font-normal text-primary hover:underline">
                        Bill
                      </Link>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
            <tfoot>
              <tr className="border-t-2 border-border bg-[var(--surface-muted-bg)] font-bold">
                <td className="px-4 py-3 first:pl-6" colSpan={3}>
                  {completed} delivered
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatMoney(deliveredValue)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatMoney(deliveryPaid)}</td>
                <td className="px-4 py-3 text-right tabular-nums last:pr-6">{formatMoney(deliveryRemaining)}</td>
              </tr>
            </tfoot>
          </Table>
        </Card>
      )}

      {discrepancies.length > 0 && (
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Discrepancies</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {discrepancies.map(({ discrepancy: x, name, unit, responsibleName }) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-mono font-semibold">{x.number}</span> · {name} {x.quantity > 0 ? "+" : "−"}
                    {formatQty(Math.abs(x.quantity), unit)} ({formatMoney(x.value)}) · {responsibleName ?? "—"}
                  </span>
                  {x.resolution ? <Badge variant="success">{DISCREPANCY_RESOLUTIONS[x.resolution].label}</Badge> : <Badge variant="warning">Open</Badge>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <PrintPortal>
        <PrintPage>
          <DocHeader title="Trip report" number={v.registrationNo} lines={[`${routeText} · ${formatDate(date)}`, `Crew: ${crewText}`]} />
          <DocFacts columns={3} facts={[...summary.map((x): [string, string] => [x.label, x.value]), ...(returns.length > 0 ? [["Returns", returns.map((r) => r.number).join(", ")] as [string, string]] : [])]} />
          <p className="mb-1.5 text-[8pt] font-bold tracking-wider uppercase">Products</p>
          <table className="doc-table mb-5 text-[9pt]">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th className="num">Loaded</th>
                <th className="num">Sold</th>
                <th className="num">Returned</th>
              </tr>
            </thead>
            <tbody>
              {productRows.map((r, i) => (
                <tr key={r.productId}>
                  <td className="idx">{i + 1}</td>
                  <td>
                    <span className="font-semibold">{r.name}</span>
                    <span className="sub font-mono">{r.sku}</span>
                  </td>
                  <td className="num">{r.loaded ? formatQty(r.loaded, r.unit) : "—"}</td>
                  <td className="num font-semibold">{r.sold ? formatQty(r.sold, r.unit) : "—"}</td>
                  <td className="num">{r.returned ? formatQty(r.returned, r.unit) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mb-5 grid grid-cols-2 gap-5 break-inside-avoid">
            <table className="doc-table">
              <thead>
                <tr>
                  <th>Income</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    Delivered orders ({completed})
                    <span className="sub">
                      paid {formatMoney(deliveryPaid)} · remaining {formatMoney(deliveryRemaining)}
                    </span>
                  </td>
                  <td className="num">{formatMoney(deliveredValue)}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>Income total</td>
                  <td className="num">{formatMoney(income)}</td>
                </tr>
              </tfoot>
            </table>
            <table className="doc-table">
              <thead>
                <tr>
                  <th>Expenses</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={2}>None recorded</td>
                  </tr>
                ) : (
                  expenses.map((x) => (
                    <tr key={x.id}>
                      <td>
                        {EXPENSE_LABEL[x.category]}
                        {x.description ? ` — ${x.description}` : ""}
                      </td>
                      <td className="num">{formatMoney(x.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td>Expenses total</td>
                  <td className="num">{formatMoney(expenseTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mb-5 flex justify-between border-y-2 border-black py-1.5 text-[11pt] font-extrabold break-inside-avoid">
            <span>Total (income − expenses)</span>
            <span className="tabular-nums">{formatMoney(net)}</span>
          </p>
          {deliveries.length > 0 && (
            <>
              <p className="mt-5 mb-1.5 text-[8pt] font-bold tracking-wider uppercase">Deliveries ({deliveries.length})</p>
              <table className="doc-table">
                <thead>
                  <tr>
                    <th className="idx">#</th>
                    <th>Delivery</th>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th className="num">Total</th>
                    <th className="num">Paid</th>
                    <th className="num">Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d, i) => (
                    <tr key={d.id}>
                      <td className="idx">{i + 1}</td>
                      <td className="font-mono">{d.number}</td>
                      <td className="font-mono">{d.orderNumber}</td>
                      <td>
                        {d.businessName ?? d.customerName}
                        {d.status !== "failed" && d.plan && <span className="sub">{planNote(d)}</span>}
                      </td>
                      <td>{DELIVERY_STATUS[d.status].label}</td>
                      <td className="num">{d.status === "failed" ? "—" : formatMoney(d.billValue)}</td>
                      <td className="num">{d.status === "failed" ? "—" : formatMoney(d.collectedAmount)}</td>
                      <td className="num">{d.status === "failed" ? "—" : formatMoney(d.remaining)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td />
                    <td colSpan={4}>Delivered</td>
                    <td className="num">{formatMoney(deliveredValue)}</td>
                    <td className="num">{formatMoney(deliveryPaid)}</td>
                    <td className="num">{formatMoney(deliveryRemaining)}</td>
                  </tr>
                </tfoot>
              </table>
            </>
          )}
          <DocSignatures items={["Team leader", "Inventory manager"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
