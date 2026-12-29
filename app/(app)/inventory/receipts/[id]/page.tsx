import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, Pencil, Printer, XCircle } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocAmountWords, DocFooter, DocHeader, DocNote, DocPanels, DocSignatures, DocStamp, DocTotals } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { getReceipt } from "@/lib/data/inventory";
import { receiptUnitBatches } from "@/lib/data/unit-barcodes";
import { firstParam } from "@/lib/data/search";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { DOCUMENT_STATUS } from "@/lib/inventory-labels";
import { formatQty, qtyTotal } from "@/lib/products";
import { formatSerialRange, tracksUnitBarcodes, unitBarcode } from "@/lib/unit-barcodes";
import { cancelReceipt, postReceipt } from "../actions";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Goods received note" };

type Props = PageProps<"/inventory/receipts/[id]">;

export default function ReceiptPage({ params, searchParams }: Props) {
  return (
    <>
      <BackLink href="/inventory/receipts" />
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Receipt params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Receipt({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getReceipt(id);
  if (!data) notFound();
  const { receipt, items } = data;
  const batches = await receiptUnitBatches(receipt.id);
  const manage = can(user.role, "inventory.manage");
  const canPrintLabels = can(user.role, "products.manage");
  const posted = receipt.status === "posted";
  const unitsLabelled = [...batches.values()].reduce((n, b) => n + b.lastSerial - b.firstSerial + 1, 0);
  const countable = items.some((i) => tracksUnitBarcodes(i.unit));
  const showCost = canSeeCost(user.role);
  const status = DOCUMENT_STATUS[receipt.status];

  const meta: [string, string][] = [
    ["Supplier", receipt.supplierName],
    ["Supplier reference", receipt.supplierReference ?? "—"],
    ["Received on", formatDate(receipt.receivedOn)],
    ["Entered by", `${receipt.createdByName ?? "—"} · ${formatDateTime(receipt.createdAt)}`],
    ...(receipt.postedAt ? ([["Posted by", `${receipt.postedByName} · ${formatDateTime(receipt.postedAt)}`]] as [string, string][]) : []),
  ];

  return (
    <>
      {firstParam(sp.posted) && (
        <Alert variant="success" title="Stock added">
          {receipt.number} is posted. The warehouse stock and average costs are updated
          {unitsLabelled > 0 ? `, and ${unitsLabelled.toLocaleString("en-US")} unit barcode${unitsLabelled === 1 ? " was" : "s were"} made — print them below.` : "."}
        </Alert>
      )}
      {firstParam(sp.saved) && <Alert variant="info" title="Draft saved">Stock is not changed, and no unit barcodes are made, until you post this receipt.</Alert>}

      <Card className="animate-in">
        <CardContent className="grid gap-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="grid gap-1">
              <p className="text-xs font-bold tracking-wider text-primary uppercase">Goods received note</p>
              <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
                {receipt.number} <Badge variant={status.variant}>{status.label}</Badge>
              </h1>
            </div>
            <div className="flex flex-wrap gap-2">
              {manage && receipt.status === "draft" && (
                <>
                  <Link href={`/inventory/receipts/${receipt.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    <Pencil /> Edit draft
                  </Link>
                  <ActionButton
                    variant="destructive-outline"
                    action={cancelReceipt.bind(null, receipt.id)}
                    confirm={{ title: `Cancel ${receipt.number}?`, description: "The draft is kept for the record but can no longer be posted.", confirmLabel: "Cancel draft", destructive: true }}
                  >
                    <XCircle /> Cancel
                  </ActionButton>
                  <ActionButton
                    variant="primary"
                    action={postReceipt.bind(null, receipt.id)}
                    confirm={{ title: `Post ${receipt.number}?`, description: `${items.length} product${items.length === 1 ? "" : "s"} will be added to warehouse stock${countable ? " and every unit gets its own barcode" : ""}. Posted receipts can't be edited.`, confirmLabel: "Post & add stock" }}
                  >
                    <CircleCheck /> Post
                  </ActionButton>
                </>
              )}
              {canPrintLabels && batches.size > 0 && (
                <Link href={`/products/labels?batch=${[...batches.values()].map((b) => b.id).slice(0, 20).join(",")}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <Printer /> Print unit labels
                </Link>
              )}
              <PrintButton label="Print GRN" />
            </div>
          </div>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {meta.map(([label, value]) => (
              <div key={label} className="grid gap-0.5">
                <dt className="text-xs font-semibold text-subtle">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {receipt.notes && <p className="surface-muted rounded-lg p-3.5 text-sm whitespace-pre-line">{receipt.notes}</p>}
        </CardContent>
      </Card>

      <Card className="animate-in overflow-hidden">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">Quantity</TH>
              {showCost && <TH className="text-right">Buying price</TH>}
              <TH className="text-right">Selling price</TH>
              {showCost && <TH className="text-right">Line total</TH>}
              {countable && <TH>Unit barcodes</TH>}
            </TR>
          </THead>
          <TBody>
            {items.map((i) => (
              <TR key={i.id}>
                <TD>
                  <Link href={`/inventory/${i.productId}`} className="grid leading-tight hover:text-primary">
                    <span className="font-semibold">{i.name}</span>
                    <span className="font-mono text-xs text-subtle">{i.sku}</span>
                  </Link>
                </TD>
                <TD className="text-right font-semibold tabular-nums">{formatQty(i.quantity, i.unit)}</TD>
                {showCost && <TD className="text-right tabular-nums">{formatMoney(i.unitCost)}</TD>}
                <TD className="text-right tabular-nums">{i.newSellingPrice != null ? formatMoney(i.newSellingPrice) : <span className="text-subtle">—</span>}</TD>
                {showCost && <TD className="text-right font-semibold tabular-nums">{formatMoney(i.lineTotal)}</TD>}
                {countable && (
                  <TD>
                    <UnitRange batch={batches.get(i.id)} countable={tracksUnitBarcodes(i.unit)} posted={posted} canPrint={canPrintLabels} />
                  </TD>
                )}
              </TR>
            ))}
            {showCost && (
              <TR className="hover:bg-transparent">
                <TD colSpan={4} className="text-right text-sm font-bold">
                  Total
                </TD>
                <TD className="text-right text-lg font-extrabold tabular-nums">{formatMoney(receipt.totalCost)}</TD>
                {countable && <TD />}
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <PrintPortal>
        <PrintPage>
          {receipt.status === "cancelled" && <DocStamp label="Cancelled" tone="grey" />}
          {receipt.status === "draft" && <DocStamp label="Draft" tone="grey" />}
          <DocHeader title="Goods received note" number={receipt.number} status={status.label} lines={[`Received ${formatDate(receipt.receivedOn)}`]} />
          <DocPanels
            panels={[
              { title: "Supplier", lines: [receipt.supplierName, receipt.supplierReference ? `Supplier ref. ${receipt.supplierReference}` : "No supplier reference"] },
              {
                title: "Record",
                plain: true,
                lines: [
                  `Entered by ${receipt.createdByName ?? "—"} · ${formatDateTime(receipt.createdAt)}`,
                  receipt.postedAt ? `Posted by ${receipt.postedByName} · ${formatDateTime(receipt.postedAt)}` : "Not posted — stock not yet added",
                ],
              },
            ]}
          />
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th>SKU</th>
                <th className="num">Qty received</th>
                {posted && countable && <th>Unit barcode Nos.</th>}
                {showCost && <th className="num">Unit cost</th>}
                {showCost && <th className="num">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id}>
                  <td className="idx">{n + 1}</td>
                  <td className="font-semibold">{i.name}</td>
                  <td className="font-mono">{i.sku}</td>
                  <td className="num font-semibold">{formatQty(i.quantity, i.unit)}</td>
                  {posted && countable && <td className="font-mono">{batches.get(i.id) ? formatSerialRange(batches.get(i.id)!.firstSerial, batches.get(i.id)!.lastSerial) : "—"}</td>}
                  {showCost && <td className="num">{formatMoney(i.unitCost)}</td>}
                  {showCost && <td className="num">{formatMoney(i.lineTotal)}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td colSpan={2}>
                  {items.length} product{items.length === 1 ? "" : "s"}
                </td>
                <td className="num">{qtyTotal(items, (i) => i.quantity, (i) => i.unit)}</td>
                {posted && countable && <td />}
                {showCost && <td />}
                {showCost && <td className="num">{formatMoney(receipt.totalCost)}</td>}
              </tr>
            </tfoot>
          </table>
          {showCost && (
            <DocTotals rows={[{ label: "Total cost", value: formatMoney(receipt.totalCost), tone: "grand" }]}>
              <DocAmountWords amount={receipt.totalCost} />
            </DocTotals>
          )}
          {receipt.notes && <DocNote label="Notes">{receipt.notes}</DocNote>}
          <DocSignatures items={[{ label: "Received by (name & signature)", name: receipt.createdByName }, { label: "Checked / posted by", name: receipt.postedByName }]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}

function UnitRange({
  batch,
  countable,
  posted,
  canPrint,
}: {
  batch: { id: string; firstSerial: number; lastSerial: number } | undefined;
  countable: boolean;
  posted: boolean;
  canPrint: boolean;
}) {
  if (!countable) return <span className="text-xs text-subtle">Measured — none</span>;
  if (!posted) return <span className="text-xs text-subtle">Made when posted</span>;
  if (!batch) return <span className="text-xs text-subtle">None (posted before unit barcodes)</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="grid leading-tight">
        <span className="font-mono text-sm font-semibold tabular-nums">{formatSerialRange(batch.firstSerial, batch.lastSerial)}</span>
        <span className="font-mono text-[11px] text-subtle">
          {unitBarcode(batch.firstSerial)}
          {batch.lastSerial > batch.firstSerial ? ` – ${unitBarcode(batch.lastSerial)}` : ""}
        </span>
      </span>
      {canPrint && (
        <Link href={`/products/labels?batch=${batch.id}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Print these unit labels" title="Print these unit labels">
          <Printer />
        </Link>
      )}
    </span>
  );
}
