import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Banknote, CircleSlash, CreditCard, Percent, Receipt, RotateCcw, Search, Settings2, ShoppingBag, ShoppingCart, SlidersHorizontal, Store, TrendingUp, Truck, Wallet, X, type LucideIcon } from "lucide-react";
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
import { can, canSeeCost } from "@/lib/auth/permissions";
import { isTeamScoped, teamOptions } from "@/lib/data/delivery";
import { listSales, SALE_PAGE_SIZE, salesBreakdown } from "@/lib/data/pos";
import { firstParam, parsePage } from "@/lib/data/search";
import { addDaysIso, formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { teamHue } from "../deliveries/delivery-table";

export const metadata: Metadata = { title: "Sales" };

type Props = PageProps<"/sales">;

const METHOD: Record<string, { label: string; icon: LucideIcon }> = {
  cash: { label: "Cash", icon: Banknote },
  card: { label: "Card", icon: CreditCard },
  credit: { label: "On account", icon: Store },
};

const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", hour: "numeric", minute: "2-digit", hour12: true });
const colomboDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" });
const dayShortFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export default function SalesPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Sales & Money"
        title="Sales"
        description="Every invoice from the field POS. Search by invoice number, customer or seller."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense fallback={<SalesSkeleton />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HeaderActions() {
  const user = await requireUser();
  return (
    <>
      {can(user.role, "users.manage") && (
        <Link href="/sales/settings" className={buttonVariants({ variant: "outline" })}>
          <Settings2 /> Discount limit
        </Link>
      )}
      {can(user.role, "pos.use") && (
        <Link href="/pos" className={buttonVariants()}>
          <ShoppingCart /> Open POS
        </Link>
      )}
    </>
  );
}

type Tone = "primary" | "success" | "warning" | "danger" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
};

/** "6 am" … "9 pm". */
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;

async function Sales({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "sales.view")) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const scoped = isTeamScoped(user);
  const f = {
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    from: firstParam(sp.from) || today,
    to: firstParam(sp.to) || today,
    teamId: scoped ? "" : firstParam(sp.team),
  };
  const page = parsePage(sp.page);
  const [{ rows, total, value, completed }, teams, b] = await Promise.all([
    listSales({ ...f, page }, user),
    scoped ? Promise.resolve([]) : teamOptions(),
    salesBreakdown({ q: f.q, from: f.from, to: f.to, teamId: f.teamId }, user),
  ]);
  const showCost = canSeeCost(user.role);
  const voided = total - completed;

  const href = (o: Partial<Record<"q" | "status" | "from" | "to" | "team", string>> & { page?: number } = {}) => {
    const m = { q: f.q, status: f.status, from: f.from, to: f.to, team: f.teamId, ...o };
    const params = new URLSearchParams();
    for (const k of ["q", "status", "from", "to", "team"] as const) if (m[k]) params.set(k, m[k]!);
    if (o.page && o.page > 1) params.set("page", String(o.page));
    return `/sales?${params.toString()}`;
  };

  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: addDaysIso(today, -1), to: addDaysIso(today, -1) },
    { key: "week", label: "Last 7 days", from: addDaysIso(today, -6), to: today },
    { key: "month", label: "This month", from: `${today.slice(0, 7)}-01`, to: today },
  ];
  const periodLabel = f.from === f.to ? (f.from === today ? "Today" : formatDate(f.from)) : `${formatDate(f.from)} – ${formatDate(f.to)}`;

  const avg = completed ? value / completed : 0;
  const profit = value - b.cost;
  const margin = value > 0 ? Math.round((profit / value) * 1000) / 10 : null;
  const grossBefore = value + b.discounts;
  const discountPct = grossBefore > 0 ? Math.round((b.discounts / grossBefore) * 1000) / 10 : 0;

  const tiles: { label: string; value: string; hint: string; icon: LucideIcon; tone: Tone }[] = [
    { label: "Sales", value: String(completed), hint: voided ? `${voided} voided` : `${b.customers} registered · ${b.walkIns} walk-in`, icon: Receipt, tone: "primary" },
    { label: "Takings", value: formatMoney(value), hint: completed ? `Average sale ${formatMoney(avg)}` : "Nothing sold yet", icon: Wallet, tone: value ? "success" : "muted" },
    { label: "Discounts given", value: formatMoney(b.discounts), hint: `${discountPct}% of the full price`, icon: Percent, tone: discountPct > 5 ? "warning" : "muted" },
    showCost
      ? { label: "Gross profit", value: formatMoney(profit), hint: margin == null ? "No sales" : `${margin}% margin`, icon: TrendingUp, tone: margin == null ? "muted" : margin < 5 ? "danger" : margin < 12 ? "warning" : "success" }
      : { label: "Voided", value: String(voided), hint: "Cancelled after the sale", icon: CircleSlash, tone: voided ? "danger" : "muted" },
  ];

  // Timeline buckets: hours 6 am–9 pm for one day (widened to any hour with sales), else every day in range.
  const byBucket = new Map(b.timeline.map((x) => [x.bucket, x]));
  let buckets: { key: string; label: string; value: number; count: number }[] = [];
  if (b.oneDay) {
    const hours = b.timeline.map((x) => Number(x.bucket));
    const lo = Math.min(6, ...hours);
    const hi = Math.max(21, ...hours);
    for (let h = lo; h <= hi; h++) {
      const x = byBucket.get(String(h));
      buckets.push({ key: String(h), label: hourLabel(h), value: x?.value ?? 0, count: x?.count ?? 0 });
    }
  } else {
    const days = Math.round((Date.parse(`${f.to}T00:00:00Z`) - Date.parse(`${f.from}T00:00:00Z`)) / 86_400_000);
    if (days >= 0 && days <= 62) {
      for (let i = 0; i <= days; i++) {
        const d = addDaysIso(f.from, i);
        const x = byBucket.get(d);
        buckets.push({ key: d, label: dayShortFmt.format(new Date(`${d}T00:00:00Z`)), value: x?.value ?? 0, count: x?.count ?? 0 });
      }
    } else {
      buckets = b.timeline.map((x) => ({ key: x.bucket, label: dayShortFmt.format(new Date(`${x.bucket}T00:00:00Z`)), value: x.value, count: x.count }));
    }
  }
  const maxBucket = Math.max(1, ...buckets.map((x) => x.value));
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 8));
  const best = buckets.reduce<(typeof buckets)[number] | null>((m, x) => (x.value > (m?.value ?? 0) ? x : m), null);

  const methods = (["cash", "card", "credit"] as const).map((k) => ({ key: k, ...METHOD[k], value: b[k] }));
  const sellerMax = Math.max(1, ...b.sellers.map((x) => x.value));
  const teamName = teams.find((t) => t.id === f.teamId)?.name;

  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="sal-tile surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-subtle">{t.label}</span>
              <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                <t.icon className="size-4" />
              </span>
            </span>
            <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
            <span className="truncate text-xs text-subtle">{t.hint}</span>
          </div>
        ))}
      </div>

      {completed > 0 && (
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <section aria-label="Sales over time" className="surface grid content-start gap-3 rounded-xl p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-sm font-semibold">{b.oneDay ? `By hour · ${periodLabel}` : `By day · ${periodLabel}`}</h2>
              {best && (
                <p className="text-xs text-subtle">
                  Busiest: <strong className="text-foreground">{best.label}</strong> · {formatMoney(best.value)}
                </p>
              )}
            </div>
            <div className="sal-chart" role="img" aria-label={`Sales ${b.oneDay ? "by hour" : "by day"}, busiest ${best?.label ?? "none"}`}>
              {buckets.map((x, i) => (
                <div key={x.key} className="sal-col" title={`${x.label}: ${formatMoney(x.value)} · ${x.count} sale${x.count === 1 ? "" : "s"}`}>
                  <span className="sal-bar" data-best={best?.key === x.key ? "" : undefined} style={{ "--h": `${(x.value / maxBucket) * 100}%`, "--i": i } as CSSProperties} />
                  <span className="sal-tick">{i % labelEvery === 0 ? x.label : ""}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="Payment and sellers" className="surface grid content-start gap-5 rounded-xl p-4 sm:p-5">
            <div className="grid gap-2.5">
              <h2 className="text-sm font-semibold">How customers paid</h2>
              <div className="sal-split" aria-hidden>
                {methods.map((m) => (m.value > 0 ? <span key={m.key} data-method={m.key} style={{ flexGrow: m.value }} /> : null))}
              </div>
              <ul className="grid gap-1.5 text-sm">
                {methods.map((m) => (
                  <li key={m.key} className="flex items-center justify-between gap-2">
                    <span className="sal-pay" data-method={m.key}>
                      <m.icon className="size-3.5" aria-hidden /> {m.label}
                    </span>
                    <span className="tabular-nums">
                      <strong className="font-semibold">{formatMoney(m.value)}</strong>
                      <span className="ml-1.5 text-xs text-subtle">{value ? Math.round((m.value / value) * 100) : 0}%</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {b.sellers.length > 0 && (
              <div className="grid gap-2.5">
                <h2 className="text-sm font-semibold">Top sellers</h2>
                <ol className="grid gap-2">
                  {b.sellers.map((x, i) => (
                    <li key={x.sellerName} className="grid gap-1">
                      <span className="flex items-center justify-between gap-2 text-sm">
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span className="sal-rank tabular-nums">{i + 1}</span>
                          <Avatar name={x.sellerName} className="size-6 text-[9px]" />
                          <span className="truncate font-medium">{x.sellerName}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <strong className="font-semibold">{formatMoney(x.value)}</strong>
                          <span className="ml-1.5 text-xs text-subtle">{x.count}</span>
                        </span>
                      </span>
                      <span className="sal-seller-bar" aria-hidden>
                        <span style={{ width: `${(x.value / sellerMax) * 100}%` }} />
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        </div>
      )}

      <Card className="animate-in overflow-hidden">
        <Form action="/sales" className={cn("sal-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5", scoped ? "xl:grid-cols-[1.4fr_0.8fr_0.8fr_auto]" : "xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]")}>
          {f.status && <input type="hidden" name="status" value={f.status} />}
          <div className={cn("col-span-2 grid gap-1.5", !scoped && "md:col-span-1")}>
            <Label htmlFor="sq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="sq" name="q" type="search" defaultValue={f.q} placeholder="INV no., customer, seller…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          {!scoped && (
            <div className="col-span-2 grid gap-1.5 md:col-span-1">
              <Label htmlFor="steam" className="text-xs">
                Team
              </Label>
              <Select id="steam" name="team" defaultValue={f.teamId}>
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="sfrom" className="text-xs">
              From
            </Label>
            <Input id="sfrom" name="from" type="date" defaultValue={f.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sto" className="text-xs">
              To
            </Label>
            <Input id="sto" name="to" type="date" defaultValue={f.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            <Link href="/sales" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Back to today" title="Back to today">
              <RotateCcw />
            </Link>
          </div>
          <div className={cn("col-span-2 flex flex-wrap items-center gap-1.5", scoped ? "xl:col-span-4" : "xl:col-span-5")}>
            <span className="mr-1 text-xs font-semibold text-subtle">Period:</span>
            {presets.map((p) => {
              const on = f.from === p.from && f.to === p.to;
              return (
                <Link key={p.key} href={href({ from: p.from, to: p.to })} className="sal-preset" data-active={on ? "" : undefined} aria-current={on ? "true" : undefined}>
                  {p.label}
                </Link>
              );
            })}
          </div>
        </Form>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <nav aria-label="Status" className="flex flex-wrap gap-1.5">
            {[
              { key: "", label: "All", count: total },
              { key: "completed", label: "Completed", count: completed, tone: "success" },
              { key: "voided", label: "Voided", count: voided, tone: "danger" },
            ].map((t) => (
              <Link key={t.key || "all"} href={href({ status: t.key })} className="ldg-tab" data-tone={t.tone} data-active={f.status === t.key ? "" : undefined} aria-current={f.status === t.key ? "page" : undefined}>
                {t.tone && <span className="ldg-dot" aria-hidden />}
                {t.label}
                <span className="ldg-tab-count">{t.count}</span>
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2 text-sm text-subtle">
            <span>
              {periodLabel} · <strong className="font-semibold text-foreground tabular-nums">{formatMoney(value)}</strong> sold
            </span>
            {f.q && (
              <Link href={href({ q: "" })} className="sal-pill" title="Clear search">
                “{f.q}” <X className="size-3" aria-hidden />
              </Link>
            )}
            {teamName && (
              <Link href={href({ team: "" })} className="sal-pill" title="All teams">
                {teamName} <X className="size-3" aria-hidden />
              </Link>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No sales in this period"
            description={f.from === today && f.to === today ? "Sales made on the field POS today will appear here." : "Try another period or clear the search."}
            action={
              can(user.role, "pos.use") ? (
                <Link href="/pos" className={buttonVariants({ size: "sm" })}>
                  <ShoppingCart /> Open POS
                </Link>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Invoice</TH>
                <TH>Customer</TH>
                <TH>Sold by</TH>
                <TH>Payment</TH>
                <TH className="text-right">Total</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => {
                const m = METHOD[r.paymentMethod] ?? METHOD.cash;
                const isToday = colomboDayFmt.format(new Date(r.createdAt)) === today;
                const walkIn = !r.customerId;
                return (
                  <TR key={r.id} className="sal-row relative" data-voided={r.status === "voided" ? "" : undefined} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <Link href={`/sales/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                          {r.number}
                        </Link>
                        <span className="text-xs whitespace-nowrap text-subtle" title={formatDateTime(r.createdAt)}>
                          {isToday ? `Today, ${timeFmt.format(new Date(r.createdAt))}` : formatDateTime(r.createdAt)}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex min-w-40 items-center gap-2">
                        {walkIn ? (
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground/6 text-subtle" aria-hidden>
                            <ShoppingBag className="size-3.5" />
                          </span>
                        ) : (
                          <Avatar name={r.customerName} className="size-7 text-[10px]" />
                        )}
                        <span className="grid min-w-0 leading-tight">
                          <span className="truncate text-sm font-medium">{r.customerName}</span>
                          <span className="text-[11px] text-subtle">
                            {walkIn ? "Walk-in" : "Registered"} · {r.items} item{r.items === 1 ? "" : "s"}
                          </span>
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
                          <Avatar name={r.sellerName} className="size-5 text-[8px]" />
                          {r.sellerName}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="dlv-team" style={{ "--team-hue": teamHue(r.teamName) } as CSSProperties}>
                            <Truck className="size-3" aria-hidden />
                            {r.teamName}
                          </span>
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <span className="sal-pay" data-method={r.paymentMethod}>
                        <m.icon className="size-3.5" aria-hidden /> {m.label}
                      </span>
                    </TD>
                    <TD className="text-right whitespace-nowrap">
                      <span className="grid justify-items-end leading-tight">
                        <span className="sal-amount font-semibold tabular-nums">{formatMoney(r.total)}</span>
                        {r.discountPercent > 0 && <span className="sal-off">{r.discountPercent}% off</span>}
                      </span>
                    </TD>
                    <TD>
                      <span className="ldg-status" data-tone={r.status === "voided" ? "danger" : "success"}>
                        <span className="ldg-dot" aria-hidden />
                        {r.status === "voided" ? "Voided" : "Completed"}
                      </span>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={SALE_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
      </Card>
    </div>
  );
}

function SalesSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-56 rounded-xl" />
      <TableSkeleton rows={10} />
    </div>
  );
}
