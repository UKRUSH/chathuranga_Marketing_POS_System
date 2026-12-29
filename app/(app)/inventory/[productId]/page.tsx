import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { History, Package } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { getStockPosition, listMovements, MOVEMENT_PAGE_SIZE } from "@/lib/data/inventory";
import { productUnitBatches } from "@/lib/data/unit-barcodes";
import { tracksUnitBarcodes } from "@/lib/unit-barcodes";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { MovementFilters } from "../movement-filters";
import { MovementTable } from "../movement-table";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Stock card" };

type Props = PageProps<"/inventory/[productId]">;

export default function StockCardPage({ params, searchParams }: Props) {
  return (
    <>
      <BackLink href="/inventory" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-40 rounded-xl" />
            <TableSkeleton rows={8} />
          </div>
        }
      >
        <StockCard params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function StockCard({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const { productId } = await params;
  const position = await getStockPosition(productId);
  if (!position) notFound();

  const sp = await searchParams;
  const filters = { type: firstParam(sp.type), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const [{ rows, total }, batches] = await Promise.all([
    listMovements({ ...filters, productId, page }),
    tracksUnitBarcodes(position.unit) ? productUnitBatches(productId) : Promise.resolve([]),
  ]);
  const showCost = canSeeCost(user.role);
  const available = roundQty(position.onHand - position.reserved);
  const base = `/inventory/${productId}`;

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  };

  const stats = [
    { label: "On hand", value: formatQty(position.onHand, position.unit) },
    { label: "Reserved for orders", value: formatQty(position.reserved, position.unit) },
    { label: "Available to sell", value: formatQty(available, position.unit), strong: true },
    { label: "Damaged", value: formatQty(position.damaged, position.unit), danger: position.damaged > 0 },
    ...(showCost
      ? [
          { label: "Average cost", value: formatMoney(position.avgCost) },
          { label: "Stock value", value: formatMoney(position.onHand * position.avgCost) },
        ]
      : []),
  ];

  return (
    <>
      <Card className="animate-in">
        <CardContent className="grid gap-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="grid gap-1">
              <p className="text-xs font-bold tracking-wider text-primary uppercase">Stock card · {position.categoryName}</p>
              <h1 className="text-2xl font-extrabold tracking-tight">{position.name}</h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-subtle">
                <span className="font-mono text-xs">{position.sku}</span>
                {position.barcode && <span className="font-mono text-xs">· {position.barcode}</span>}
                {!position.isActive && <Badge variant="muted">Inactive product</Badge>}
                {position.reorderLevel > 0 && available <= position.reorderLevel && (
                  <Badge variant={available <= 0 ? "destructive" : "warning"}>{available <= 0 ? "Out of stock" : "Low stock"}</Badge>
                )}
              </p>
            </div>
            <Link href={`/products/${position.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Package /> Product details
            </Link>
          </div>
          <dl className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", stats.length === 6 ? "lg:grid-cols-6" : "lg:grid-cols-4")}>
            {stats.map((s) => (
              <div key={s.label} className="surface-muted grid gap-0.5 rounded-lg p-3.5">
                <dt className="text-xs font-semibold text-subtle">{s.label}</dt>
                <dd className={cn("text-lg font-extrabold tabular-nums", "strong" in s && s.strong && "text-primary", "danger" in s && s.danger && "text-destructive")}>
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-subtle">
            Low-stock alert at {formatQty(position.reorderLevel, position.unit)} available
            {position.lastMovementAt ? ` · last movement ${formatDateTime(position.lastMovementAt)}` : ""}
          </p>
        </CardContent>
      </Card>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle className="flex items-center gap-2">
            <History className="size-4 text-primary" aria-hidden /> Movement history
          </CardTitle>
          <CardDescription>Every change to this product&apos;s stock, newest first, with the balance after each one.</CardDescription>
        </CardHeader>
        <MovementFilters action={base} values={filters} today={todayIso()} />
        {rows.length === 0 ? (
          <EmptyState icon={History} title="No movements yet" description="Receive goods or enter opening stock to start the stock card." />
        ) : (
          <MovementTable
            rows={rows}
            showCost={showCost}
            canPrintBarcodes={can(user.role, "products.manage")}
            barcodeProduct={{ name: position.name, sellingPrice: position.sellingPrice }}
            barcodeBlocks={Object.fromEntries(
              batches.filter((b) => b.receiptId).map((b) => [b.receiptId!, { id: b.id, firstSerial: b.firstSerial, lastSerial: b.lastSerial }]),
            )}
          />
        )}
        {total > 0 && <Pagination page={page} pageSize={MOVEMENT_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
      </Card>
    </>
  );
}
