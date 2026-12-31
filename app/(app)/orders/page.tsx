import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CalendarClock, ChevronRight, ClipboardCheck, ClipboardList, Plus, RotateCcw, Search, SlidersHorizontal, Truck, Wallet, X, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { areaOptions } from "@/lib/data/customers";
import { isTeamScoped } from "@/lib/data/delivery";
import { listOrders, ORDER_PAGE_SIZE, orderStatusCounts, orderSummary } from "@/lib/data/orders";
import { firstParam, parsePage } from "@/lib/data/search";
import type { OrderStatus } from "@/lib/db/schema";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { ORDER_STATUS } from "@/lib/order-labels";
import { cn } from "@/lib/utils";
import { OrderTable, STATUS_TONE } from "./order-table";
import { OrderTabsFor } from "./order-tabs";
import { getRoute } from "@/lib/data/routes";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Orders and samples" };

type Props = PageProps<"/orders">;

/** The normal flow, shown as connected steps; exceptions sit to the right. */
const PIPELINE: OrderStatus[] = ["draft", "confirmed", "assigned", "out_for_delivery", "delivered"];
const EXCEPTIONS: OrderStatus[] = ["partially_delivered", "failed", "cancelled"];

/** YYYY-MM-DD shifted by whole days. */
function shiftDay(day: string, days: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function OrdersPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Orders and samples"
        description="Call-center orders from entry to delivery, and the sample packages handed out. Search by order number, customer name or phone."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={null}>
        <OrderTabsFor />
      </Suspense>
      <Suspense fallback={<OrdersSkeleton />}>
        <Orders searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewButton() {
  const { allowed } = await authorize("orders.create");
  if (!allowed) return null;
  return (
    <div className="flex flex-wrap gap-2"><Link href="/orders/calendar" className={buttonVariants({variant:"outline"})}><CalendarCheck/> Monthly calendar</Link>
    <Link href="/orders/new" className={buttonVariants()}>
      <Plus /> New order
    </Link></div>
  );
}

type Tone = "primary" | "success" | "warning" | "danger" | "violet" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  violet: "bg-[oklch(0.6_0.17_295)]/14 text-[oklch(0.55_0.17_295)]",
  muted: "bg-foreground/6 text-subtle",
};

