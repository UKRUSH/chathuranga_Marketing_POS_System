import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Barcode, CircleCheck, FolderTree, Package, PackageX, TriangleAlert, CircleDashed, ShieldAlert, Sparkles, UserCheck, Users, Wifi } from "lucide-react";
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

  return (
    <Card className="animate-in relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-primary/25 blur-3xl"
      />
      <CardContent className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid gap-1.5">
          <p className="text-xs font-bold tracking-wider text-primary uppercase">{greeting}</p>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{user.fullName}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-subtle">
            <Badge>{ROLE_INFO[user.role].label}</Badge>
            <span>{user.designation}</span>
            <span aria-hidden>·</span>
            <span className="font-mono text-xs">{user.employeeCode}</span>
          </p>
        </div>
        <Link href="/profile" className={buttonVariants({ variant: "outline", className: "self-start sm:self-auto" })}>
          My profile &amp; security <ArrowRight />
        </Link>
      </CardContent>
    </Card>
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
          <div key={g.group} className="glass-subtle flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm">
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
          <Link key={label} href={href} className="glass-subtle flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:bg-accent/50">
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
          <Link href="/inventory/adjustments?status=pending" className="flex items-center gap-3 rounded-2xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary hover:bg-primary/15">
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
                  <Link href={`/inventory/${p.id}`} className="glass-subtle flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm hover:bg-accent/50">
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
