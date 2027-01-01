import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Barcode,
  CreditCard,
  FileBarChart2,
  UserCog,
  Receipt as ReceiptIcon,
  CircleX,
  Navigation,
  PackageCheck,
  Truck,
  Wrench,
  CalendarClock,
  ClipboardList,
  FilePen,
  PhoneCall,
  Plus,
  FolderTree,
  Package,
  PackageX,
  TriangleAlert,
  ShieldAlert,
  ShoppingCart,
  Store,
  UserCheck,
  Users,
  Wifi,
} from "lucide-react";
import { AuditList } from "@/components/audit-list";
import { LiveRefresh } from "@/components/dashboard/live-refresh";
import { DashboardStats } from "@/components/dashboard/stat-visibility";
import {
  KpiRow,
  OrdersStatusCard,
  PendingDeliveriesCard,
  SalesTrendCard,
  TeamPerformanceCard,
  TopProductsCard,
  VehiclePerformanceCard,
  WaitingForYouCard,
} from "@/components/dashboard/sections";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can, PERMISSION_GROUPS, ROLE_INFO } from "@/lib/auth/permissions";
import { viewerOf } from "@/lib/cache";
import * as cached from "@/lib/data/cached";
import { isTeamScoped } from "@/lib/data/delivery";
import { counterDaySales } from "@/lib/data/pos";
import { canUseVehicleStock } from "@/lib/vehicle-stock-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { requestTime } from "@/lib/now";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * One dashboard for everyone, assembled from what each person is responsible for: figures and
 * charts for managers, approvals for Inventory and the office, today's run and cash in hand for
 * delivery teams. Sections refresh live when something changes (see LiveRefresh).
 */
export default function DashboardPage() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <Suspense fallback={<Skeleton className="h-36 rounded-xl" />}>
        <Greeting />
      </Suspense>
      <Suspense fallback={<DashboardSkeleton />}>
        <LiveDashboard />
      </Suspense>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}

function SectionLabel({ id, title, children, className }: { id: string; title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <h2 id={id} className="text-xs font-bold tracking-[0.12em] whitespace-nowrap text-subtle uppercase">
        {title}
      </h2>
      <span className="h-px flex-1 bg-border" aria-hidden />
      {children}
    </div>
  );
}

function Row({ children, split }: { children: ReactNode; split?: "halves" | "wide" }) {
  return (
    <div className={cn("grid grid-cols-1 gap-6", split === "halves" && "lg:grid-cols-2", split === "wide" && "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
      {children}
    </div>
  );
}

async function LiveDashboard() {
  const user = await requireUser();
  const today = todayIso();
  const r = user.role;
  const sales = can(r, "sales.view");
  const scoped = isTeamScoped(user);
  const showOrders = can(r, "orders.view") && !scoped;
  const showWaiting =
    can(r, "inventory.approve") ||
    canUseVehicleStock(r) ||
    can(r, "payments.view") ||
    can(r, "payments.collect") ||
    can(r, "delivery.manage") ||
    can(r, "orders.manage");
  const showPending = can(r, "delivery.view") || can(r, "delivery.update");
  const updated = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Colombo",
  }).format(new Date(requestTime()));
  const card = <T,>(node: T) => <Suspense fallback={<CardSkeleton />}>{node as ReactNode}</Suspense>;

  return (
    <div className="grid grid-cols-1 gap-6">
      <DashboardStats
        key={user.sessionId.slice(0, 12)}
        heading={
          <SectionLabel id="dash-today" title="Today at a glance">
            <LiveRefresh renderedAt={updated} />
          </SectionLabel>
        }
      >
        <Suspense fallback={<Skeleton className="h-32 rounded-xl" />}>
          <KpiRow user={user} today={today} />
        </Suspense>
      </DashboardStats>

      {(showWaiting || showPending) && (
        <section className="grid grid-cols-1 gap-3" aria-labelledby="dash-work">
          <SectionLabel id="dash-work" title="Work queue" />
          <Row split={showWaiting && showPending ? "halves" : undefined}>
            {showWaiting && card(<WaitingForYouCard user={user} today={today} />)}
            {showPending && card(<PendingDeliveriesCard user={user} today={today} />)}
          </Row>
        </section>
      )}

      {(sales || showOrders) && (
        <section className="grid grid-cols-1 gap-6" aria-labelledby="dash-perf">
          <SectionLabel id="dash-perf" title="Performance" className="-mb-3" />
          <Row split={sales && showOrders ? "wide" : undefined}>
            {sales && card(<SalesTrendCard user={user} today={today} />)}
            {showOrders && card(<OrdersStatusCard user={user} today={today} />)}
          </Row>
          {sales && (
            <Row split={scoped ? undefined : "halves"}>
              {card(<TopProductsCard user={user} today={today} />)}
              {!scoped && card(<TeamPerformanceCard user={user} today={today} />)}
            </Row>
          )}
          {sales && !scoped && card(<VehiclePerformanceCard user={user} today={today} />)}
        </section>
      )}

      <section className="grid grid-cols-1 gap-3" aria-labelledby="dash-modules">
        <SectionLabel id="dash-modules" title="Modules & activity" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <div className="grid min-w-0 content-start gap-6 lg:col-span-3">
            <Suspense fallback={null}>
              <CounterSaleCard />
            </Suspense>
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
              <OrdersSummary />
            </Suspense>
            <Suspense fallback={null}>
              <InventoryAlerts />
            </Suspense>
            <Suspense fallback={null}>
              <ProductsSummary />
            </Suspense>
          </div>
          <div className="grid min-w-0 content-start gap-6 lg:col-span-2">
            <Suspense fallback={<CardSkeleton />}>
              <RecentActivity />
            </Suspense>
            <Suspense fallback={<CardSkeleton />}>
              <MyAccess />
            </Suspense>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        <Stats />
      </Suspense>
    </div>
  );
}

