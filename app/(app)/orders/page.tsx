import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ClipboardList, Plus, RotateCcw, Search } from "lucide-react";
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
import { listOrders, ORDER_PAGE_SIZE, orderStatusCounts } from "@/lib/data/orders";
import { firstParam, parsePage } from "@/lib/data/search";
import { ORDER_STATUS } from "@/lib/order-labels";
import { cn } from "@/lib/utils";
import { OrderTable } from "./order-table";

export const metadata: Metadata = { title: "Orders" };

type Props = PageProps<"/orders">;

const TABS = [
  { value: "open", label: "Open" },
  { value: "draft", label: ORDER_STATUS.draft.label },
  { value: "confirmed", label: ORDER_STATUS.confirmed.label },
  { value: "assigned", label: ORDER_STATUS.assigned.label },
  { value: "out_for_delivery", label: ORDER_STATUS.out_for_delivery.label },
  { value: "delivered", label: ORDER_STATUS.delivered.label },
  { value: "partially_delivered", label: ORDER_STATUS.partially_delivered.label },
  { value: "failed", label: ORDER_STATUS.failed.label },
  { value: "cancelled", label: ORDER_STATUS.cancelled.label },
  { value: "all", label: "All" },
];

export default function OrdersPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Orders"
        description="Call-center orders from entry to delivery. Search by order number, customer name or phone."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <Orders searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewButton() {
  const { allowed } = await authorize("orders.create");
  if (!allowed) return null;
  return (
    <Link href="/orders/new" className={buttonVariants()}>
      <Plus /> New order
    </Link>
  );
}

async function Orders({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("orders.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status) || "open";
  const f = { q: firstParam(sp.q), areaId: firstParam(sp.area), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const [{ rows, total }, counts, areas] = await Promise.all([
    listOrders({ ...f, status: status === "all" ? "" : status, page }, user),
    orderStatusCounts(user),
    areaOptions(),
  ]);
  const teamRole = isTeamScoped(user);
  const filtered = Boolean(f.q || f.areaId || f.from || f.to);

  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const merged = { status: status === "open" ? "" : status, ...f, area: f.areaId, ...overrides };
    delete (merged as Record<string, string>).areaId;
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/orders?${qs}` : "/orders";
  };

  return (
    <>
      {teamRole && (
        <Alert variant="info" title="Your team's orders">
          Orders the office has given to your delivery team. Record deliveries from Deliveries → Today&apos;s run.
        </Alert>
      )}
      <Card className="animate-in overflow-hidden">
        <div className="flex gap-1.5 overflow-x-auto border-b border-border p-4 sm:px-5" role="group" aria-label="Filter by status">
          {TABS.map((t) => (
            <Link
              key={t.value}
              href={href({ status: t.value === "open" ? "" : t.value, page: "" })}
              aria-current={status === t.value ? "true" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                status === t.value ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:border-[color-mix(in_oklch,var(--border)_60%,var(--foreground))] hover:text-foreground",
              )}
            >
              {t.label}
              {t.value !== "all" && (counts[t.value] ?? 0) > 0 && <span className="rounded-full bg-primary/15 px-1.5 text-[10px] text-primary tabular-nums">{counts[t.value]}</span>}
            </Link>
          ))}
        </div>
        <Form action="/orders" className="grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]">
          {status !== "open" && <input type="hidden" name="status" value={status} />}
          <div className="grid gap-1.5">
            <Label htmlFor="oq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="oq" name="q" type="search" defaultValue={f.q} placeholder="Order no., customer, phone…" className="pl-11" />
            </div>
          </div>
          <div className="grid gap-1.5">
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
          <div className="flex items-end gap-2">
            <Button type="submit" variant="secondary" className="h-11 flex-1 xl:flex-none">
              Apply
            </Button>
            {filtered && (
              <Link href={href({ q: "", area: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon", className: "size-11" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
        </Form>
        {rows.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={filtered ? "No orders match" : "No orders here"}
            action={
              can(user.role, "orders.create") && !filtered ? (
                <Link href="/orders/new" className={buttonVariants()}>
                  <Plus /> Take an order
                </Link>
              ) : undefined
            }
          />
        ) : (
          <OrderTable rows={rows} />
        )}
        {total > 0 && <Pagination page={page} pageSize={ORDER_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
      </Card>
    </>
  );
}
