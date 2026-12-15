import { cache, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  CalendarClock,
  CircleCheck,
  ClipboardList,
  CreditCard,
  FilePen,
  HandCoins,
  PackageX,
  ReceiptText,
  ScanSearch,
  ShieldAlert,
  TrendingUp,
  Trophy,
  Users,
  BellRing,
  PackageCheck,
  Truck,
  Undo2,
  Wallet,
  Warehouse,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Sparkline } from "@/components/dashboard/sparkline";
import { ReportChart } from "@/components/report-chart";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableLabels } from "@/components/ui/table-labels";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { viewerOf } from "@/lib/cache";
import * as cached from "@/lib/data/cached";
import { salesScopeOf } from "@/lib/data/dashboard";
import { isTeamScoped } from "@/lib/data/delivery";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { formatDate, formatMoney } from "@/lib/format";
import { round2 } from "@/lib/reports/core";
import { compact } from "@/lib/reports/format";
import { cn } from "@/lib/utils";
import { canUseVehicleStock } from "@/lib/vehicle-stock-labels";

/** Shared per request: the KPI row and the trend chart read the same numbers. */
/** Figures come from the shared cache (lib/data/cached.ts); React cache dedupes within a request. */
const viewer = cache((user: CurrentUser) => viewerOf(user));
const overview = cache((user: CurrentUser, today: string) => cached.salesOverview(viewer(user), today));
const payments = cache((user: CurrentUser, today: string) => cached.paymentDashboard(today, viewer(user)));
const stockSummary = cache(() => cached.inventorySummary());

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function TitleIcon({ icon: Icon, accent }: { icon: LucideIcon; accent: Accent }) {
  return (
    <span
      style={{ "--tile": ACCENT[accent] } as CSSProperties}
      className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklch,var(--tile)_14%,transparent)] text-[var(--tile)]"
      aria-hidden
    >
      <Icon className="size-3.5" />
    </span>
  );
}

function ReportLink({ user, href, children = "Full report" }: { user: CurrentUser; href: string; children?: ReactNode }) {
  if (!can(user.role, "reports.view") && !can(user.role, "reports.financial")) return null;
  return (
    <Link href={href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
      {children} <ArrowRight />
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* KPI tiles — chosen by what the user is responsible for              */
/* ------------------------------------------------------------------ */

type Accent = "blue" | "green" | "amber" | "red" | "slate";
type Tile = {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  accent: Accent;
  href?: string;
  /** Change against a comparable earlier value, e.g. yesterday. */
  delta?: { now: number; before: number; label: string };
  spark?: number[];
};

const ACCENT: Record<Accent, string> = {
  blue: "var(--chart-1)",
  green: "var(--chart-2)",
  amber: "var(--chart-3)",
  red: "var(--destructive)",
  slate: "color-mix(in oklch, var(--foreground) 55%, transparent)",
};

function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before && !now) return null;
  const up = now >= before;
  const text = before ? `${up ? "▲" : "▼"} ${Math.abs(Math.round(((now - before) / before) * 100))}%` : "▲ new";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
        up ? "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]" : "bg-destructive/12 text-destructive",
      )}
      title={`${label}: ${formatMoney(before)}`}
    >
      {text} <span className="font-semibold opacity-80">{label}</span>
    </span>
  );
}

