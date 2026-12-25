import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Barcode, History, PackagePlus, Pencil, Power, PowerOff, Printer, Warehouse } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { AuditList } from "@/components/audit-list";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { recentAuditLogs } from "@/lib/data/audit";
import { getStockPosition } from "@/lib/data/inventory";
import { getProduct } from "@/lib/data/products";
import { firstParam } from "@/lib/data/search";
import { formatDateTime, formatMoney } from "@/lib/format";
import { barcodeFormat, formatQty, roundQty, unitLabel } from "@/lib/products";
import { tracksUnitBarcodes } from "@/lib/unit-barcodes";
import { cn } from "@/lib/utils";
import { setProductActive } from "../actions";
import { ProductGallery } from "./product-gallery";
import { RestockHistory } from "./restock-history";

export const metadata: Metadata = { title: "Product" };

type Props = PageProps<"/products/[id]">;

export default function ProductPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Products
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-28 rounded-xl" />
            <div className="grid gap-6 lg:grid-cols-2">
              <CardSkeleton className="min-h-96" />
              <CardSkeleton />
            </div>
          </div>
        }
      >
        <ProductDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function Stat({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-0.5", className)}>
      <dt className="text-xs font-semibold text-subtle">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

async function ProductDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;

  const { id } = await params;
  const sp = await searchParams;
  const data = await getProduct(id);
  if (!data) notFound();

  const { product, categoryName, parentCategoryName, images, prices } = data;
  const manage = can(user.role, "products.manage");
  const showCost = canSeeCost(user.role);
  const profit = product.sellingPrice - product.costPrice;
  const margin = product.sellingPrice > 0 ? (profit / product.sellingPrice) * 100 : 0;

  return (
    <div className="grid gap-6">
      {firstParam(sp.created) && (
        <Alert variant="success" title="Product saved">
          {product.name} was added as {product.sku}.
          {firstParam(sp.stocked)
            ? tracksUnitBarcodes(product.unit)
              ? " Its opening stock is in the warehouse and every unit has its own barcode: print them from Restocks & unit barcodes below."
              : " Its opening stock is in the warehouse."
            : manage
              ? " Add photos and print barcode labels below."
              : ""}
        </Alert>
      )}
      {firstParam(sp.updated) && <Alert variant="success">Changes saved.</Alert>}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid gap-1.5">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">
              {parentCategoryName ? `${parentCategoryName} › ` : ""}
              {categoryName}
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-balance">{product.name}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-subtle">
              <span className="font-mono text-xs">{product.sku}</span>
              {product.barcode && (
                <>
                  <span aria-hidden>·</span>
                  <span className="flex items-center gap-1 font-mono text-xs">
                    <Barcode className="size-3.5" aria-hidden /> {product.barcode}
                  </span>
                </>
              )}
              <Badge variant={product.isActive ? "success" : "muted"}>{product.isActive ? "Active" : "Inactive"}</Badge>
              {product.taxable && <Badge variant="muted">VAT</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {manage && (
              <Link href={`/products/${product.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
            )}
            {manage && (
              <Link href={`/products/labels?ids=${product.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Printer /> Print labels
              </Link>
            )}
            {can(user.role, "inventory.manage") && product.isActive && (
              <Link href={`/inventory/receipts/new?product=${product.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <PackagePlus /> Restock
              </Link>
            )}
            {manage &&
              (product.isActive ? (
                <ActionButton
                  variant="destructive-outline"
                  action={setProductActive.bind(null, product.id, false)}
                  confirm={{
                    title: `Deactivate "${product.name}"?`,
                    description: "It will disappear from orders and the POS. Its price, sales and stock history are kept, and you can reactivate it any time.",
                    confirmLabel: "Deactivate",
                    destructive: true,
                  }}
                >
                  <PowerOff /> Deactivate
                </ActionButton>
              ) : (
                <ActionButton action={setProductActive.bind(null, product.id, true)}>
                  <Power /> Reactivate
                </ActionButton>
              ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="animate-in lg:col-span-2">
          <CardContent>
            <ProductGallery productId={product.id} productName={product.name} images={images} canManage={manage} />
          </CardContent>
        </Card>

        <div className="grid content-start gap-6 lg:col-span-3">
          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Pricing</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                <Stat label="Selling price">
                  <span className="text-2xl font-extrabold tabular-nums">{formatMoney(product.sellingPrice)}</span>
                  <span className="text-xs font-normal text-subtle"> / {product.unit}</span>
                </Stat>
                <Stat label="Lowest allowed price">{product.minSellingPrice != null ? formatMoney(product.minSellingPrice) : "No discounts below price"}</Stat>
                {showCost && <Stat label="Cost price">{formatMoney(product.costPrice)}</Stat>}
                {showCost && (
                  <Stat label="Margin" className={profit < 0 ? "text-destructive" : "text-success"}>
                    {formatMoney(profit)} ({margin.toFixed(1)}%)
                  </Stat>
                )}
                <Stat label="VAT">{product.taxable ? "Applicable" : "Not applicable"}</Stat>
              </dl>
            </CardContent>
          </Card>

          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-5">
              <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                <Stat label="Selling unit">{unitLabel(product.unit)}</Stat>
                <Stat label="Units per pack">{product.packSize}</Stat>
                <Stat label="Low-stock alert at">
                  {product.reorderLevel} {product.unit}
                </Stat>
                <Stat label="Barcode type">{product.barcode ? barcodeFormat(product.barcode).replace("CODE128", "Code 128").replace("EAN13", "EAN-13").replace("EAN8", "EAN-8").replace("UPC", "UPC-A") : "None"}</Stat>
                <Stat label="Added">{formatDateTime(product.createdAt)}</Stat>
                <Stat label="Last changed">{formatDateTime(product.updatedAt)}</Stat>
              </dl>
              {product.description && <p className="text-sm whitespace-pre-line text-subtle">{product.description}</p>}
            </CardContent>
          </Card>

          <Suspense fallback={<CardSkeleton />}>
            <StockSummary productId={product.id} reorderLevel={product.reorderLevel} unit={product.unit} canSeeStockCard={can(user.role, "inventory.view")} />
          </Suspense>
        </div>
      </div>

      {(can(user.role, "inventory.view") || manage) && (
        <Suspense fallback={<CardSkeleton />}>
          <RestockHistory
            productId={product.id}
            productName={product.name}
            unit={product.unit}
            canReceive={can(user.role, "inventory.manage") && product.isActive}
            canPrint={manage}
            showCost={showCost}
          />
        </Suspense>
      )}

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>Price history</CardTitle>
          <CardDescription>Every price this product has had, newest first.</CardDescription>
        </CardHeader>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>When</TH>
              <TH className="text-right">Selling price</TH>
              <TH className="text-right">Lowest allowed</TH>
              {showCost && <TH className="text-right">Cost</TH>}
              <TH>Changed by</TH>
              <TH>Reason</TH>
            </TR>
          </THead>
          <TBody>
            {prices.map((row, index) => {
              const older = prices[index + 1];
              const direction = older ? Math.sign(row.sellingPrice - older.sellingPrice) : 0;
              return (
                <TR key={row.id}>
                  <TD className="text-xs whitespace-nowrap text-subtle">{formatDateTime(row.createdAt)}</TD>
                  <TD className={cn("text-right font-semibold tabular-nums", direction > 0 && "text-destructive", direction < 0 && "text-success")}>
                    {direction > 0 ? "▲ " : direction < 0 ? "▼ " : ""}
                    {formatMoney(row.sellingPrice)}
                  </TD>
                  <TD className="text-right tabular-nums">{row.minSellingPrice != null ? formatMoney(row.minSellingPrice) : "—"}</TD>
                  {showCost && <TD className="text-right text-subtle tabular-nums">{formatMoney(row.costPrice)}</TD>}
                  <TD className="text-sm">{row.changedByName ?? "—"}</TD>
                  <TD className="text-sm text-subtle">{row.reason ?? "—"}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>

      {can(user.role, "audit.view") && (
        <Suspense fallback={<CardSkeleton />}>
          <ProductActivity productId={product.id} />
        </Suspense>
      )}
    </div>
  );
}

async function ProductActivity({ productId }: { productId: string }) {
  const entries = await recentAuditLogs(10, { entityType: "product", entityId: productId });
  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>History</CardTitle>
        <CardDescription>Changes made to this product</CardDescription>
      </CardHeader>
      <CardContent className="pt-2">
        {entries.length === 0 ? <p className="py-4 text-sm text-subtle">No history yet.</p> : <AuditList entries={entries} compact />}
      </CardContent>
    </Card>
  );
}

async function StockSummary({
  productId,
  reorderLevel,
  unit,
  canSeeStockCard,
}: {
  productId: string;
  reorderLevel: number;
  unit: string;
  canSeeStockCard: boolean;
}) {
  const position = await getStockPosition(productId);
  if (!position) return null;
  const available = roundQty(position.onHand - position.reserved);
  const status =
    available <= 0
      ? { label: "Out of stock", variant: "destructive" as const }
      : reorderLevel > 0 && available <= reorderLevel
        ? { label: "Low stock", variant: "warning" as const }
        : { label: "In stock", variant: "success" as const };

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            <Warehouse className="size-4 text-primary" aria-hidden /> Warehouse stock
          </CardTitle>
          <CardDescription>Available = on hand − reserved for orders.</CardDescription>
        </div>
        <Badge variant={status.variant}>{status.label}</Badge>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          <Stat label="Available">
            <span className="text-2xl font-extrabold text-primary tabular-nums">{formatQty(available)}</span>
            <span className="text-xs font-normal text-subtle"> {unit}</span>
          </Stat>
          {canSeeStockCard && <Stat label="On hand">{formatQty(position.onHand, unit)}</Stat>}
          {canSeeStockCard && <Stat label="Reserved">{formatQty(position.reserved, unit)}</Stat>}
          {canSeeStockCard && (
            <Stat label="Damaged" className={position.damaged > 0 ? "text-destructive" : undefined}>
              {formatQty(position.damaged, unit)}
            </Stat>
          )}
        </dl>
        {canSeeStockCard && (
          <Link href={`/inventory/${productId}`} className={buttonVariants({ variant: "outline", size: "sm", className: "justify-self-start" })}>
            <History /> Stock card &amp; movements
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