async function Orders({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("orders.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status) || "open";
  const f = { q: firstParam(sp.q), areaId: firstParam(sp.area), from: firstParam(sp.from), to: firstParam(sp.to), routeId: firstParam(sp.route) };
  const page = parsePage(sp.page);
  const now = requestTime();
  const today = todayIso();
  const routeRow = f.routeId ? await getRoute(f.routeId) : null;
  const [{ rows, total }, counts, summary, areas] = await Promise.all([
    listOrders({ ...f, status: status === "all" ? "" : status, page }, user),
    orderStatusCounts(user),
    orderSummary(user, today),
    areaOptions(),
  ]);
  const teamRole = isTeamScoped(user);
  const filtered = Boolean(f.q || f.areaId || f.from || f.to || f.routeId);

  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string> = { status: status === "open" ? "" : status, q: f.q, area: f.areaId, from: f.from, to: f.to, route: f.routeId, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/orders?${qs}` : "/orders";
  };

  const tomorrow = shiftDay(today, 1);
  const yesterday = shiftDay(today, -1);
  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "tomorrow", label: "Tomorrow", from: tomorrow, to: tomorrow },
    { key: "week", label: "Next 7 days", from: today, to: shiftDay(today, 6) },
    { key: "overdue", label: "Overdue", from: "", to: yesterday },
  ];

  const tiles: { label: string; value: string | number; hint: string; icon: LucideIcon; tone: Tone; href: string }[] = [
    { label: "Due today", value: summary.dueToday, hint: "Open orders for today", icon: CalendarCheck, tone: summary.dueToday ? "primary" : "muted", href: "/orders?from=" + today + "&to=" + today },
    { label: "Overdue", value: summary.overdue, hint: "Delivery date has passed", icon: CalendarClock, tone: summary.overdue ? "danger" : "muted", href: "/orders?to=" + yesterday },
    ...(!teamRole
      ? [
          { label: "To confirm", value: summary.toConfirm, hint: "Not confirmed yet", icon: ClipboardCheck, tone: (summary.toConfirm ? "warning" : "muted") as Tone, href: "/orders?status=draft" },
          { label: "Ready for a team", value: summary.toAssign, hint: "Waiting to be assigned", icon: Truck, tone: (summary.toAssign ? "violet" : "muted") as Tone, href: "/orders?status=confirmed" },
        ]
      : []),
    { label: "Open value", value: formatMoney(summary.openValue), hint: `${summary.openCount} open order${summary.openCount === 1 ? "" : "s"}`, icon: Wallet, tone: "success", href: "/orders" },
  ];

  const areaLabel = areas.find((a) => a.id === f.areaId)?.label;
  const pills = [
    ...(routeRow ? [{ label: `Route ${routeRow.route.code} ${routeRow.route.name}`, clear: href({ route: "", page: "" }) }] : []),
    ...(f.q ? [{ label: `“${f.q}”`, clear: href({ q: "", page: "" }) }] : []),
    ...(areaLabel ? [{ label: areaLabel, clear: href({ area: "", page: "" }) }] : []),
    ...(f.from || f.to
      ? [{ label: f.from && f.to ? (f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} – ${formatDate(f.to)}`) : f.from ? `From ${formatDate(f.from)}` : `Until ${formatDate(f.to)}`, clear: href({ from: "", to: "", page: "" }) }]
      : []),
  ];
  const from = total === 0 ? 0 : (page - 1) * ORDER_PAGE_SIZE + 1;
  const to = Math.min(total, page * ORDER_PAGE_SIZE);

  const statusLink = (value: string, label: string, tone?: string) => (
    <Link
      key={value}
      href={href({ status: value === "open" ? "" : value, page: "" })}
      aria-current={status === value ? "page" : undefined}
      className="ord-tab"
      data-tone={tone}
      data-active={status === value ? "" : undefined}
    >
      {tone && <span className="ord-status-dot" aria-hidden />}
      {label}
      {value !== "all" && (counts[value] ?? 0) > 0 && <span className="ord-tab-count">{counts[value]}</span>}
    </Link>
  );

  return (
    <>
      {teamRole && (
        <Alert variant="info" title="Your team's orders">
          Orders the office has given to your delivery team. Record deliveries from Deliveries → Today&apos;s run.
        </Alert>
      )}

      <div className={cn("grid grid-cols-2 gap-3", tiles.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-3")}>
        {tiles.map((t, i) => (
          <Link
            key={t.label}
            href={t.href}
            className={cn("ord-tile surface grid gap-1.5 rounded-xl p-4", tiles.length % 2 === 1 && i === tiles.length - 1 && "col-span-2 lg:col-span-1")}
            data-tone={t.tone}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-subtle">{t.label}</span>
              <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                <t.icon className="size-4" />
              </span>
            </span>
            <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
            <span className="truncate text-xs text-subtle">{t.hint}</span>
          </Link>
        ))}
      </div>

      <Card className="animate-in overflow-hidden">
        {/* Status: the flow as connected steps, then exceptions. */}
        <nav aria-label="Filter by status" className="ord-tabs flex flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-border p-4 sm:px-5">
          {statusLink("open", "Open")}
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
          <span className="ord-pipeline flex flex-wrap items-center gap-1.5">
            {PIPELINE.map((s, i) => (
              <span key={s} className="flex items-center gap-1.5">
                {statusLink(s, ORDER_STATUS[s].label, STATUS_TONE[s])}
                {i < PIPELINE.length - 1 && <ChevronRight className="ord-pipeline-arrow size-3.5 shrink-0" aria-hidden />}
              </span>
            ))}
          </span>
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
          {EXCEPTIONS.map((s) => statusLink(s, ORDER_STATUS[s].label, STATUS_TONE[s]))}
          {statusLink("all", "All")}
        </nav>

        <LiveForm action="/orders" className="ord-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5 xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]">
          {status !== "open" && <input type="hidden" name="status" value={status} />}
          {f.routeId && <input type="hidden" name="route" value={f.routeId} />}
          <div className="col-span-2 grid gap-1.5 md:col-span-1">
            <Label htmlFor="oq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="oq" name="q" type="search" defaultValue={f.q} placeholder="Order no., customer, phone…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          <div className="col-span-2 grid gap-1.5 md:col-span-1">
            <Label htmlFor="oarea" className="text-xs">
              Area
            </Label>
            <Select id="oarea" name="area" defaultValue={f.areaId}>
              <option value="">All areas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ofrom" className="text-xs">
              Delivery from
            </Label>
            <Input id="ofrom" name="from" type="date" defaultValue={f.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="oto" className="text-xs">
              Delivery to
            </Label>
            <Input id="oto" name="to" type="date" defaultValue={f.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href={href({ q: "", area: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 xl:col-span-5">
            <span className="mr-1 text-xs font-semibold text-subtle">Delivery:</span>
            {presets.map((p) => {
              const active = f.from === p.from && f.to === p.to;
              return (
                <Link
                  key={p.key}
                  href={href({ from: active ? "" : p.from, to: active ? "" : p.to, page: "" })}
                  className="ord-preset"
                  data-kind={p.key}
                  data-active={active ? "" : undefined}
                  aria-current={active ? "true" : undefined}
                >
                  {p.label}
                  {p.key === "overdue" && summary.overdue > 0 && <span className="ord-tab-count">{summary.overdue}</span>}
                </Link>
              );
            })}
          </div>
        </LiveForm>

        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              Showing <strong className="font-semibold text-foreground tabular-nums">{from}</strong>–<strong className="font-semibold text-foreground tabular-nums">{to}</strong> of{" "}
              <strong className="font-semibold text-foreground tabular-nums">{total}</strong> orders · newest first
            </span>
            {pills.map((p) => (
              <Link key={p.label} href={p.clear} className="ord-filter-pill" title="Remove filter">
                {p.label} <X className="size-3" aria-hidden />
                <span className="sr-only">Remove filter</span>
              </Link>
            ))}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={filtered ? "No orders match" : status === "open" ? "No open orders" : "No orders here"}
            description={filtered ? "Try other filters or another status." : status === "open" ? "Everything has been delivered or closed." : undefined}
            action={
              filtered ? (
                <Link href={href({ q: "", area: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <RotateCcw /> Clear filters
                </Link>
              ) : can(user.role, "orders.create") ? (
                <Link href="/orders/new" className={buttonVariants({ size: "sm" })}>
                  <Plus /> Take an order
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="pt-3">
            <OrderTable rows={rows} today={today} now={now} />
          </div>
        )}
        {total > 0 && <Pagination page={page} pageSize={ORDER_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
      </Card>
    </>
  );
}

function OrdersSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={10} />
    </>
  );
}