export async function KpiRow({ user, today }: { user: CurrentUser; today: string }) {
  const tiles: Tile[] = [];
  const scope = salesScopeOf(user);
  const who = scope === "team" ? "Team sales" : scope === "mine" ? "My sales" : "Sales";

  if (can(user.role, "sales.view")) {
    const s = await overview(user, today);
    const daily = s.days.map((d) => round2(d.pos + d.orders));
    const yesterday = daily[daily.length - 2] ?? 0;
    tiles.push(
      {
        label: `${who} today`,
        value: formatMoney(s.today),
        hint: `${plural(s.todayInvoices, "invoice")} · ${plural(s.todayDeliveries, "delivery", "deliveries")}`,
        icon: TrendingUp,
        accent: "blue",
        href: "/sales",
        delta: { now: s.today, before: yesterday, label: "vs yesterday" },
      },
      {
        label: `${who} this month`,
        value: formatMoney(s.month),
        hint: `${plural(s.monthInvoices, "invoice")} · ${plural(s.monthDeliveries, "delivery", "deliveries")}`,
        icon: ReceiptText,
        accent: "green",
        href: can(user.role, "reports.view") ? "/reports/sales-summary" : "/sales",
        spark: daily.slice(-14),
      },
    );
  }
  if (can(user.role, "inventory.view") && !can(user.role, "sales.view")) {
    const inv = await stockSummary();
    tiles.push(
      {
        label: "Stock value",
        value: formatMoney(inv.value),
        hint: `${plural(inv.inStock, "product")} in stock`,
        icon: Warehouse,
        accent: "blue",
        href: "/inventory",
      },
      {
        label: "Low stock",
        value: String(inv.low),
        hint: "at or below alert level",
        icon: TriangleAlert,
        accent: inv.low > 0 ? "amber" : "slate",
        href: "/inventory?stock=low",
      },
      {
        label: "Out of stock",
        value: String(inv.out),
        hint: "nothing available",
        icon: PackageX,
        accent: inv.out > 0 ? "red" : "slate",
        href: "/inventory?stock=out",
      },
    );
  }
  if (can(user.role, "payments.view")) {
    const [c, owed] = await Promise.all([cached.collectionsOverview(viewer(user), today), cached.receivablesTotal()]);
    tiles.push(
      {
        label: "Collected today",
        value: formatMoney(c.today),
        hint: `${formatMoney(c.month)} this month`,
        icon: Banknote,
        accent: "green",
        href: "/payments",
        spark: c.days,
      },
      {
        label: "Customers owe",
        value: formatMoney(owed),
        hint: "unpaid invoices and deliveries",
        icon: HandCoins,
        accent: "amber",
        href: can(user.role, "reports.financial") ? "/reports/receivables-aging" : "/customers",
      },
    );
  } else if (isTeamScoped(user)) {
    const [d, m] = await Promise.all([cached.pendingDeliveries(viewer(user), today, 1), payments(user, today)]);
    tiles.push(
      {
        label: "Deliveries left today",
        value: String(d.total),
        hint: d.total ? "assigned or on the vehicle" : "all done",
        icon: Truck,
        accent: d.total ? "amber" : "green",
        href: "/deliveries/today",
      },
      {
        label: "Cash to hand over",
        value: formatMoney(m.cashInField),
        hint: m.cashInField ? "hand it over at the office" : "nothing in hand",
        icon: Wallet,
        accent: m.cashInField > 0 ? "red" : "slate",
        href: "/cash-handovers",
      },
    );
  }
  if (tiles.length < 4 && can(user.role, "inventory.approve") && !can(user.role, "sales.view")) {
    const [inv, v] = await Promise.all([stockSummary(), cached.vehicleStockSummary(viewer(user))]);
    const waiting = inv.pendingAdjustments + v.pendingLoadings + v.pendingReturns;
    tiles.push({
      label: "Waiting for you",
      value: String(waiting),
      hint: "approvals and returns to check",
      icon: ScanSearch,
      accent: waiting > 0 ? "red" : "green",
    });
  }
  if (!tiles.length) return null;

  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-4", tiles.length >= 4 ? "lg:grid-cols-4" : tiles.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
      {tiles.slice(0, 4).map((t) => {
        const body = (
          <>
            <span className="absolute inset-x-0 top-0 h-[3px] bg-[var(--tile)]" aria-hidden />
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] leading-tight font-bold tracking-wide text-subtle uppercase sm:text-xs">{t.label}</p>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_oklch,var(--tile)_14%,transparent)] text-[var(--tile)]">
                <t.icon className="size-4" aria-hidden />
              </span>
            </div>
            <div className="grid min-w-0 gap-1.5">
              <p className="truncate text-xl font-extrabold tracking-tight tabular-nums sm:text-[26px]">{t.value}</p>
              <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
                {t.delta && <Delta {...t.delta} />}
                <p className="min-w-0 truncate text-xs text-subtle">{t.hint}</p>
              </div>
            </div>
            {t.spark && <Sparkline values={t.spark} className="-mx-1 -mb-1 mt-auto h-7 w-[calc(100%+0.5rem)]" />}
          </>
        );
        const cls = "relative flex flex-col gap-3 overflow-hidden rounded-xl p-4 sm:p-5";
        return (
          <Card
            key={t.label}
            style={{ "--tile": ACCENT[t.accent] } as CSSProperties}
            className="animate-in min-w-0 transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)]"
          >
            {t.href ? (
              <Link href={t.href} className={cn(cls, "h-full focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none")}>
                {body}
              </Link>
            ) : (
              <div className={cn(cls, "h-full")}>{body}</div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Charts                                                               */
/* ------------------------------------------------------------------ */

export async function SalesTrendCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "sales.view")) return null;
  const s = await overview(user, today);
  const scope = salesScopeOf(user);
  const rows = s.days.map((d) => ({
    label: formatDate(d.day),
    pos: d.pos,
    orders: d.orders,
  }));
  const total = s.days.reduce((t, d) => t + d.pos + d.orders, 0);
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={TrendingUp} accent="blue" />
            {scope === "team" ? "Team sales" : scope === "mine" ? "My sales" : "Sales"} — last 30 days
          </CardTitle>
          <CardDescription>{formatMoney(total)} from POS invoices and delivered orders</CardDescription>
        </div>
        <ReportLink user={user} href="/reports/sales-summary" />
      </CardHeader>
      <CardContent>
        <ReportChart
          chart={{
            kind: "column",
            title: "",
            labelKey: "label",
            series: [
              { key: "pos", label: "POS" },
              { key: "orders", label: "Delivered orders" },
            ],
            format: "money",
          }}
          rows={rows}
        />
      </CardContent>
    </Card>
  );
}

export async function OrdersStatusCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "orders.view") || isTeamScoped(user)) return null;
  const data = await cached.ordersByStatus(today);
  const open = data.filter((d) => d.open);
  const openCount = open.reduce((s, d) => s + d.count, 0);
  const rows = data.filter((d) => d.count > 0).map((d) => ({ label: d.label, count: d.count }));
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={ClipboardList} accent="blue" />
            Orders by status
          </CardTitle>
          <CardDescription>
            {plural(openCount, "order")} in progress · {formatMoney(open.reduce((s, d) => s + d.value, 0))}
          </CardDescription>
        </div>
        <ReportLink user={user} href="/reports/orders-by-status" />
      </CardHeader>
      <CardContent>
        <ReportChart
          chart={{
            kind: "bar",
            title: "",
            labelKey: "label",
            series: [{ key: "count", label: "Orders" }],
            format: "int",
            limit: 12,
          }}
          rows={rows}
        />
      </CardContent>
    </Card>
  );
}

