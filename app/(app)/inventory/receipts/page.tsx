import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Truck } from "lucide-react";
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
import { can, canSeeCost } from "@/lib/auth/permissions";
import { DOCUMENT_PAGE_SIZE, listReceipts } from "@/lib/data/inventory";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDate, formatMoney } from "@/lib/format";
import { DOCUMENT_STATUS } from "@/lib/inventory-labels";
import { DocStatusTabs } from "../doc-status-tabs";

export const metadata: Metadata = { title: "Goods received" };

export default function ReceiptsPage({ searchParams }: PageProps<"/inventory/receipts">) {
  return (
    <>
      <PageHeader
        title="Goods received"
        description="Supplier deliveries (GRNs). Drafts can be edited; posted receipts are final and added to stock."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-full" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Receipts searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return null;
  return (
    <Link href="/inventory/receipts/new" className={buttonVariants()}>
      <Truck /> Receive goods
    </Link>
  );
}

async function Receipts({ searchParams }: Pick<PageProps<"/inventory/receipts">, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status);
  const page = parsePage(sp.page);
  const { rows, total } = await listReceipts({ status, page });
  const showCost = canSeeCost(user.role);

  return (
    <Card className="animate-in overflow-hidden">
      <div className="border-b border-glass-border p-4 sm:p-5">
        <DocStatusTabs
          base="/inventory/receipts"
          current={status}
          options={[
            { value: "", label: "All" },
            { value: "draft", label: "Drafts" },
            { value: "posted", label: "Posted" },
            { value: "cancelled", label: "Cancelled" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No goods received notes"
          description={can(user.role, "inventory.manage") ? "Record the next supplier delivery with “Receive goods”." : undefined}
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>GRN</TH>
              <TH>Supplier</TH>
              <TH>Received</TH>
              <TH className="text-right">Products</TH>
              {showCost && <TH className="text-right">Total cost</TH>}
              <TH>Status</TH>
              <TH>Entered by</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <Link href={`/inventory/receipts/${r.id}`} className="font-mono font-semibold after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                </TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="font-medium">{r.supplierName}</span>
                    {r.supplierReference && <span className="text-xs text-subtle">Ref {r.supplierReference}</span>}
                  </div>
                </TD>
                <TD className="text-sm whitespace-nowrap">{formatDate(r.receivedOn)}</TD>
                <TD className="text-right tabular-nums">{r.lines}</TD>
                {showCost && <TD className="text-right font-semibold tabular-nums">{formatMoney(r.totalCost)}</TD>}
                <TD>
                  <Badge variant={DOCUMENT_STATUS[r.status].variant}>{DOCUMENT_STATUS[r.status].label}</Badge>
                </TD>
                <TD className="text-xs text-subtle">{r.createdByName}</TD>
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
          hrefFor={(p) => `/inventory/receipts?${new URLSearchParams({ ...(status ? { status } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`}
        />
      )}
    </Card>
  );
}
