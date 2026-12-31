import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  Banknote,
  BadgeCheck,
  Building2,
  CalendarDays,
  CreditCard,
  Hourglass,
  Landmark,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Truck,
  Wallet,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerOverview } from "@/lib/data/customers";
import { listPayments, PAYMENT_PAGE_SIZE, paymentStatusCounts, paymentSummary, pendingPaymentsQueue } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import type { PaymentMethod, PaymentSource } from "@/lib/db/schema";
import { addDaysIso, formatDate, formatDateTime, formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { PAYMENT_METHODS, PAYMENT_SOURCE, PAYMENT_STATUS } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";
import { duration, StockTiles, type StockTile, type StockTone } from "../transfers/stock-ui";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Payments" };

type Props = PageProps<"/payments">;

const METHOD_ICON: Record<PaymentMethod, LucideIcon> = { cash: Banknote, bank_transfer: Landmark, card: CreditCard, cheque: Building2 };
const SOURCE_ICON: Record<PaymentSource, LucideIcon> = { pos: ShoppingCart, delivery: Truck, office: Building2, field: MapPin };
const STATUS_TONE: Record<string, StockTone> = { pending: "warning", confirmed: "success", rejected: "danger", voided: "muted" };

const TABS: { value: string; label: string; tone?: StockTone }[] = [
  { value: "", label: "All" },
  { value: "pending", label: "Awaiting verification", tone: "warning" },
  { value: "confirmed", label: "Confirmed", tone: "success" },
  { value: "rejected", label: "Rejected", tone: "danger" },
  { value: "voided", label: "Voided", tone: "muted" },
];

/** A transfer or cheque waiting longer than this (minutes) is flagged. */
const SLOW_MINUTES = 2 * 24 * 60;

export default function PaymentsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Payments"
        description="Money received from customers — at the till, on delivery, in the field and at the office. Bank transfers and cheques wait here until the office verifies them."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<PaymentsSkeleton />}>
        <Payments searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "payments.manage") && !can(user.role, "payments.collect")) return null;
  return (
    <Link href="/payments/new" className={buttonVariants()}>
      <Plus /> Record payment
    </Link>
  );
}