export async function TopProductsCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "sales.view")) return null;
  const data = await cached.topProducts(viewer(user), today);
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={Trophy} accent="amber" />
            Top products this month
          </CardTitle>
          <CardDescription>
            By sales value
            {salesScopeOf(user) === "all" ? "" : salesScopeOf(user) === "team" ? " — your team" : " — your sales"}
          </CardDescription>
        </div>
        <ReportLink user={user} href="/reports/sales-by-product" />
      </CardHeader>
      <CardContent>
        <ReportChart
          chart={{
            kind: "bar",
            title: "",
            labelKey: "name",
            series: [{ key: "revenue", label: "Sales" }],
            format: "money",
            limit: 8,
          }}
          rows={data}
        />
      </CardContent>
    </Card>
  );
}

export async function TeamPerformanceCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "sales.view") || isTeamScoped(user)) return null;
  const data = await cached.teamPerformance(today);
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={Users} accent="green" />
            Team performance this month
          </CardTitle>
          <CardDescription>
            {data.length
              ? `${plural(
                  data.reduce((s, t) => s + t.deliveries, 0),
                  "delivery",
                  "deliveries",
                )} completed by ${plural(data.length, "team")}`
              : "No active teams"}
          </CardDescription>
        </div>
        <ReportLink user={user} href="/reports/sales-by-team" />
      </CardHeader>
      <CardContent>
        <ReportChart
          chart={{
            kind: "bar",
            title: "",
            labelKey: "name",
            series: [
              { key: "pos", label: "POS" },
              { key: "orders", label: "Delivered orders" },
            ],
            format: "money",
          }}
          rows={data}
        />
      </CardContent>
    </Card>
  );
}

