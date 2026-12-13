import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PackagePlus, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { firstParam, parsePage } from "@/lib/data/search";
import { listTransfers, STOCK_DOC_PAGE_SIZE, transferStatusCounts } from "@/lib/data/vehicle-stock";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, LOADING_STATUS } from "@/lib/vehicle-stock-labels";

export const metadata: Metadata = { title: "Vehicle loading" };

type Props = PageProps<"/transfers">;

const TABS = [
  { value: "pending", label: "Waiting for approval" },
  { value: "posted", label: "Loaded" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

export default function TransfersPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="Vehicle loading"
        description="Each morning the team leader asks for the day's stock — the goods for its orders plus extra stock to sell. Inventory approves and the stock moves onto the vehicle."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Transfers searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "transfers.request")) return null;
  return (
    <Link href="/transfers/new" className={buttonVariants()}>
      <PackagePlus /> Request loading
    </Link>
  );
}

async function Transfers({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const sp = await searchParams;
  const approver = can(user.role, "transfers.approve");
  const status = firstParam(sp.status) || (approver ? "pending" : "all");
  const page = parsePage(sp.page);
  const [{ rows, total }, counts] = await Promise.all([listTransfers({ status: status === "all" ? "" : status, page }, user), transferStatusCounts(user)]);
  const href = (s: string, p = 1) => `/transfers?status=${s}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex gap-1.5 overflow-x-auto border-b border-border p-4 sm:px-5" role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={href(t.value)}
            aria-current={status === t.value ? "true" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
              status === t.value ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:text-foreground",
            )}
          >
            {t.label}
            {t.value === "pending" && (counts.pending ?? 0) > 0 && <span className="rounded-full bg-primary/15 px-1.5 text-[10px] text-primary tabular-nums">{counts.pending}</span>}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={status === "pending" ? "Nothing waiting for approval" : "No loadings here"}
          action={
            can(user.role, "transfers.request") ? (
              <Link href="/transfers/new" className={buttonVariants()}>
                <PackagePlus /> Request loading
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Loading</TH>
              <TH>Team / vehicle</TH>
              <TH>For</TH>
              <TH className="text-right">Orders</TH>
              <TH className="text-right">Products</TH>
              <TH>Requested</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <Link href={`/transfers/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                </TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="font-medium">{r.teamName}</span>
                    <span className="font-mono text-xs text-subtle">{r.registrationNo}</span>
                  </div>
                </TD>
                <TD className="text-sm whitespace-nowrap">{formatDate(r.loadDate)}</TD>
                <TD className="text-right tabular-nums">{r.orders}</TD>
                <TD className="text-right tabular-nums">{r.products}</TD>
                <TD className="text-xs text-subtle">
                  {r.requestedByName ?? "—"}
                  <span className="block">{formatDateTime(r.createdAt)}</span>
                </TD>
                <TD>
                  <Badge variant={LOADING_STATUS[r.status].variant}>{LOADING_STATUS[r.status].label}</Badge>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={STOCK_DOC_PAGE_SIZE} total={total} hrefFor={(p) => href(status, p)} />}
    </Card>
  );
}
