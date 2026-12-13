import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ImageIcon, PackageMinus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { CardSkeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { damagedProducts, DOCUMENT_PAGE_SIZE, listDamageRecords } from "@/lib/data/inventory";
import { parsePage } from "@/lib/data/search";
import { fileUrl } from "@/lib/files-url";
import { formatDateTime, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { DamagedActions, RecordDamageForm } from "./damage-forms";

export const metadata: Metadata = { title: "Damaged stock" };

export default function DamagedPage({ searchParams }: PageProps<"/inventory/damaged">) {
  return (
    <>
      <PageHeader title="Damaged stock" description="Damaged items are kept apart from sellable stock until they are written off or restored." />
      <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
        <Suspense fallback={<CardSkeleton />}>
          <RecordGuard />
        </Suspense>
        <div className="grid content-start gap-6">
          <Suspense fallback={<TableSkeleton rows={4} />}>
            <DamagedNow />
          </Suspense>
          <Suspense fallback={<TableSkeleton rows={6} />}>
            <Register searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </>
  );
}

async function RecordGuard() {
  const { allowed } = await authorize("inventory.manage");
  return allowed ? <RecordDamageForm /> : null;
}

async function DamagedNow() {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const rows = await damagedProducts();
  const approve = can(user.role, "inventory.approve");
  const showCost = canSeeCost(user.role);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Currently damaged</CardTitle>
        <CardDescription>{approve ? "Write off what is destroyed or returned; restore anything marked by mistake." : "Approvers write off or restore these."}</CardDescription>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState icon={PackageMinus} title="No damaged stock" />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">Damaged</TH>
              {showCost && <TH className="text-right">Value</TH>}
              {approve && (
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              )}
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link href={`/inventory/${r.id}`} className="grid leading-tight hover:text-primary">
                    <span className="font-semibold">{r.name}</span>
                    <span className="font-mono text-xs text-subtle">{r.sku}</span>
                  </Link>
                </TD>
                <TD className="text-right font-bold text-destructive tabular-nums">{formatQty(r.damaged, r.unit)}</TD>
                {showCost && <TD className="text-right text-subtle tabular-nums">{formatMoney(r.damaged * r.avgCost)}</TD>}
                {approve && (
                  <TD>
                    <DamagedActions productId={r.id} productName={r.name} damaged={r.damaged} unit={r.unit} />
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

async function Register({ searchParams }: Pick<PageProps<"/inventory/damaged">, "searchParams">) {
  const { allowed } = await authorize("inventory.view");
  if (!allowed) return null;
  const page = parsePage((await searchParams).page);
  const { rows, total } = await listDamageRecords(page);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Damage register</CardTitle>
        <CardDescription>Every damage report, with its photo.</CardDescription>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState icon={PackageMinus} title="Nothing reported yet" />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Number</TH>
              <TH>Product</TH>
              <TH className="text-right">Qty</TH>
              <TH>Reason</TH>
              <TH>Photo</TH>
              <TH>Reported</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ record: r, productName, unit }) => (
              <TR key={r.id}>
                <TD className="font-mono text-xs font-semibold">{r.number}</TD>
                <TD className="font-medium">{productName}</TD>
                <TD className="text-right tabular-nums">{formatQty(r.quantity, unit)}</TD>
                <TD className="max-w-72 text-sm text-subtle">{r.reason}</TD>
                <TD>
                  {r.photoFileId ? (
                    <a href={fileUrl(r.photoFileId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                      <ImageIcon className="size-3.5" /> View
                    </a>
                  ) : (
                    <span className="text-xs text-subtle">—</span>
                  )}
                </TD>
                <TD className="text-xs text-subtle">
                  {r.createdByName} · {formatDateTime(r.createdAt)}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={DOCUMENT_PAGE_SIZE} total={total} hrefFor={(p) => (p > 1 ? `/inventory/damaged?page=${p}` : "/inventory/damaged")} />}
    </Card>
  );
}
