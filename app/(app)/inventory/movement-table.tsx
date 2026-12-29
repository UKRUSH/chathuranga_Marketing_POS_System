import Link from "next/link";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { StockMovement, StockMovementType } from "@/lib/db/schema";
import { formatDateTime, formatMoney } from "@/lib/format";
import { MOVEMENT_LABELS } from "@/lib/inventory-labels";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { MovementBarcodes, type BarcodeBlock, type BarcodeProduct } from "./movement-barcodes";

const TYPE_VARIANT: Partial<Record<StockMovementType, BadgeVariant>> = {
  receipt: "success",
  adjustment: "default",
  damage: "destructive",
  damage_disposal: "muted",
  damage_restore: "warning",
};

function referenceHref(type: string | null, id: string | null): string | null {
  if (!type || !id) return null;
  if (type === "sample") return `/samples?id=${id}`;
  if (type === "package") return `/inventory/packege#package-${id}`;
  if (type === "receipt") return `/inventory/receipts/${id}`;
  if (type === "adjustment") return `/inventory/adjustments/${id}`;
  if (type === "damage") return "/inventory/damaged";
  if (type === "order") return `/orders/${id}`;
  if (type === "refund") return "/refunds";
  return null;
}

function Signed({ value, unit }: { value: number; unit: string }) {
  if (value === 0) return <span className="text-subtle">—</span>;
  return (
    <span className={cn("font-semibold", value > 0 ? "text-success" : "text-destructive")}>
      {value > 0 ? "+" : "−"}
      {formatQty(Math.abs(value), unit)}
    </span>
  );
}

/** Ledger rows. With `product` omitted, each row links to its product's stock card. */
export function MovementTable({
  rows,
  showProduct,
  showCost,
  barcodeBlocks,
  barcodeProduct,
  canPrintBarcodes = false,
}: {
  rows: { movement: StockMovement; productName?: string; productSku?: string; unit: string }[];
  showProduct?: boolean;
  showCost?: boolean;
  /** Goods receipt id → the unit barcode block it gave this product; adds a "Barcodes" button to those rows. */
  barcodeBlocks?: Record<string, BarcodeBlock>;
  /** Name and price printed on those labels (the stock card's one product). */
  barcodeProduct?: BarcodeProduct;
  canPrintBarcodes?: boolean;
}) {
  return (
    <Table>
      <THead>
        <TR className="hover:bg-transparent">
          <TH>When</TH>
          {showProduct && <TH>Product</TH>}
          <TH>Movement</TH>
          <TH>Reference</TH>
          <TH className="text-right">Sellable</TH>
          <TH className="text-right">Balance</TH>
          <TH className="text-right">Damaged</TH>
          {showCost && <TH className="text-right">Unit cost</TH>}
          <TH>By</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map(({ movement: m, productName, productSku, unit }) => {
          const href = referenceHref(m.referenceType, m.referenceId);
          const block = m.referenceType === "receipt" && m.referenceId ? barcodeBlocks?.[m.referenceId] : undefined;
          return (
            <TR key={m.id}>
              <TD className="text-xs whitespace-nowrap text-subtle">{formatDateTime(m.createdAt)}</TD>
              {showProduct && (
                <TD>
                  <Link href={`/inventory/${m.productId}`} className="grid leading-tight hover:text-primary">
                    <span className="font-semibold">{productName}</span>
                    <span className="font-mono text-[11px] text-subtle">{productSku}</span>
                  </Link>
                </TD>
              )}
              <TD>
                <div className="grid gap-1">
                  <Badge variant={TYPE_VARIANT[m.type] ?? "muted"} className="justify-self-start">
                    {MOVEMENT_LABELS[m.type]}
                  </Badge>
                  {m.note && <span className="max-w-64 text-xs text-subtle">{m.note}</span>}
                  {block && barcodeProduct && (
                    <span className="justify-self-start">
                      <MovementBarcodes block={block} product={barcodeProduct} reference={m.referenceNumber ?? "Receipt"} canPrint={canPrintBarcodes} />
                    </span>
                  )}
                </div>
              </TD>
              <TD className="font-mono text-xs">
                {m.referenceNumber ? (
                  href ? (
                    <Link href={href} className="text-primary hover:underline">
                      {m.referenceNumber}
                    </Link>
                  ) : (
                    m.referenceNumber
                  )
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </TD>
              <TD className="text-right tabular-nums">
                <Signed value={m.quantity} unit={unit} />
              </TD>
              <TD className="text-right font-bold tabular-nums">{formatQty(m.balanceAfter)}</TD>
              <TD className="text-right tabular-nums">
                {m.damagedQuantity !== 0 ? (
                  <span className="text-xs">
                    <Signed value={m.damagedQuantity} unit={unit} /> <span className="text-subtle">→ {formatQty(m.damagedAfter)}</span>
                  </span>
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </TD>
              {showCost && <TD className="text-right text-xs text-subtle tabular-nums">{m.unitCost != null ? formatMoney(m.unitCost) : "—"}</TD>}
              <TD className="text-xs text-subtle">{m.createdByName ?? "—"}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
