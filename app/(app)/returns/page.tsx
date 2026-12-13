import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { PackageOpen, Undo2 } from "lucide-react";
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
import { listReturns, returnStatusCounts, STOCK_DOC_PAGE_SIZE } from "@/lib/data/vehicle-stock";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, RETURN_STATUS } from "@/lib/vehicle-stock-labels";

export const metadata: Metadata = { title: "Vehicle returns" };

type Props = PageProps<"/returns">;

const TABS = [
  { value: "pending", label: "Waiting for check" },
  { value: "posted", label: "Checked" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

export default function ReturnsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="End-of-day returns"
        description="At the end of the run everything left on the vehicle comes back. The team says what it brings; Inventory counts it. Any difference is recorded as a discrepancy."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Returns searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "transfers.request") && !can(user.role, "returns.manage")) return null;
  return (
    <Link href="/returns/new" className={buttonVariants()}>
      <Undo2 /> Return stock
    </Link>
  );
}

async function Returns({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status) || (can(user.role, "returns.manage") ? "pending" : "all");
  const page = parsePage(sp.page);
  const [{ rows, total }, counts] = await Promise.all([listReturns({ status: status === "all" ? "" : status, page }, user), returnStatusCounts(user)]);
  const href = (s: string, p = 1) => `/returns?status=${s}${p > 1 ? `&page=${p}` : ""}`;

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
        <EmptyState icon={PackageOpen} title={status === "pending" ? "No returns waiting to be checked" : "No returns here"} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Return</TH>
              <TH>Team / vehicle</TH>
              <TH>Date</TH>
              <TH className="text-right">Products</TH>
              <TH>Declared / checked</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <Link href={`/returns/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                </TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="font-medium">{r.teamName}</span>
                    <span className="font-mono text-xs text-subtle">{r.registrationNo}</span>
                  </div>
                </TD>
                <TD className="text-sm whitespace-nowrap">{formatDate(r.returnDate)}</TD>
                <TD className="text-right tabular-nums">{r.products}</TD>
                <TD className="text-xs text-subtle">
                  {r.declaredByName ?? "—"} · {formatDateTime(r.createdAt)}
                  {r.checkedByName && <span className="block">checked by {r.checkedByName}</span>}
                </TD>
                <TD>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={RETURN_STATUS[r.status].variant}>{RETURN_STATUS[r.status].label}</Badge>
                    {r.discrepancies > 0 && <Badge variant="destructive">{r.discrepancies} discrepanc{r.discrepancies === 1 ? "y" : "ies"}</Badge>}
                  </div>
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
