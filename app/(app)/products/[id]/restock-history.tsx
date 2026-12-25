import Link from "next/link";
import { Barcode, PackagePlus, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getStockPosition } from "@/lib/data/inventory";
import { getDb } from "@/lib/db";
import { labellableUnits } from "@/lib/inventory";
import { productRestocks, productUnitBatches } from "@/lib/data/unit-barcodes";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { formatSerialRange, tracksUnitBarcodes, unitBarcode } from "@/lib/unit-barcodes";
import { LabelStockDialog } from "./label-stock-dialog";

type Row = {
  key: string;
  at: Date;
  receivedOn: string | null;
  source: { kind: "receipt"; id: string; number: string; supplier: string } | { kind: "existing"; note: string | null };
  quantity: number;
  unitCost: number | null;
  by: string | null;
  batch: { id: string; first: number; last: number } | null;
};

/**
 * Restock history for one product — every posted goods receipt (opening stock included) and every
 * catch-up labelling of stock on hand — with the block of unit barcodes each one was given.
 */
export async function RestockHistory({
  productId,
  productName,
  unit,
  canReceive,
  canPrint,
  showCost,
}: {
  productId: string;
  productName: string;
  unit: string;
  canReceive: boolean;
  canPrint: boolean;
  showCost: boolean;
}) {
  const [restocks, batches, position] = await Promise.all([productRestocks(productId), productUnitBatches(productId), getStockPosition(productId)]);
  const labelled = tracksUnitBarcodes(unit);
  const onHand = position?.onHand ?? 0;
  const unitsLabelled = batches.reduce((n, b) => n + b.quantity, 0);
  const canLabel = canReceive && labelled && onHand >= 1 ? await labellableUnits(await getDb(), productId) : 0;

  const rows: Row[] = [
    ...restocks.map((r) => ({
      key: r.itemId,
      at: r.postedAt ?? new Date(r.receivedOn),
      receivedOn: r.receivedOn,
      source: { kind: "receipt" as const, id: r.receiptId, number: r.number, supplier: r.supplierName },
      quantity: r.quantity,
      unitCost: r.unitCost,
      by: r.postedByName,
      batch: r.batchId ? { id: r.batchId, first: r.firstSerial!, last: r.lastSerial! } : null,
    })),
    ...batches
      .filter((b) => b.source === "existing_stock")
      .map((b) => ({
        key: b.id,
        at: b.createdAt,
        receivedOn: null,
        source: { kind: "existing" as const, note: b.note },
        quantity: b.quantity,
        unitCost: null,
        by: b.createdByName,
        batch: { id: b.id, first: b.firstSerial, last: b.lastSerial },
      })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const allBatchIds = batches.map((b) => b.id);

  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="flex-col gap-3 pb-4 sm:flex-row sm:items-start sm:justify-between sm:pb-4">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            <Barcode className="size-4 text-primary" aria-hidden /> Restocks &amp; unit barcodes
          </CardTitle>
          <CardDescription>
            {labelled
              ? `Every unit received gets its own barcode. ${unitsLabelled.toLocaleString("en-US")} unit${unitsLabelled === 1 ? "" : "s"} labelled in ${batches.length} block${batches.length === 1 ? "" : "s"}; ${formatQty(onHand, unit)} on hand now.`
              : `Sold by ${unit}, so stock is weighed or measured and has no unit barcodes. ${formatQty(onHand, unit)} on hand now.`}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPrint && allBatchIds.length > 1 && (
            <Link href={`/products/labels?batch=${allBatchIds.slice(0, 20).join(",")}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Printer /> Print all unit labels
            </Link>
          )}
          {canLabel > 0 && <LabelStockDialog productId={productId} productName={productName} unit={unit} max={canLabel} />}
          {canReceive && (
            <Link href={`/inventory/receipts/new?product=${productId}`} className={buttonVariants({ size: "sm" })}>
              <PackagePlus /> Restock
            </Link>
          )}
        </div>
      </CardHeader>

      {rows.length === 0 ? (
        <EmptyState
          icon={PackagePlus}
          title="No stock received yet"
          description={canReceive ? "Restock to record a delivery. Each unit gets its own barcode when the receipt is posted." : "Inventory staff add stock with a goods receipt."}
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Received</TH>
              <TH>From</TH>
              <TH className="text-right">Quantity</TH>
              {showCost && <TH className="text-right">Unit cost</TH>}
              {labelled && <TH>Unit barcodes</TH>}
              {labelled && canPrint && <TH className="text-right">Labels</TH>}
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.key}>
                <TD className="whitespace-nowrap">
                  <span className="grid leading-tight">
                    <span className="font-semibold">{r.receivedOn ? formatDate(r.receivedOn) : formatDate(r.at)}</span>
                    <span className="text-xs text-subtle">
                      {formatDateTime(r.at)}
                      {r.by ? ` · ${r.by}` : ""}
                    </span>
                  </span>
                </TD>
                <TD>
                  {r.source.kind === "receipt" ? (
                    <Link href={`/inventory/receipts/${r.source.id}`} className="grid leading-tight hover:text-primary">
                      <span className="font-mono text-sm font-semibold">{r.source.number}</span>
                      <span className="text-xs text-subtle">{r.source.supplier}</span>
                    </Link>
                  ) : (
                    <span className="grid gap-0.5 leading-tight">
                      <Badge variant="muted" className="justify-self-start">
                        Stock on hand
                      </Badge>
                      {r.source.note && <span className="text-xs text-subtle">{r.source.note}</span>}
                    </span>
                  )}
                </TD>
                <TD className="text-right font-semibold tabular-nums">{formatQty(r.quantity, unit)}</TD>
                {showCost && <TD className="text-right tabular-nums">{r.unitCost != null ? formatMoney(r.unitCost) : "—"}</TD>}
                {labelled && (
                  <TD>
                    {r.batch ? (
                      <span className="grid leading-tight">
                        <span className="font-mono text-sm font-semibold tabular-nums">{formatSerialRange(r.batch.first, r.batch.last)}</span>
                        <span className="font-mono text-[11px] text-subtle">
                          {unitBarcode(r.batch.first)}
                          {r.batch.last > r.batch.first ? ` – ${unitBarcode(r.batch.last)}` : ""}
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs text-subtle">None (received before unit barcodes)</span>
                    )}
                  </TD>
                )}
                {labelled && canPrint && (
                  <TD className="text-right">
                    {r.batch && (
                      <Link href={`/products/labels?batch=${r.batch.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                        <Printer /> Print
                      </Link>
                    )}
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