async function Payments({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "payments.view") && !can(user.role, "payments.collect")) return <AccessDenied />;
  const sp = await searchParams;
  const f = { status: firstParam(sp.status), method: firstParam(sp.method), q: firstParam(sp.q), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const today = todayIso();
  const now = requestTime();
  const office = can(user.role, "payments.view");
  const verifier = can(user.role, "payments.manage");
  const [{ rows, total, value, byMethod }, counts, s, queue, customers] = await Promise.all([
    listPayments({ ...f, page }, user),
    paymentStatusCounts(user),
    paymentSummary(user, today),
    pendingPaymentsQueue(user),
    office ? customerOverview() : Promise.resolve(null),
  ]);
  const filtered = Boolean(f.method || f.q || f.from || f.to);
  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...overrides })) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/payments?${qs}` : "/payments";
  };

  const oldest = s.oldestPendingAt ? (now - s.oldestPendingAt.getTime()) / 60_000 : null;
  const tiles: StockTile[] = [
    {
      label: "Awaiting verification",
      value: formatMoney(s.pendingValue),
      hint: s.pendingCount ? `${s.pendingCount} payment${s.pendingCount === 1 ? "" : "s"} · oldest ${duration(oldest ?? 0)}` : "Nothing to verify",
      icon: Hourglass,
      tone: !s.pendingCount ? "muted" : oldest != null && oldest > SLOW_MINUTES ? "danger" : "warning",
      href: href({ status: "pending", page: "" }),
    },
    { label: "Collected today", value: formatMoney(s.todayValue), hint: `${s.todayCount} confirmed payment${s.todayCount === 1 ? "" : "s"}`, icon: Wallet, tone: s.todayValue ? "success" : "muted", href: `/payments?status=confirmed&from=${today}&to=${today}` },
    { label: "This month", value: formatMoney(s.monthValue), hint: "Confirmed so far", icon: CalendarDays, tone: "primary", href: `/payments?status=confirmed&from=${today.slice(0, 7)}-01&to=${today}` },
    customers
      ? { label: "Still owed", value: formatMoney(customers.receivable), hint: `${customers.owing} customer${customers.owing === 1 ? "" : "s"} with a balance`, icon: Landmark, tone: customers.owing ? "warning" : "muted", href: "/customers?owing=1&sort=balance" }
      : { label: "Rejected · 30 days", value: String(s.rejected30), hint: "Transfers or cheques that failed", icon: XCircle, tone: s.rejected30 ? "danger" : "muted", href: href({ status: "rejected", page: "" }) },
  ];

  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: addDaysIso(today, -1), to: addDaysIso(today, -1) },
    { key: "week", label: "Last 7 days", from: addDaysIso(today, -6), to: today },
    { key: "month", label: "This month", from: `${today.slice(0, 7)}-01`, to: today },
  ];
  const methods = (Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => ({ key: m, label: PAYMENT_METHODS[m].label, icon: METHOD_ICON[m], value: byMethod[m] ?? 0 }));
  const allCount = Object.values(counts).reduce((n, c) => n + c, 0);
  const pills = [
    ...(f.q ? [{ label: `“${f.q}”`, clear: href({ q: "", page: "" }) }] : []),
    ...(f.method ? [{ label: PAYMENT_METHODS[f.method as PaymentMethod]?.label ?? f.method, clear: href({ method: "", page: "" }) }] : []),
    ...(f.from || f.to
      ? [{ label: f.from && f.to ? (f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} – ${formatDate(f.to)}`) : f.from ? `From ${formatDate(f.from)}` : `Until ${formatDate(f.to)}`, clear: href({ from: "", to: "", page: "" }) }]
      : []),
  ];

  return (
    <>
      <StockTiles tiles={tiles} />

      {(queue.length > 0 || value > 0) && (
        <div className={cn("grid gap-4", queue.length > 0 && value > 0 && "lg:grid-cols-[1.3fr_1fr]")}>
          {queue.length > 0 && (
            <section aria-label="Waiting for verification" className="pay-queue surface grid content-start gap-3 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
                  <span className="ldg-dot pay-queue-dot" aria-hidden />
                  Waiting for verification
                </h2>
                {s.pendingCount > queue.length && (
                  <Link href={href({ status: "pending", page: "" })} className="text-xs font-semibold text-primary hover:underline">
                    See all {s.pendingCount}
                  </Link>
                )}
              </div>
              <ul className="grid gap-2">
                {queue.map((q) => {
                  const Icon = METHOD_ICON[q.method];
                  const age = (now - new Date(q.receivedAt).getTime()) / 60_000;
                  return (
                    <li key={q.id} className="pay-queue-item relative flex items-center gap-3 rounded-lg p-2.5">
                      <span className="pay-method-icon flex size-9 shrink-0 items-center justify-center rounded-lg" data-method={q.method} aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1 leading-tight">
                        <Link href={`/payments/${q.id}`} className="truncate text-sm font-semibold after:absolute after:inset-0 hover:text-primary">
                          {q.customerName ?? "Walk-in"} · {formatMoney(q.amount)}
                        </Link>
                        <span className="truncate text-[11px] text-subtle">
                          {PAYMENT_METHODS[q.method].label}
                          {q.chequeNo ? ` · Chq ${q.chequeNo}` : q.referenceNo ? ` · ${q.referenceNo}` : ""} · {q.collectedByName}
                        </span>
                      </span>
                      <span className={cn("ldg-wait shrink-0", age > SLOW_MINUTES && "is-slow")}>
                        <Hourglass className="size-3" aria-hidden />
                        {duration(age)}
                      </span>
                      {verifier && (
                        <Link href={`/payments/${q.id}`} className={cn(buttonVariants({ size: "sm" }), "relative z-10 shrink-0")}>
                          <BadgeCheck /> Verify
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {value > 0 && (
            <section aria-label="Confirmed by method" className="surface grid content-start gap-3 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Confirmed by method</h2>
                <span className="text-xs text-subtle tabular-nums">{formatMoney(value)} in this view</span>
              </div>
              <div className="pay-split" aria-hidden>
                {methods.map((m) => (m.value > 0 ? <span key={m.key} data-method={m.key} style={{ flexGrow: m.value }} /> : null))}
              </div>
              <ul className="grid gap-1.5 text-sm">
                {methods.map((m) => (
                  <li key={m.key} className="flex items-center justify-between gap-2">
                    <Link href={href({ method: f.method === m.key ? "" : m.key, page: "" })} className="pay-method" data-method={m.key} data-active={f.method === m.key ? "" : undefined}>
                      <m.icon className="size-3.5" aria-hidden /> {m.label}
                    </Link>
                    <span className="tabular-nums">
                      <strong className="font-semibold">{formatMoney(m.value)}</strong>
                      <span className="ml-1.5 text-xs text-subtle">{Math.round((m.value / value) * 100)}%</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Card className="animate-in overflow-hidden">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5 border-b border-border p-4 sm:px-5">
          {TABS.map((t) => {
            const n = t.value ? (counts[t.value] ?? 0) : allCount;
            return (
              <Link key={t.value || "all"} href={href({ status: t.value, page: "" })} aria-current={f.status === t.value ? "page" : undefined} className="ldg-tab" data-tone={t.tone} data-active={f.status === t.value ? "" : undefined}>
                {t.tone && <span className="ldg-dot" aria-hidden />}
                {t.label}
                {n > 0 && <span className="ldg-tab-count">{n}</span>}
              </Link>
            );
          })}
        </nav>
        <LiveForm action="/payments" className="pay-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5 xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]">
          {f.status && <input type="hidden" name="status" value={f.status} />}
          <div className="col-span-2 grid gap-1.5 md:col-span-1">
            <Label htmlFor="pq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="pq" name="q" type="search" defaultValue={f.q} placeholder="PAY no., customer, reference, cheque…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          <div className="col-span-2 grid gap-1.5 md:col-span-1">
            <Label htmlFor="pmethod" className="text-xs">
              Method
            </Label>
            <Select id="pmethod" name="method" defaultValue={f.method}>
              <option value="">All methods</option>
              {Object.entries(PAYMENT_METHODS).map(([v, m]) => (
                <option key={v} value={v}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pfrom" className="text-xs">
              From
            </Label>
            <Input id="pfrom" name="from" type="date" defaultValue={f.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pto" className="text-xs">
              To
            </Label>
            <Input id="pto" name="to" type="date" defaultValue={f.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href={href({ method: "", q: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 xl:col-span-5">
            <span className="mr-1 text-xs font-semibold text-subtle">Received:</span>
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

        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              <strong className="font-semibold text-foreground tabular-nums">{total}</strong> payment{total === 1 ? "" : "s"} · <strong className="font-semibold text-foreground tabular-nums">{formatMoney(value)}</strong> confirmed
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
            icon={f.status === "pending" ? BadgeCheck : Wallet}
            title={f.status === "pending" ? "Nothing waiting for verification" : "No payments here"}
            description={f.status === "pending" ? "Every transfer and cheque has been checked." : filtered ? "Try other filters." : undefined}
          />
        ) : (
          <div className="pt-3">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Payment</TH>
                  <TH>Customer</TH>
                  <TH>Method</TH>
                  <TH>For</TH>
                  <TH>Collected by</TH>
                  <TH className="text-right">Amount</TH>
                  <TH>Status</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((r, i) => {
                  const tone = STATUS_TONE[r.status] ?? "muted";
                  const MIcon = METHOD_ICON[r.method];
                  const SIcon = SOURCE_ICON[r.source];
                  const docs = r.documents ? r.documents.split(", ") : [];
                  const name = r.customerId ? (r.businessName ?? r.customerName ?? "") : "";
                  const waitMin = r.status === "pending" ? (now - new Date(r.receivedAt).getTime()) / 60_000 : null;
                  return (
                    <TR key={r.id} className="ldg-row pay-row relative" data-tone={tone} style={{ "--i": i } as CSSProperties}>
                      <TD>
                        <div className="grid leading-tight">
                          <Link href={`/payments/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                            {r.number}
                          </Link>
                          <span className="text-xs whitespace-nowrap text-subtle" title={formatDateTime(r.receivedAt)}>
                            {formatRelative(r.receivedAt, now)}
                          </span>
                        </div>
                      </TD>
                      <TD>
                        {name ? (
                          <span className="flex min-w-32 items-center gap-2">
                            <Avatar name={name} className="size-7 text-[10px]" />
                            <span className="truncate text-sm font-medium">{name}</span>
                          </span>
                        ) : (
                          <span className="text-sm text-subtle">Walk-in</span>
                        )}
                      </TD>
                      <TD>
                        <div className="grid justify-items-start gap-0.5">
                          <span className="pay-method" data-method={r.method}>
                            <MIcon className="size-3.5" aria-hidden /> {PAYMENT_METHODS[r.method].label}
                          </span>
                          {(r.referenceNo || r.chequeNo) && <span className="font-mono text-[11px] text-subtle">{r.chequeNo ? `Chq ${r.chequeNo}` : r.referenceNo}</span>}
                        </div>
                      </TD>
                      <TD>
                        {docs.length ? (
                          <span className="flex items-center gap-1" title={docs.join(", ")}>
                            <span className="pay-doc">{docs[0]}</span>
                            {docs.length > 1 && <span className="pay-doc">+{docs.length - 1}</span>}
                          </span>
                        ) : (
                          <span className="pay-doc" data-kind="advance">
                            Advance
                          </span>
                        )}
                      </TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <div className="grid leading-tight">
                            <span className="text-sm whitespace-nowrap">{r.collectedByName}</span>
                            <span className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap text-subtle">
                              <SIcon className="size-3" aria-hidden />
                              {PAYMENT_SOURCE[r.source]}
                            </span>
                          </div>
                        </div>
                      </TD>
                      <TD className="text-right whitespace-nowrap">
                        <span className={cn("font-semibold tabular-nums", (r.status === "rejected" || r.status === "voided") && "text-subtle line-through")}>{formatMoney(r.amount)}</span>
                      </TD>
                      <TD>
                        <div className="grid justify-items-start gap-1">
                          <span className="ldg-status" data-tone={tone} title={PAYMENT_STATUS[r.status].label}>
                            <span className="ldg-dot" aria-hidden />
                            {r.status === "pending" ? "To verify" : PAYMENT_STATUS[r.status].label}
                          </span>
                          {waitMin != null && (
                            <span className={cn("ldg-wait", waitMin > SLOW_MINUTES && "is-slow")}>
                              <Hourglass className="size-3" aria-hidden />
                              waiting {duration(waitMin)}
                            </span>
                          )}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </div>
        )}
        {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
      </Card>
    </>
  );
}

function PaymentsSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={10} />
    </>
  );
}
