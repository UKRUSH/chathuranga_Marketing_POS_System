import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { History, Store, Warehouse } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { counterDaySales, counterProducts, recentCounterSales } from "@/lib/data/pos";
import { formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { getPosSettings } from "@/lib/settings";
import { CounterTerminal } from "./counter-terminal";

export const metadata: Metadata = { title: "Counter Sale" };

/**
 * Office counter sales: staff with "counter.sell" (Office by default; the admin can grant or take
 * it away on Roles & Access) sell products straight from warehouse stock. Stock reserved for
 * confirmed orders can't be sold. Invoices share the POS invoice numbers and receipts.
 */
export default function CounterSalePage() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="hidden h-96 rounded-xl lg:block" />
        </div>
      }
    >
      <Counter />
    </Suspense>
  );
}

async function Counter() {
  const user = await requireUser();
  if (!can(user.role, "counter.sell")) return <AccessDenied message="Counter sales aren't switched on for your role. Ask an admin to allow it on Roles & Access." />;
  const [products, settings, day, recent] = await Promise.all([counterProducts(), getPosSettings(), counterDaySales(todayIso()), recentCounterSales()]);

  const stats = [
    { label: "Sales today", value: String(day.count) },
    { label: "Takings today", value: formatMoney(day.value) },
    { label: "Cash", value: formatMoney(day.cash) },
    { label: "In stock", value: `${products.length} product${products.length === 1 ? "" : "s"}` },
  ];

  return (
    <div className="grid gap-4">
      <header className="pos-head surface grid gap-4 rounded-xl p-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span className="pos-head-badge flex size-11 shrink-0 items-center justify-center rounded-xl" aria-hidden>
            <Store className="size-5" />
          </span>
          <div className="grid min-w-0 gap-1 leading-tight">
            <h1 className="text-xl font-bold tracking-tight">Counter Sale</h1>
            <span className="flex flex-wrap items-center gap-2 text-sm text-subtle">
              <span className="font-medium text-foreground">Sold from warehouse stock</span>
              <span className="inline-flex items-center gap-1.5">
                <Avatar name={user.fullName} className="size-5 text-[9px]" />
                {user.fullName}
              </span>
            </span>
          </div>
        </div>
        <dl className="pos-stats order-last grid grid-cols-2 gap-2 sm:col-span-2 md:grid-cols-4">
          {stats.map((st) => (
            <div key={st.label} className="pos-stat rounded-lg px-3 py-2">
              <dt className="text-[11px] font-semibold text-subtle">{st.label}</dt>
              <dd className="truncate text-sm font-bold tabular-nums">{st.value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Link href="/counter-sale/history" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <History /> History
          </Link>
          {can(user.role, "inventory.view") && (
            <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Warehouse /> Inventory
            </Link>
          )}
        </div>
      </header>
      <CounterTerminal
        products={products}
        limitPercent={settings.repDiscountLimitPercent}
        canAuthorize={can(user.role, "discounts.authorize")}
        canCustomers={can(user.role, "customers.view")}
      />
      {recent.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>Recent counter sales</CardTitle>
            <Link href="/counter-sale/history" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              View all
            </Link>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {recent.map((r) => (
                <li key={r.id}>
                  <Link href={`/pos/receipt/${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 hover:text-primary">
                    <span className="font-mono font-semibold">{r.number}</span>
                    <span className="min-w-0 flex-1 truncate">{r.customerName}</span>
                    {r.status === "voided" && <Badge variant="destructive">Void</Badge>}
                    <span className="text-xs text-subtle">
                      {formatDateTime(r.createdAt)} · {r.sellerName}
                    </span>
                    <span className="font-bold tabular-nums">{formatMoney(r.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
