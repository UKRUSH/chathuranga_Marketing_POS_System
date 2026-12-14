import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Barcode, Receipt as ReceiptIcon, ShoppingCart as ShoppingCartIcon, CircleX, Navigation, PackageCheck, Truck, Wrench, CalendarClock, ClipboardList, FilePen, PhoneCall, Plus, CircleCheck, FolderTree, Package, PackageX, TriangleAlert, CircleDashed, ShieldAlert, Sparkles, UserCheck, Users, Wifi } from "lucide-react";
import { AuditList } from "@/components/audit-list";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can, PERMISSION_GROUPS, ROLE_INFO } from "@/lib/auth/permissions";
import { recentAuditLogs, failedLoginsSince } from "@/lib/data/audit";
import { coreStats } from "@/lib/data/dashboard";
import { inventorySummary, lowStockProducts } from "@/lib/data/inventory";
import { deliveryDashboardStats, getMyTeam, isTeamScoped, unassignedOrderCount } from "@/lib/data/delivery";
import { orderDashboardStats } from "@/lib/data/orders";
import { vehicleStockSummary } from "@/lib/data/vehicle-stock";
import { salesSummary } from "@/lib/data/pos";
import { paymentDashboard, receivablesTotal } from "@/lib/data/payments";
import { canUseVehicleStock } from "@/lib/vehicle-stock-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { productStats } from "@/lib/data/products";
import { formatQty, roundQty } from "@/lib/products";
import { LIVE_PART } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { requestTime } from "@/lib/now";

export const metadata: Metadata = { title: "Dashboard" };

const ROADMAP = [
  "Core Platform, User Roles & Security",
  "Product & Category Management",
  "Warehouse Inventory Management",
  "Customers & Call-Center Orders",
  "Delivery Teams & Vehicles",
  "Vehicle Stock: Loading, Transfers & Returns",
  "Field Sales POS",
  "Payment Management",
  "Reports & Export",
  "Admin Dashboard, Notifications & Launch",
];

export default function DashboardPage() {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<Skeleton className="h-36 rounded-xl" />}>
        <Greeting />
      </Suspense>

      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        }
      >
        <Stats />
      </Suspense>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="grid content-start gap-6 lg:col-span-3">
          <Suspense fallback={null}>
            <SalesCard />
          </Suspense>
          <Suspense fallback={null}>
            <MoneyCard />
          </Suspense>
          <Suspense fallback={null}>
            <DeliverySummary />
          </Suspense>
          <Suspense fallback={null}>
            <VehicleStockAlerts />
          </Suspense>
          <Suspense fallback={null}>
            <OrdersSummary />
          </Suspense>
          <Suspense fallback={null}>
            <InventoryAlerts />
          </Suspense>
          <Suspense fallback={null}>
            <ProductsSummary />
          </Suspense>
          <Suspense fallback={<CardSkeleton />}>
            <RecentActivity />
          </Suspense>
        </div>
        <div className="grid content-start gap-6 lg:col-span-2">
          <Suspense fallback={<CardSkeleton />}>
            <MyAccess />
          </Suspense>
          <Roadmap />
        </div>
      </div>
    </div>
  );
}

async function Greeting() {
  const user = await requireUser();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Colombo" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const today = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Colombo" }).format(new Date());

  return (
    <section className="animate-in relative overflow-hidden rounded-xl bg-nav text-nav-strong shadow-[var(--shadow-card)]">
      <div className="absolute inset-y-0 left-0 w-1 bg-primary" aria-hidden />
      <svg aria-hidden className="pointer-events-none absolute -top-28 -right-20 size-80 text-primary/30" viewBox="0 0 400 400" fill="none">
        <circle cx="200" cy="200" r="199" stroke="currentColor" />
        <circle cx="200" cy="200" r="140" stroke="currentColor" />
        <circle cx="200" cy="200" r="80" stroke="currentColor" />
      </svg>
      <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="grid gap-1.5">
          <p className="text-xs font-semibold tracking-[0.1em] text-primary uppercase">
            {greeting} · {today}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{user.fullName}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-nav-foreground">
            <span className="rounded-md bg-primary px-2 py-0.5 text-[11.5px] font-semibold text-primary-foreground">{ROLE_INFO[user.role].label}</span>
            <span>{user.designation}</span>
            <span aria-hidden>·</span>
            <span className="font-mono text-xs">{user.employeeCode}</span>
          </p>
        </div>
        <Link
          href="/profile"
          className="inline-flex h-10 items-center gap-2 self-start rounded-lg border border-nav-border bg-nav-hover px-4 text-sm font-semibold text-nav-strong transition-colors hover:border-primary sm:self-auto"
        >
          My profile &amp; security <ArrowRight className="size-4" />
        </Link>
      </div>
    </section>
  );
}

