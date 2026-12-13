import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { DOCUMENT_PAGE_SIZE, listAdjustments } from "@/lib/data/inventory";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime } from "@/lib/format";
import { ADJUSTMENT_REASONS, DOCUMENT_STATUS } from "@/lib/inventory-labels";
import { DocStatusTabs } from "../doc-status-tabs";

export const metadata: Metadata = { title: "Stock adjustments" };

export default function AdjustmentsPage({ searchParams }: PageProps<"/inventory/adjustments">) {
  return (
    <>
      <PageHeader
        title="Stock adjustments"
        description="Corrections for expired, lost, found or miscounted stock. Each one is approved by a second person before stock changes."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-full" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Adjustments searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return null;
  return (
    <Link href="/inventory/adjustments/new" className={buttonVariants()}>
      <ClipboardCheck /> New adjustment
    </Link>
  );
}

async function Adjustments({ searchParams }: Pick<PageProps<"/inventory/adjustments">, "searchParams">) {
  const { allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status);
  const page = parsePage(sp.page);
  const { rows, total } = await listAdjustments({ status, page });

  return (
    <Card className="animate-in overflow-hidden">
      <div className="border-b border-glass-border p-4 sm:p-5">
        <DocStatusTabs
          base="/inventory/adjustments"
          current={status}
          options={[
            { value: "", label: "All" },
            { value: "pending", label: "Awaiting approval" },
            { value: "posted", label: "Approved" },
            { value: "rejected", label: "Rejected" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title={status === "pending" ? "Nothing waiting for approval" : "No adjustments yet"} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Number</TH>
              <TH>Reason</TH>
              <TH className="text-right">Products</TH>
              <TH>Requested</TH>
              <TH>Status</TH>
              <TH>Decided by</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <Link href={`/inventory/adjustments/${r.id}`} className="font-mono font-semibold after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                </TD>
                <TD className="text-sm">{ADJUSTMENT_REASONS[r.reason].label}</TD>
                <TD className="text-right tabular-nums">{r.lines}</TD>
                <TD className="text-xs text-subtle">
                  {r.createdByName} · {formatDateTime(r.createdAt)}
                </TD>
                <TD>
                  <Badge variant={DOCUMENT_STATUS[r.status].variant}>{DOCUMENT_STATUS[r.status].label}</Badge>
                </TD>
                <TD className="text-xs text-subtle">{r.decidedByName ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && (
        <Pagination
          page={page}
          pageSize={DOCUMENT_PAGE_SIZE}
          total={total}
          hrefFor={(p) => `/inventory/adjustments?${new URLSearchParams({ ...(status ? { status } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`}
        />
      )}
    </Card>
  );
}