type QuickAction = { href: string; label: string; icon: typeof Plus };

/** The few things each role starts most often — at most four. */
function quickActions(role: Parameters<typeof can>[0]): QuickAction[] {
  const all: (QuickAction & { show: boolean })[] = [
    {
      show: can(role, "orders.create"),
      href: "/orders/new",
      label: "New order",
      icon: Plus,
    },
    {
      show: can(role, "counter.sell"),
      href: "/counter-sale",
      label: "Counter sale",
      icon: ShoppingCart,
    },
    {
      show: can(role, "delivery.manage"),
      href: "/deliveries/assign",
      label: "Assign orders",
      icon: ClipboardList,
    },
    {
      show: can(role, "inventory.manage"),
      href: "/inventory/receipts/new",
      label: "Receive goods",
      icon: PackageCheck,
    },
    {
      show: can(role, "payments.manage") || can(role, "payments.collect"),
      href: "/payments/new",
      label: "Record payment",
      icon: CreditCard,
    },
    {
      show: can(role, "reports.view") || can(role, "reports.financial"),
      href: "/reports",
      label: "Reports",
      icon: FileBarChart2,
    },
  ];
  return all.filter((a) => a.show).slice(0, 4);
}

async function Greeting() {
  const user = await requireUser();
  const now = new Date(requestTime());
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Colombo",
    }).format(now),
  );
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Colombo",
  }).format(now);
  const actions = quickActions(user.role);

  return (
    <section className="animate-in relative overflow-hidden rounded-2xl bg-nav text-nav-strong shadow-[var(--shadow-card)]">
      <div className="absolute inset-y-0 left-0 w-1 bg-[linear-gradient(180deg,var(--primary),var(--chart-2))]" aria-hidden />
      {/* map texture + a delivery route, echoing the sign-in scene */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(color-mix(in_oklch,var(--nav-fg-strong)_9%,transparent)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:linear-gradient(90deg,transparent_35%,black)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--primary)_26%,transparent),transparent)]"
      />
      <svg aria-hidden className="pointer-events-none absolute right-6 bottom-0 hidden h-[88%] text-primary md:block" viewBox="0 0 260 120" fill="none">
        <path
          d="M 10 104 C 60 104, 70 40, 120 40 S 190 80, 246 22"
          stroke="currentColor"
          strokeOpacity="0.55"
          strokeWidth="2"
          strokeDasharray="3 7"
          strokeLinecap="round"
        />
        <circle cx="10" cy="104" r="5" fill="var(--nav-bg)" stroke="currentColor" strokeWidth="2" />
        <circle cx="120" cy="40" r="4" fill="var(--nav-bg)" stroke="currentColor" strokeWidth="2" />
        <path d="M 246 30 C 238 21, 238 12, 246 10 C 254 12, 254 21, 246 30 Z" fill="var(--chart-2)" />
        <circle cx="246" cy="17" r="2.5" fill="var(--nav-bg)" />
      </svg>

      <div className="relative grid gap-5 p-6 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1.5">
            <p className="text-xs font-semibold tracking-[0.1em] text-primary uppercase">
              {greeting} · {today}
            </p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-[30px]">{user.fullName}</h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-nav-foreground">
              <span className="rounded-md bg-primary px-2 py-0.5 text-[11.5px] font-semibold text-primary-foreground">{ROLE_INFO[user.role].label}</span>
              <span>{user.designation}</span>
              <span aria-hidden>·</span>
              <span className="font-mono text-xs">{user.employeeCode}</span>
            </p>
          </div>
          <Link
            href="/profile"
            className="inline-flex h-9 items-center gap-2 self-start rounded-lg border border-nav-border bg-nav-hover px-3.5 text-[13px] font-semibold text-nav-strong transition-colors hover:border-primary"
          >
            <UserCog className="size-4" aria-hidden /> My profile &amp; security
          </Link>
        </div>
        {actions.length > 0 && (
          <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
            {actions.map((a, i) => (
              <Link
                key={a.href}
                href={a.href}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-[background-color,border-color,transform] duration-150 active:scale-[0.97]",
                  i === 0
                    ? "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary)_88%,white)]"
                    : "border border-nav-border bg-nav-hover text-nav-strong hover:border-primary",
                )}
              >
                <a.icon className="size-4" aria-hidden /> {a.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  );
}

async function Stats() {
  const user = await requireUser();
  if (!can(user.role, "employees.view")) return null;

  const showSecurity = can(user.role, "audit.view");
  const [stats, failed] = await Promise.all([
    cached.coreStats(),
    // Rounded to 5 minutes so every viewer shares one cached count (each sign-in failure expires it).
    showSecurity ? cached.failedLoginsSince(Math.floor(requestTime() / 300_000) * 300_000) : Promise.resolve(0),
  ]);

  const tiles = [
    {
      label: "Employees",
      value: stats.employees,
      hint: `${stats.activeEmployees} active`,
      icon: Users,
      tone: "text-primary bg-primary/12",
    },
    {
      label: "Active logins",
      value: stats.activeAccounts,
      hint: "user accounts",
      icon: UserCheck,
      tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14",
    },
    {
      label: "Online now",
      value: stats.onlineUsers,
      hint: "active in last 30 min",
      icon: Wifi,
      tone: "text-success bg-success/14",
    },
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
    <section className="grid grid-cols-1 gap-3" aria-labelledby="dash-system">
      <SectionLabel id="dash-system" title="System" />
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
    </section>
  );
}

async function RecentActivity() {
  const user = await requireUser();
  const canAudit = can(user.role, "audit.view");
  const entries = await cached.recentAuditLogs(8, canAudit ? null : user.id);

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
        {entries.length === 0 ? <p className="py-6 text-center text-sm text-subtle">No activity yet.</p> : <AuditList entries={entries} compact />}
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
            <Badge variant={g.granted === g.total ? "success" : "muted"}>{g.granted === g.total ? "Full" : `${g.granted} of ${g.total}`}</Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

async function ProductsSummary() {
  const user = await requireUser();
  if (!can(user.role, "products.view")) return null;
  const stats = await cached.productStats();
  const manage = can(user.role, "products.manage");

  const items = [
    {
      label: "Active products",
      value: stats.active,
      icon: Package,
      href: "/products",
    },
    {
      label: "Categories",
      value: stats.categories,
      icon: FolderTree,
      href: "/categories",
    },
    ...(manage
      ? [
          {
            label: "Without barcode",
            value: stats.withoutBarcode,
            icon: Barcode,
            href: "/products?view=table",
          },
        ]
      : []),
  ];

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Product catalogue</CardTitle>
          <CardDescription>
            {stats.total - stats.active > 0 ? `${stats.total - stats.active} inactive products hidden from sales` : "Everything currently for sale"}
          </CardDescription>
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
  const [summary, low] = await Promise.all([cached.inventorySummary(), cached.lowStockProducts(6)]);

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
        {low.length === 0 ? (
          <p className="text-sm text-subtle">No product is at or below its alert level.</p>
        ) : (
          <ul className="grid gap-2">
            {low.map((p) => {
              const available = roundQty(p.onHand - p.reserved);
              const out = available <= 0;
              return (
                <li key={p.id}>
                  <Link href={`/inventory/${p.id}`} className="surface-muted flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm hover:bg-accent/50">
                    {out ? (
                      <PackageX className="size-4 shrink-0 text-destructive" aria-hidden />
                    ) : (
                      <TriangleAlert className="size-4 shrink-0 text-[color-mix(in_oklch,var(--chart-3)_50%,var(--foreground))]" aria-hidden />
                    )}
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
  const s = await cached.orderDashboardStats(todayIso());
  const items = [
    {
      label: "Taken today",
      value: String(s.today),
      icon: PhoneCall,
      href: "/orders?status=all",
    },
    {
      label: "Due for delivery today",
      value: String(s.dueToday),
      icon: CalendarClock,
      href: `/orders?from=${todayIso()}&to=${todayIso()}`,
    },
    {
      label: "Confirmed, waiting for a team",
      value: String(s.awaitingTeam),
      icon: ClipboardList,
      href: "/orders?status=confirmed",
    },
    {
      label: "Drafts to finish",
      value: String(s.drafts),
      icon: FilePen,
      href: "/orders?status=draft",
    },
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
  const [stats, myTeam] = await Promise.all([cached.deliveryDashboardStats(today, viewerOf(user)), scoped ? cached.teamOnDay(user.employeeId, today) : Promise.resolve(null)]);
  const d = stats.deliveries;
  const items = [
    {
      label: "To deliver today",
      value: d.assigned + d.out,
      icon: Truck,
      href: "/deliveries/today",
    },
    {
      label: "Delivered today",
      value: d.delivered,
      icon: PackageCheck,
      href: "/deliveries?status=delivered",
    },
    {
      label: "Not delivered today",
      value: d.failed,
      icon: CircleX,
      href: "/deliveries?status=failed",
    },
    ...(scoped
      ? []
      : [
          {
            label: "Vehicles in maintenance",
            value: stats.vehicles.maintenance,
            icon: Wrench,
            href: "/vehicles?status=maintenance",
          },
        ]),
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
        {!scoped && stats.vehicles.expiring > 0 && (
          <Link href="/vehicles" className="flex items-center gap-3 rounded-lg bg-warning/15 px-4 py-3 text-sm font-semibold hover:bg-warning/20">
            <TriangleAlert className="size-4 text-warning" aria-hidden />
            {stats.vehicles.expiring} vehicle
            {stats.vehicles.expiring === 1 ? " has" : "s have"} insurance or a licence expiring within 30 days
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

/** Office counter: sell products straight from warehouse stock (permission "counter.sell"). */
async function CounterSaleCard() {
  const user = await requireUser();
  if (!can(user.role, "counter.sell")) return null;
  const day = await counterDaySales(todayIso());
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>Counter sale</CardTitle>
          <CardDescription>Sell products from inventory at the office</CardDescription>
        </div>
        <Link href="/counter-sale" className={buttonVariants({ size: "sm" })}>
          <ShoppingCart /> Sell now
        </Link>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="surface-muted flex items-center gap-3 rounded-lg p-3.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Store className="size-5" aria-hidden />
          </span>
          <span className="grid leading-tight">
            <span className="text-2xl font-extrabold tabular-nums">{formatMoney(day.value)}</span>
            <span className="text-xs text-subtle">
              sold at the counter today · {day.count} invoice{day.count === 1 ? "" : "s"}
            </span>
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

async function SalesCard() {
  const user = await requireUser();
  if (!can(user.role, "sales.view")) return null;
  const s = await cached.salesSummary(todayIso(), viewerOf(user));
  const scoped = isTeamScoped(user);
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>{scoped ? (can(user.role, "discounts.authorize") ? "Team sales" : "My sales") : "Field sales"}</CardTitle>
          <CardDescription>{formatMoney(s.monthValue)} this month</CardDescription>
        </div>
        {can(user.role, "reports.view") && (
          <Link href="/reports/sales-summary" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Report <ArrowRight />
          </Link>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="surface-muted flex items-center gap-3 rounded-lg p-3.5">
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
        </div>
      </CardContent>
    </Card>
  );
}

async function MoneyCard() {
  const user = await requireUser();
  const office = can(user.role, "payments.view");
  if (!office && !can(user.role, "payments.collect")) return null;
  const today = todayIso();
  const [m, owed, late] = await Promise.all([
    cached.paymentDashboard(today, viewerOf(user)),
    office ? cached.receivablesTotal() : Promise.resolve(null),
    office ? cached.overdueInstallments(today) : Promise.resolve(null),
  ]);
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3 pb-5 sm:pb-6">
        <div className="grid gap-1">
          <CardTitle>Payments</CardTitle>
          <CardDescription>
            {formatMoney(m.todayValue)} received today ({formatMoney(m.todayCash)} cash)
            {owed != null ? ` · customers owe ${formatMoney(owed)}` : ""}
            {late?.plans ? (
              <>
                {" · "}
                <Link href="/payments/installments?tab=overdue" className="font-semibold text-destructive hover:underline">
                  {late.plans} installment plan{late.plans === 1 ? "" : "s"} overdue ({formatMoney(late.value)})
                </Link>
              </>
            ) : null}
          </CardDescription>
        </div>
        <Link href="/payments" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Payments <ArrowRight />
        </Link>
      </CardHeader>
    </Card>
  );
}