async function Stats() {
  const user = await requireUser();
  if (!can(user.role, "employees.view")) return null;

  const showSecurity = can(user.role, "audit.view");
  const [stats, failed] = await Promise.all([
    coreStats(),
    showSecurity ? failedLoginsSince(new Date(requestTime() - 24 * 60 * 60 * 1000)) : Promise.resolve(0),
  ]);

  const tiles = [
    { label: "Employees", value: stats.employees, hint: `${stats.activeEmployees} active`, icon: Users, tone: "text-primary bg-primary/12" },
    { label: "Active logins", value: stats.activeAccounts, hint: "user accounts", icon: UserCheck, tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14" },
    { label: "Online now", value: stats.onlineUsers, hint: "active in last 30 min", icon: Wifi, tone: "text-success bg-success/14" },
    ...(showSecurity
      ? [
          {
            label: "Failed sign-ins",
            value: failed,
            hint: "last 24 hours",
            icon: ShieldAlert,
            tone: failed > 0 ? "text-destructive bg-destructive/12" : "text-subtle bg-foreground/6",
          },
        ]
      : []),
  ];

  return (
    <div className={cn("grid grid-cols-2 gap-4", tiles.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
      {tiles.map(({ label, value, hint, icon: Icon, tone }) => (
        <Card key={label} className="animate-in">
          <CardContent className="grid gap-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold tracking-wide text-subtle uppercase">{label}</p>
              <span className={cn("flex size-9 items-center justify-center rounded-xl", tone)}>
                <Icon className="size-4" aria-hidden />
              </span>
            </div>
            <div>
              <p className="text-3xl font-extrabold tracking-tight tabular-nums">{value}</p>
              <p className="text-xs text-subtle">{hint}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function RecentActivity() {
  const user = await requireUser();
  const canAudit = can(user.role, "audit.view");
  const entries = await recentAuditLogs(8, canAudit ? {} : { userId: user.id });

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{canAudit ? "Recent activity" : "My recent activity"}</CardTitle>
          <CardDescription>{canAudit ? "Latest events across the system" : "Your latest sign-ins and changes"}</CardDescription>
        </div>
        {canAudit && (
          <Link href="/audit-logs" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            View all <ArrowRight />
          </Link>
        )}
      </CardHeader>
      <CardContent className="pt-2">
        {entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-subtle">No activity yet.</p>
        ) : (
          <AuditList entries={entries} compact />
        )}
      </CardContent>
    </Card>
  );
}

async function MyAccess() {
  const user = await requireUser();
  const groups = PERMISSION_GROUPS.map((g) => ({
    ...g,
    granted: Object.keys(g.permissions).filter((p) => can(user.role, p as never)).length,
    total: Object.keys(g.permissions).length,
  })).filter((g) => g.granted > 0);

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>My access</CardTitle>
        <CardDescription>{ROLE_INFO[user.role].description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {groups.map((g) => (
          <div key={g.group} className="surface-muted flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm">
            <span className="font-medium">{g.group}</span>
            <Badge variant={g.granted === g.total ? "success" : "muted"}>
              {g.granted === g.total ? "Full" : `${g.granted} of ${g.total}`}
            </Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Roadmap() {
  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden /> System rollout
        </CardTitle>
        <CardDescription>Modules are delivered in 10 parts. Finished parts unlock in the menu.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2.5">
          {ROADMAP.map((name, i) => {
            const part = i + 1;
            const done = part <= LIVE_PART;
            const next = part === LIVE_PART + 1;
            return (
              <li key={name} className="flex items-center gap-3 text-sm">
                {done ? (
                  <CircleCheck className="size-4 shrink-0 text-success" aria-label="Done" />
                ) : (
                  <CircleDashed className={cn("size-4 shrink-0", next ? "text-primary" : "text-subtle/60")} aria-label="Planned" />
                )}
                <span className={cn("flex-1", done ? "font-semibold" : "text-subtle")}>
                  <span className="mr-1.5 font-mono text-xs">{String(part).padStart(2, "0")}</span>
                  {name}
                </span>
                {next && <Badge>Next</Badge>}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

async function ProductsSummary() {
  const user = await requireUser();
  if (!can(user.role, "products.view")) return null;
  const stats = await productStats();
  const manage = can(user.role, "products.manage");

  const items = [
    { label: "Active products", value: stats.active, icon: Package, href: "/products" },
    { label: "Categories", value: stats.categories, icon: FolderTree, href: "/categories" },
    ...(manage
      ? [{ label: "Without barcode", value: stats.withoutBarcode, icon: Barcode, href: "/products?view=table" }]
      : []),
  ];

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Product catalogue</CardTitle>
          <CardDescription>{stats.total - stats.active > 0 ? `${stats.total - stats.active} inactive products hidden from sales` : "Everything currently for sale"}</CardDescription>
        </div>
        <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Open <ArrowRight />
        </Link>
      </CardHeader>
      <CardContent className={cn("grid gap-3", items.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {items.map(({ label, value, icon: Icon, href }) => (
          <Link key={label} href={href} className="surface-muted flex items-center gap-3 rounded-lg p-3.5 transition-colors hover:bg-accent/50">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="grid leading-tight">
              <span className="text-2xl font-extrabold tabular-nums">{value}</span>
              <span className="text-xs text-subtle">{label}</span>
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

async function InventoryAlerts() {
  const user = await requireUser();
  if (!can(user.role, "inventory.view")) return null;
  const [summary, low] = await Promise.all([inventorySummary(), lowStockProducts(6)]);

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Stock alerts</CardTitle>
          <CardDescription>
            {summary.low + summary.out === 0 ? "Every product is above its alert level." : `${summary.low} low · ${summary.out} out of stock`}
          </CardDescription>
        </div>
        <Link href="/inventory?stock=low" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Inventory <ArrowRight />
        </Link>
      </CardHeader>
      <CardContent className="grid gap-3">
        {summary.pendingAdjustments > 0 && can(user.role, "inventory.approve") && (
          <Link href="/inventory/adjustments?status=pending" className="flex items-center gap-3 rounded-lg bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/15">
            <ShieldAlert className="size-4" aria-hidden />
            {summary.pendingAdjustments} stock adjustment{summary.pendingAdjustments === 1 ? "" : "s"} waiting for approval
            <ArrowRight className="ml-auto size-4" />
          </Link>
        )}
        {low.length > 0 && (
          <ul className="grid gap-2">
            {low.map((p) => {
              const available = roundQty(p.onHand - p.reserved);
              const out = available <= 0;
              return (
                <li key={p.id}>
                  <Link href={`/inventory/${p.id}`} className="surface-muted flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm hover:bg-accent/50">
                    {out ? <PackageX className="size-4 shrink-0 text-destructive" aria-hidden /> : <TriangleAlert className="size-4 shrink-0 text-[color-mix(in_oklch,var(--chart-3)_50%,var(--foreground))]" aria-hidden />}
                    <span className="flex-1 truncate font-medium">{p.name}</span>
                    <span className={cn("text-xs font-semibold tabular-nums", out ? "text-destructive" : "text-subtle")}>
                      {formatQty(available)} / {formatQty(p.reorderLevel)} {p.unit}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function OrdersSummary() {
  const user = await requireUser();
  if (!can(user.role, "orders.create")) return null;
  const s = await orderDashboardStats(todayIso());
  const items = [
    { label: "Taken today", value: String(s.today), icon: PhoneCall, href: "/orders?status=all" },
    { label: "Due for delivery today", value: String(s.dueToday), icon: CalendarClock, href: `/orders?from=${todayIso()}&to=${todayIso()}` },
    { label: "Confirmed, waiting for a team", value: String(s.awaitingTeam), icon: ClipboardList, href: "/orders?status=confirmed" },
    { label: "Drafts to finish", value: String(s.drafts), icon: FilePen, href: "/orders?status=draft" },
  ];
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Orders</CardTitle>
          <CardDescription>{formatMoney(s.monthValue)} in confirmed orders this month</CardDescription>
        </div>
        <Link href="/orders/new" className={buttonVariants({ size: "sm" })}>
          <Plus /> New order
        </Link>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {items.map(({ label, value, icon: Icon, href }) => (
          <Link key={label} href={href} className="surface-muted flex items-center gap-3 rounded-lg p-3.5 transition-colors hover:bg-accent/50">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="grid leading-tight">
              <span className="text-2xl font-extrabold tabular-nums">{value}</span>
              <span className="text-xs text-subtle">{label}</span>
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

async function DeliverySummary() {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return null;
  const today = todayIso();
  const scoped = isTeamScoped(user);
  const manage = can(user.role, "delivery.manage");
  const [stats, waiting, myTeam] = await Promise.all([
    deliveryDashboardStats(today, user),
    manage ? unassignedOrderCount(today) : Promise.resolve(0),
    scoped ? getMyTeam(user) : Promise.resolve(null),
  ]);
  const d = stats.deliveries;
  const items = [
    { label: "To deliver today", value: d.assigned + d.out, icon: Truck, href: "/deliveries/today" },
    { label: "Delivered today", value: d.delivered, icon: PackageCheck, href: "/deliveries?status=delivered" },
    { label: "Not delivered today", value: d.failed, icon: CircleX, href: "/deliveries?status=failed" },
    ...(scoped
      ? []
      : [{ label: "Vehicles in maintenance", value: stats.vehicles.maintenance, icon: Wrench, href: "/vehicles?status=maintenance" }]),
  ];
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{scoped ? (myTeam ? `${myTeam.teamName} today` : "Deliveries") : "Deliveries today"}</CardTitle>
          <CardDescription>
            {formatMoney(d.value)} delivered today
            {scoped ? "" : ` · ${stats.vehicles.onTrip} vehicle${stats.vehicles.onTrip === 1 ? "" : "s"} on the road, ${stats.vehicles.available} available`}
          </CardDescription>
        </div>
        <Link href="/deliveries/today" className={buttonVariants({ size: "sm" })}>
          <Navigation /> Today&apos;s run
        </Link>
      </CardHeader>
      <CardContent className="grid gap-3">
        {manage && waiting > 0 && (
          <Link href="/deliveries/assign" className="flex items-center gap-3 rounded-lg bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/15">
            <ClipboardList className="size-4" aria-hidden />
            {waiting} order{waiting === 1 ? "" : "s"} waiting for a delivery team
            <ArrowRight className="ml-auto size-4" />
          </Link>
        )}
        {!scoped && stats.vehicles.expiring > 0 && (
          <Link href="/vehicles" className="flex items-center gap-3 rounded-lg bg-warning/15 px-4 py-3 text-sm font-semibold hover:bg-warning/20">
            <TriangleAlert className="size-4 text-warning" aria-hidden />
            {stats.vehicles.expiring} vehicle{stats.vehicles.expiring === 1 ? " has" : "s have"} insurance or a licence expiring within 30 days
            <ArrowRight className="ml-auto size-4" />
          </Link>
        )}
        {scoped && !myTeam ? (
          <p className="text-sm text-subtle">You&apos;re not in a delivery team yet.</p>
        ) : (
          <div className={cn("grid gap-3", items.length === 4 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            {items.map(({ label, value, icon: Icon, href }) => (
              <Link key={label} href={href} className="surface-muted flex items-center gap-3 rounded-lg p-3.5 transition-colors hover:bg-accent/50">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="grid leading-tight">
                  <span className="text-2xl font-extrabold tabular-nums">{value}</span>
                  <span className="text-xs text-subtle">{label}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

async function VehicleStockAlerts() {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return null;
  const s = await vehicleStockSummary(user);
  const approver = can(user.role, "transfers.approve");
  const checker = can(user.role, "returns.manage");
  const items = [
    { show: s.pendingLoadings > 0, href: "/transfers?status=pending", text: `${s.pendingLoadings} loading request${s.pendingLoadings === 1 ? "" : "s"} ${approver ? "waiting for your approval" : "waiting for Inventory"}` },
    { show: s.pendingReturns > 0, href: "/returns?status=pending", text: `${s.pendingReturns} vehicle return${s.pendingReturns === 1 ? "" : "s"} ${checker ? "to count and check" : "waiting for Inventory"}` },
    {
      show: s.openDiscrepancies > 0,
      href: "/returns/discrepancies",
      text: `${s.openDiscrepancies} open stock discrepanc${s.openDiscrepancies === 1 ? "y" : "ies"}${s.openShortValue ? ` — ${formatMoney(s.openShortValue)} missing` : ""}`,
    },
  ].filter((i) => i.show);
  if (!items.length) return null;
  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>Vehicle stock</CardTitle>
        <CardDescription>Loadings, end-of-day returns and count differences that need attention.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className="flex items-center gap-3 rounded-lg bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/15">
            <Truck className="size-4" aria-hidden />
            {i.text}
            <ArrowRight className="ml-auto size-4" />
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

async function SalesCard() {
  const user = await requireUser();
  if (!can(user.role, "sales.view")) return null;
  const s = await salesSummary(todayIso(), user);
  const scoped = isTeamScoped(user);
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{scoped ? (can(user.role, "discounts.authorize") ? "Team sales" : "My sales") : "Field sales"}</CardTitle>
          <CardDescription>{formatMoney(s.monthValue)} this month</CardDescription>
        </div>
        {can(user.role, "pos.use") ? (
          <Link href="/pos" className={buttonVariants({ size: "sm" })}>
            <ShoppingCartIcon /> Open POS
          </Link>
        ) : (
          <Link href="/sales" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Sales <ArrowRight />
          </Link>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <Link href="/sales" className="surface-muted flex items-center gap-3 rounded-lg p-3.5 transition-colors hover:bg-accent/50">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <ReceiptIcon className="size-5" aria-hidden />
          </span>
          <span className="grid leading-tight">
            <span className="text-2xl font-extrabold tabular-nums">{formatMoney(s.todayValue)}</span>
            <span className="text-xs text-subtle">
              sold today · {s.todayCount} invoice{s.todayCount === 1 ? "" : "s"}
              {s.todayVoided ? ` · ${s.todayVoided} voided` : ""}
            </span>
          </span>
        </Link>
      </CardContent>
    </Card>
  );
}

async function MoneyCard() {
  const user = await requireUser();
  const office = can(user.role, "payments.view");
  if (!office && !can(user.role, "payments.collect")) return null;
  const [m, owed] = await Promise.all([paymentDashboard(todayIso(), user), office ? receivablesTotal() : Promise.resolve(null)]);
  const alerts = [
    office && m.awaiting > 0 && { href: "/payments?status=pending", text: `${m.awaiting} bank transfer${m.awaiting === 1 ? "" : "s"} / cheque${m.awaiting === 1 ? "" : "s"} to verify (${formatMoney(m.awaitingValue)})` },
    m.pendingHandovers > 0 && { href: "/cash-handovers?status=pending", text: `${m.pendingHandovers} cash hand-over${m.pendingHandovers === 1 ? "" : "s"} ${can(user.role, "payments.manage") ? "to count" : "waiting for the office"}` },
    m.cashInField > 0 && { href: "/cash-handovers", text: office ? `${formatMoney(m.cashInField)} cash still in the field` : `You hold ${formatMoney(m.cashInField)} cash — hand it over` },
  ].filter(Boolean) as { href: string; text: string }[];
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Payments</CardTitle>
          <CardDescription>
            {formatMoney(m.todayValue)} received today ({formatMoney(m.todayCash)} cash){owed != null ? ` · customers owe ${formatMoney(owed)}` : ""}
          </CardDescription>
        </div>
        <Link href="/payments" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Payments <ArrowRight />
        </Link>
      </CardHeader>
      {alerts.length > 0 && (
        <CardContent className="grid gap-2">
          {alerts.map((a) => (
            <Link key={a.href} href={a.href} className="flex items-center gap-3 rounded-lg bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/15">
              <ReceiptIcon className="size-4" aria-hidden />
              {a.text}
              <ArrowRight className="ml-auto size-4" />
            </Link>
          ))}
        </CardContent>
      )}
    </Card>
  );
}