export async function VehiclePerformanceCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "sales.view") || isTeamScoped(user)) return null;
  const data = await cached.vehiclePerformance(today);
  if (!data.length) return null;
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={Truck} accent="blue" />
            Vehicle performance this month
          </CardTitle>
          <CardDescription>POS sales and deliveries per vehicle, money collected and today&apos;s sales</CardDescription>
        </div>
        <ReportLink user={user} href="/reports/vehicle-daily">
          Daily report
        </ReportLink>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ReportChart
          chart={{
            kind: "bar",
            title: "",
            labelKey: "vehicle",
            series: [
              { key: "pos", label: "POS" },
              { key: "delivered", label: "Delivered orders" },
            ],
            format: "money",
          }}
          rows={data}
        />
        <div className="rt overflow-x-auto" data-mobile="cards">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-bold tracking-wide text-subtle uppercase">
                <th className="py-2 pr-3 font-bold">Vehicle</th>
                <th className="py-2 pr-3 font-bold">Team</th>
                <th className="py-2 pr-3 text-right font-bold">Sales</th>
                <th className="py-2 pr-3 text-right font-bold">Collected</th>
                <th className="py-2 text-right font-bold">Today</th>
              </tr>
            </thead>
            <tbody>
              {data.map((v) => (
                <tr key={v.vehicle} className="border-b border-border last:border-0">
                  <td className="py-2 pr-3 font-medium whitespace-nowrap">
                    {v.vehicle}
                    {v.status === "maintenance" && (
                      <Badge variant="warning" className="ml-2">
                        Maintenance
                      </Badge>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-subtle">{v.team}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{formatMoney(v.total)}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{formatMoney(v.collected)}</td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">{v.today ? `Rs ${compact(v.today)}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableLabels />
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Work lists                                                           */
/* ------------------------------------------------------------------ */

type Waiting = {
  href: string;
  text: string;
  icon: LucideIcon;
  accent?: Accent;
};

/** Everything waiting for this user's decision or action, in one place. */
export async function WaitingForYouCard({ user, today }: { user: CurrentUser; today: string }) {
  const r = user.role;
  const approvesStock = can(r, "inventory.approve");
  const vehicle = canUseVehicleStock(r);
  const money = can(r, "payments.view") || can(r, "payments.collect");
  const assigns = can(r, "delivery.manage");
  const ordersManager = can(r, "orders.manage");
  if (!approvesStock && !vehicle && !money && !assigns && !ordersManager) return null;

  const [inv, v, m, unassigned, orders] = await Promise.all([
    approvesStock ? stockSummary() : null,
    vehicle ? cached.vehicleStockSummary(viewer(user)) : null,
    money ? payments(user, today) : null,
    assigns ? cached.unassignedOrderCount(today) : 0,
    ordersManager ? cached.orderDashboardStats(today) : null,
  ]);
  const items: Waiting[] = [];
  if (inv && inv.pendingAdjustments > 0)
    items.push({
      href: "/inventory/adjustments?status=pending",
      text: `${plural(inv.pendingAdjustments, "stock adjustment")} waiting for approval`,
      icon: ScanSearch,
    });
  if (v) {
    const approver = can(r, "transfers.approve");
    const checker = can(r, "returns.manage");
    if (v.pendingLoadings > 0)
      items.push({
        href: "/transfers?status=pending",
        text: `${plural(v.pendingLoadings, "loading request")} ${approver ? "waiting for your approval" : "waiting for Inventory"}`,
        icon: Truck,
      });
    if (v.pendingReturns > 0)
      items.push({
        href: "/returns?status=pending",
        text: `${plural(v.pendingReturns, "vehicle return")} ${checker ? "to count and check" : "waiting for Inventory"}`,
        icon: Undo2,
      });
    if (v.openDiscrepancies > 0)
      items.push({
        href: "/returns/discrepancies",
        text: `${v.openDiscrepancies} open stock discrepanc${v.openDiscrepancies === 1 ? "y" : "ies"}${v.openShortValue ? ` — ${formatMoney(v.openShortValue)} missing` : ""}`,
        icon: ShieldAlert,
        accent: "red",
      });
  }
  if (m) {
    const office = can(r, "payments.view");
    if (office && m.awaiting > 0)
      items.push({
        href: "/payments?status=pending",
        text: `${plural(m.awaiting, "bank transfer / cheque", "bank transfers / cheques")} to verify (${formatMoney(m.awaitingValue)})`,
        icon: CreditCard,
        accent: "amber",
      });
    if (m.pendingHandovers > 0)
      items.push({
        href: "/cash-handovers?status=pending",
        text: `${plural(m.pendingHandovers, "cash hand-over")} ${can(r, "payments.manage") ? "to count" : "waiting for the office"}`,
        icon: Wallet,
        accent: "green",
      });
    if (m.cashInField > 0)
      items.push({
        href: "/cash-handovers",
        text: office ? `${formatMoney(m.cashInField)} cash still in the field` : `You hold ${formatMoney(m.cashInField)} cash — hand it over`,
        icon: Banknote,
        accent: "amber",
      });
  }
  if (unassigned > 0)
    items.push({
      href: "/deliveries/assign",
      text: `${plural(unassigned, "order")} waiting for a delivery team`,
      icon: ClipboardList,
    });
  if (orders && orders.drafts > 0)
    items.push({
      href: "/orders?status=draft",
      text: `${plural(orders.drafts, "draft order")} to finish`,
      icon: FilePen,
      accent: "slate",
    });

  return (
    <Card className="animate-in min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <TitleIcon icon={BellRing} accent={items.length ? "red" : "green"} />
          Waiting for you
          {items.length > 0 && <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">{items.length}</span>}
        </CardTitle>
        <CardDescription>{items.length ? "Approvals, checks and money that need attention." : "Nothing needs your attention right now."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {items.length === 0 ? (
          <p className="flex items-center gap-2 rounded-lg bg-success/10 px-4 py-3 text-sm font-semibold">
            <CircleCheck className="size-4 text-success" aria-hidden /> All clear
          </p>
        ) : (
          items.map((i) => (
            <Link
              key={i.href + i.text}
              href={i.href}
              style={{ "--tile": ACCENT[i.accent ?? "blue"] } as CSSProperties}
              className="group flex items-center gap-3 rounded-lg border border-border border-l-[3px] border-l-[var(--tile)] bg-[color-mix(in_oklch,var(--tile)_6%,var(--surface))] px-3 py-2.5 text-sm font-semibold transition-colors hover:bg-[color-mix(in_oklch,var(--tile)_11%,var(--surface))]"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklch,var(--tile)_15%,transparent)] text-[var(--tile)]">
                <i.icon className="size-4" aria-hidden />
              </span>
              <span className="flex-1">{i.text}</span>
              <ArrowRight className="size-4 shrink-0 text-subtle transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export async function PendingDeliveriesCard({ user, today }: { user: CurrentUser; today: string }) {
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return null;
  const { items, total } = await cached.pendingDeliveries(viewer(user), today);
  const scoped = isTeamScoped(user);
  return (
    <Card className="animate-in min-w-0">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2.5">
            <TitleIcon icon={PackageCheck} accent={total ? "amber" : "green"} />
            Pending deliveries
          </CardTitle>
          <CardDescription>
            {total
              ? `${plural(total, "delivery", "deliveries")} still to do${scoped ? " for your team" : ""} today or overdue`
              : "Nothing left to deliver today."}
          </CardDescription>
        </div>
        <Link href="/deliveries/today" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Today&apos;s run <ArrowRight />
        </Link>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="flex items-center gap-2 rounded-lg bg-success/10 px-4 py-3 text-sm font-semibold">
            <CircleCheck className="size-4 text-success" aria-hidden /> All delivered
          </p>
        ) : (
          <ul className="grid gap-2">
            {items.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/deliveries/${d.id}`}
                  className={cn(
                    "surface-muted flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm transition-colors hover:bg-accent/50",
                    d.overdue && "border-l-[3px] border-l-destructive",
                  )}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-xs font-bold text-primary" aria-hidden>
                    {d.customer
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase()}
                  </span>
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate font-semibold">{d.customer}</span>
                    <span className="truncate text-xs text-subtle">
                      {d.order_number}
                      {d.area ? ` · ${d.area}` : ""}
                      {scoped ? "" : ` · ${d.team}`}
                    </span>
                  </span>
                  <span className="grid justify-items-end gap-1">
                    <Badge variant={DELIVERY_STATUS[d.status as keyof typeof DELIVERY_STATUS]?.variant ?? "default"}>
                      {DELIVERY_STATUS[d.status as keyof typeof DELIVERY_STATUS]?.label ?? d.status}
                    </Badge>
                    {d.overdue && (
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-destructive">
                        <CalendarClock className="size-3" aria-hidden /> due {formatDate(d.delivery_date)}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
            {total > items.length && (
              <li>
                <Link href="/deliveries" className="block px-1 pt-1 text-xs font-semibold text-primary hover:underline">
                  and {total - items.length} more…
                </Link>
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
