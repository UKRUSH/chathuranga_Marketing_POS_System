import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { PackageCheck, RotateCcw, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { DELIVERY_PAGE_SIZE, deliveryStatusCounts, isTeamScoped, listDeliveries, teamOptions } from "@/lib/data/delivery";
import { firstParam, parsePage } from "@/lib/data/search";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { cn } from "@/lib/utils";
import { DeliveryTable } from "./delivery-table";

export const metadata: Metadata = { title: "Deliveries" };

type Props = PageProps<"/deliveries">;

const TABS = [
  { value: "active", label: "To deliver" },
  { value: "delivered", label: DELIVERY_STATUS.delivered.label },
  { value: "partially_delivered", label: DELIVERY_STATUS.partially_delivered.label },
  { value: "failed", label: DELIVERY_STATUS.failed.label },
  { value: "cancelled", label: DELIVERY_STATUS.cancelled.label },
  { value: "all", label: "All" },
];

export default function DeliveriesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader eyebrow="Operations" title="Deliveries" description="Every order handed to a delivery team, with its outcome. Search by delivery or order number, customer or phone." />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <Deliveries searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Deliveries({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status) || "active";
  const scoped = isTeamScoped(user);
  const f = { q: firstParam(sp.q), teamId: scoped ? "" : firstParam(sp.team), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const [{ rows, total }, counts, teams] = await Promise.all([
    listDeliveries({ ...f, status: status === "all" ? "" : status, page }, user),
    deliveryStatusCounts(user),
    scoped ? Promise.resolve([]) : teamOptions(),
  ]);
  const filtered = Boolean(f.q || f.teamId || f.from || f.to);

  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string> = { status: status === "active" ? "" : status, q: f.q, team: f.teamId, from: f.from, to: f.to, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/deliveries?${qs}` : "/deliveries";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex gap-1.5 overflow-x-auto border-b border-border p-4 sm:px-5" role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={href({ status: t.value === "active" ? "" : t.value, page: "" })}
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
      <Form action="/deliveries" className={cn("grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-2", scoped ? "xl:grid-cols-[1.4fr_0.8fr_0.8fr_auto]" : "xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]")}>
        {status !== "active" && <input type="hidden" name="status" value={status} />}
        <div className="grid gap-1.5">
          <Label htmlFor="dq" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input id="dq" name="q" type="search" defaultValue={f.q} placeholder="DLV / ORD no., customer, phone…" className="pl-11" />
          </div>
        </div>
        {!scoped && (
          <div className="grid gap-1.5">
            <Label htmlFor="dteam" className="text-xs">
              Team
            </Label>
            <Select id="dteam" name="team" defaultValue={f.teamId}>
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
          <Label htmlFor="dfrom" className="text-xs">
            From
          </Label>
          <Input id="dfrom" name="from" type="date" defaultValue={f.from} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dto" className="text-xs">
            To
          </Label>
          <Input id="dto" name="to" type="date" defaultValue={f.to} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
            Apply
          </Button>
          {filtered && (
            <Link href={href({ q: "", team: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>
      {rows.length === 0 ? (
        <EmptyState
          icon={PackageCheck}
          title={filtered ? "No deliveries match" : status === "active" ? "Nothing waiting to be delivered" : "No deliveries here"}
          description={!filtered && status === "active" && can(user.role, "delivery.manage") ? "Give confirmed orders to a team from Assign orders." : undefined}
          action={
            !filtered && status === "active" && can(user.role, "delivery.manage") ? (
              <Link href="/deliveries/assign" className={buttonVariants()}>
                Assign orders
              </Link>
            ) : undefined
          }
        />
      ) : (
        <DeliveryTable rows={rows} showTeam={!scoped} />
      )}
      {total > 0 && <Pagination page={page} pageSize={DELIVERY_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
    </Card>
  );
}
