import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, CalendarDays, CreditCard, History, Landmark, Printer, Receipt, RotateCcw, Search, ShoppingCart, SlidersHorizontal, Store, TrendingUp, X } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { LiveForm } from "@/components/live-form";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { COUNTER_PAGE_SIZE, listCounterSales } from "@/lib/data/pos";
import { firstParam, parsePage } from "@/lib/data/search";
import type { SalePaymentMethod } from "@/lib/db/schema";
import { addDaysIso, formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { StockTiles, type StockTile } from "../../transfers/stock-ui";

export const metadata: Metadata = { title: "Counter Sale History" };

type Props = PageProps<"/counter-sale/history">;

const METHODS: Record<SalePaymentMethod, string> = { cash: "Cash", card: "Card", credit: "On account" };

const TABS = [
  { value: "", label: "All" },
  { value: "completed", label: "Completed", tone: "success" },
  { value: "voided", label: "Voided", tone: "muted" },
] as const;

export default function CounterHistoryPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sales & Money"
        title="Counter sale history"
        description="Every sale made at the office counter from warehouse stock — items, discounts, payment and who sold it."
        actions={
          <Link href="/counter-sale" className={buttonVariants()}>
            <ShoppingCart /> New counter sale
          </Link>
        }
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-28 rounded-xl" />
            <TableSkeleton />
          </div>
        }
      >
        <HistoryTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HistoryTable({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "counter.sell") && !can(user.role, "sales.view")) return <AccessDenied />;
  const sp = await searchParams;
  const f = {
    status: firstParam(sp.status),
    method: firstParam(sp.method),
    seller: firstParam(sp.seller),
    q: firstParam(sp.q),
    from: firstParam(sp.from),
    to: firstParam(sp.to),
  };
  const page = parsePage(sp.page);
  const { rows, totals, counts, sellers } = await listCounterSales({ ...f, page });
  const showCost = canSeeCost(user.role);
  const today = todayIso();

  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, page: String(page), ...overrides })) if (v && !(k === "page" && v === "1")) params.set(k, v);
    const qs = params.toString();
    return qs ? `/counter-sale/history?${qs}` : "/counter-sale/history";
  };
  const filtered = Boolean(f.method || f.seller || f.q || f.from || f.to);

  const profit = totals.value - totals.cost;
  const tiles: StockTile[] = [
    { label: "Sales value", value: formatMoney(totals.value), hint: `${totals.completed} completed sale${totals.completed === 1 ? "" : "s"}`, icon: Receipt, tone: "primary" },
    { label: "Paid at the counter", value: formatMoney(totals.paid), hint: totals.value - totals.paid > 0.005 ? `${formatMoney(totals.value - totals.paid)} on account` : "Fully paid", icon: Banknote, tone: "success" },
    { label: "Discounts given", value: formatMoney(totals.discounts), hint: `${Number(totals.units.toFixed(3)).toLocaleString("en-LK")} unit${totals.units === 1 ? "" : "s"} sold`, icon: Landmark, tone: totals.discounts ? "warning" : "muted" },
    showCost
      ? { label: "Estimated profit", value: formatMoney(profit), hint: totals.value > 0 ? `${Math.round((profit / totals.value) * 100)}% margin · cost ${formatMoney(totals.cost)}` : "No sales in this view", icon: TrendingUp, tone: profit >= 0 ? "success" : "danger" }
      : { label: "Voided", value: String(counts.voided), hint: "Sales cancelled the same day", icon: X, tone: counts.voided ? "danger" : "muted" },
  ];

  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: addDaysIso(today, -1), to: addDaysIso(today, -1) },
    { key: "week", label: "Last 7 days", from: addDaysIso(today, -6), to: today },
    { key: "month", label: "This month", from: `${today.slice(0, 7)}-01`, to: today },
  ];
  const sellerName = sellers.find((x) => x.id === f.seller)?.name;
  const pills = [
    ...(f.q ? [{ label: `“${f.q}”`, clear: href({ q: "", page: "" }) }] : []),
    ...(f.method ? [{ label: METHODS[f.method as SalePaymentMethod] ?? f.method, clear: href({ method: "", page: "" }) }] : []),
    ...(sellerName ? [{ label: `Sold by ${sellerName}`, clear: href({ seller: "", page: "" }) }] : []),
    ...(f.from || f.to
      ? [{ label: f.from && f.to ? (f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} – ${formatDate(f.to)}`) : f.from ? `From ${formatDate(f.from)}` : `Until ${formatDate(f.to)}`, clear: href({ from: "", to: "", page: "" }) }]
      : []),
  ];
  const allCount = counts.completed + counts.voided;

  return (
    <div className="grid gap-6">
      <StockTiles tiles={tiles} />

      <Card className="animate-in overflow-hidden">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5 border-b border-border p-4 sm:px-5">
          {TABS.map((t) => {
            const n = t.value ? counts[t.value] : allCount;
            const tone = "tone" in t ? t.tone : undefined;
            return (
              <Link key={t.value || "all"} href={href({ status: t.value, page: "" })} aria-current={f.status === t.value ? "page" : undefined} className="ldg-tab" data-tone={tone} data-active={f.status === t.value ? "" : undefined}>
                {tone && <span className="ldg-dot" aria-hidden />}
                {t.label}
                {n > 0 && <span className="ldg-tab-count">{n}</span>}
              </Link>
            );
          })}
        </nav>

        <LiveForm action="/counter-sale/history" className="grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5 xl:grid-cols-[1.4fr_0.8fr_0.9fr_0.8fr_0.8fr_auto]">
          {f.status && <input type="hidden" name="status" value={f.status} />}
          <div className="col-span-2 grid gap-1.5 md:col-span-1">
            <Label htmlFor="cq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="cq" name="q" type="search" defaultValue={f.q} placeholder="Invoice, customer, phone, product…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cmethod" className="text-xs">
              Payment
            </Label>
            <Select id="cmethod" name="method" defaultValue={f.method}>
              <option value="">All payments</option>
              {(Object.keys(METHODS) as SalePaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {METHODS[m]}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cseller" className="text-xs">
              Sold by
            </Label>
            <Select id="cseller" name="seller" defaultValue={f.seller}>
              <option value="">Everyone</option>
              {sellers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cfrom" className="text-xs">
              From
            </Label>
            <Input id="cfrom" name="from" type="date" defaultValue={f.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cto" className="text-xs">
              To
            </Label>
            <Input id="cto" name="to" type="date" defaultValue={f.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href={href({ method: "", seller: "", q: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 xl:col-span-6">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-subtle">
              <CalendarDays className="size-3.5" aria-hidden /> Sold:
            </span>
            {presets.map((p) => {
              const on = f.from === p.from && f.to === p.to;
              return (
                <Link key={p.key} href={href({ from: on ? "" : p.from, to: on ? "" : p.to, page: "" })} className="sal-preset" data-active={on ? "" : undefined} aria-current={on ? "true" : undefined}>
                  {p.label}
                </Link>
              );
            })}
          </div>
        </LiveForm>

        {totals.total > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              <strong className="font-semibold text-foreground tabular-nums">{totals.total}</strong> sale{totals.total === 1 ? "" : "s"} ·{" "}
              <strong className="font-semibold text-foreground tabular-nums">{formatMoney(totals.value)}</strong> completed
            </span>
            {pills.map((p) => (
              <Link key={p.label} href={p.clear} className="sal-pill" title="Remove filter">
                {p.label} <X className="size-3" aria-hidden />
              </Link>
            ))}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={filtered || f.status ? History : Store}
            title={filtered || f.status ? "No counter sales match" : "No counter sales yet"}
            description={filtered || f.status ? "Try other filters." : "Sales made on the Counter Sale page show up here."}
            action={
              !filtered && !f.status ? (
                <Link href="/counter-sale" className={buttonVariants()}>
                  <ShoppingCart /> Make a sale
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="pt-3">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Invoice</TH>
                  <TH>Date & time</TH>
                  <TH>Customer</TH>
                  <TH>Items</TH>
                  <TH className="text-right">Subtotal</TH>
                  <TH className="text-right">Discount</TH>
                  <TH className="text-right">Total</TH>
                  <TH>Payment</TH>
                  {showCost && <TH className="text-right">Profit</TH>}
                  <TH>Sold by</TH>
                  <TH>Status</TH>
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r) => {
                  const voided = r.status === "voided";
                  const discount = r.lineDiscountTotal + r.saleDiscount;
                  return (
                    <TR key={r.id} className={voided ? "opacity-70" : undefined}>
                      <TD>
                        <Link href={`/sales/${r.id}`} className="font-mono text-[13px] font-semibold whitespace-nowrap hover:text-primary">
                          {r.number}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap">{formatDateTime(r.createdAt)}</TD>
                      <TD>
                        <div className="grid leading-tight">
                          {r.customerId ? (
                            <Link href={`/customers/${r.customerId}`} className="font-medium whitespace-nowrap hover:text-primary">
                              {r.customerName}
                            </Link>
                          ) : (
                            <span className="font-medium whitespace-nowrap">{r.customerName}</span>
                          )}
                          {r.customerPhone && <span className="text-xs text-subtle">{formatPhone(r.customerPhone)}</span>}
                        </div>
                      </TD>
                      <TD className="min-w-52">
                        <ul className="grid gap-0.5 text-[13px]">
                          {r.items.map((it, i) => (
                            <li key={i} className="leading-tight">
                              <span className="font-medium">{it.productName}</span>{" "}
                              <span className="whitespace-nowrap text-subtle tabular-nums">
                                {formatQty(it.quantity, it.unit)} × {formatMoney(it.unitPrice)}
                                {it.discount > 0 ? ` − ${formatMoney(it.discount)}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {r.notes && <p className="mt-1 text-xs text-subtle italic">“{r.notes}”</p>}
                      </TD>
                      <TD className="text-right whitespace-nowrap tabular-nums">{formatMoney(r.subtotal)}</TD>
                      <TD className="text-right tabular-nums">
                        {discount > 0 ? (
                          <span className="grid leading-tight">
                            <span>{formatMoney(discount)}</span>
                            <span className="text-xs text-subtle">
                              {r.discountPercent}%{r.approvedBy ? ` · by ${r.approvedBy}` : ""}
                            </span>
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </TD>
                      <TD className="text-right font-bold whitespace-nowrap tabular-nums">{formatMoney(r.total)}</TD>
                      <TD>
                        <div className="grid leading-tight">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            {r.paymentMethod === "card" ? <CreditCard className="size-3.5" aria-hidden /> : r.paymentMethod === "cash" ? <Banknote className="size-3.5" aria-hidden /> : <Landmark className="size-3.5" aria-hidden />}
                            {METHODS[r.paymentMethod]}
                          </span>
                          <span className="text-xs whitespace-nowrap text-subtle tabular-nums">
                            {voided ? `Payment voided (${formatMoney(r.paidAtSale)})` : r.paidAtSale > 0 ? `Paid ${formatMoney(r.paidAtSale)}` : "Nothing paid"}
                            {r.onAccount > 0 ? ` · ${formatMoney(r.onAccount)} on account` : ""}
                            {r.changeGiven ? ` · change ${formatMoney(r.changeGiven)}` : ""}
                          </span>
                        </div>
                      </TD>
                      {showCost && (
                        <TD className="text-right tabular-nums">
                          {voided ? (
                            <span className="text-subtle">—</span>
                          ) : (
                            <span className="grid leading-tight">
                              <span className={r.total - r.costTotal < 0 ? "text-destructive" : undefined}>{formatMoney(r.total - r.costTotal)}</span>
                              <span className="text-xs text-subtle">cost {formatMoney(r.costTotal)}</span>
                            </span>
                          )}
                        </TD>
                      )}
                      <TD className="whitespace-nowrap">{r.sellerName}</TD>
                      <TD>
                        {voided ? (
                          <span className="grid gap-0.5 leading-tight">
                            <Badge variant="destructive" className="w-fit">
                              Voided
                            </Badge>
                            <span className="max-w-44 text-xs text-subtle">
                              {r.voidReason}
                              {r.voidedByName ? ` — ${r.voidedByName}` : ""}
                            </span>
                          </span>
                        ) : (
                          <Badge variant="success">Completed</Badge>
                        )}
                      </TD>
                      <TD>
                        <Link href={`/pos/receipt/${r.id}`} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label={`Receipt for ${r.number}`} title="Receipt / print">
                          <Printer />
                        </Link>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={COUNTER_PAGE_SIZE} total={totals.total} hrefFor={(p) => href({ page: String(p) })} />
          </div>
        )}
      </Card>
    </div>
  );
}
