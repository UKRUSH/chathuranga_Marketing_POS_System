import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, Pencil, XCircle } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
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
import { firstParam } from "@/lib/data/search";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { DOCUMENT_STATUS } from "@/lib/inventory-labels";
import { formatQty } from "@/lib/products";
import { cancelReceipt, postReceipt } from "../actions";

export const metadata: Metadata = { title: "Goods received note" };

type Props = PageProps<"/inventory/receipts/[id]">;

export default function ReceiptPage({ params, searchParams }: Props) {
  return (
    <>
      <Link href="/inventory/receipts" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Goods received
      </Link>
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
  const manage = can(user.role, "inventory.manage");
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
      {firstParam(sp.posted) && <Alert variant="success" title="Stock added">{receipt.number} is posted. The warehouse stock and average costs are updated.</Alert>}
      {firstParam(sp.saved) && <Alert variant="info" title="Draft saved">Stock is not changed until you post this receipt.</Alert>}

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
                    confirm={{ title: `Post ${receipt.number}?`, description: `${items.length} product${items.length === 1 ? "" : "s"} will be added to warehouse stock. Posted receipts can't be edited.`, confirmLabel: "Post & add stock" }}
                  >
                    <CircleCheck /> Post
                  </ActionButton>
                </>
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
          {receipt.notes && <p className="glass-subtle rounded-2xl p-3.5 text-sm whitespace-pre-line">{receipt.notes}</p>}
        </CardContent>
      </Card>

      <Card className="animate-in overflow-hidden">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">Quantity</TH>
              {showCost && <TH className="text-right">Unit cost</TH>}
              {showCost && <TH className="text-right">Line total</TH>}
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
                {showCost && <TD className="text-right font-semibold tabular-nums">{formatMoney(i.lineTotal)}</TD>}
              </TR>
            ))}
            {showCost && (
              <TR className="hover:bg-transparent">
                <TD colSpan={3} className="text-right text-sm font-bold">
                  Total
                </TD>
                <TD className="text-right text-lg font-extrabold tabular-nums">{formatMoney(receipt.totalCost)}</TD>
              </TR>
            )}
          </TBody>
        </Table>
      </Card>

      <PrintPortal>
        <PrintPage>
          <div className="mb-6 flex items-start justify-between border-b-2 border-black pb-3">
            <div>
              <p className="text-[14pt] font-bold">Chathuranga Marketing Service</p>
              <p>Goods Received Note</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[14pt] font-bold">{receipt.number}</p>
              <p>{status.label}</p>
            </div>
          </div>
          <table className="mb-6 w-full">
            <tbody>
              {meta.map(([label, value]) => (
                <tr key={label}>
                  <td className="w-44 py-0.5 font-semibold">{label}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-y border-black text-left">
                <th className="py-1.5">#</th>
                <th>Product</th>
                <th>SKU</th>
                <th className="text-right">Qty</th>
                {showCost && <th className="text-right">Unit cost</th>}
                {showCost && <th className="text-right">Total</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id} className="border-b border-black/20">
                  <td className="py-1">{n + 1}</td>
                  <td>{i.name}</td>
                  <td className="font-mono">{i.sku}</td>
                  <td className="text-right">{formatQty(i.quantity, i.unit)}</td>
                  {showCost && <td className="text-right">{formatMoney(i.unitCost)}</td>}
                  {showCost && <td className="text-right">{formatMoney(i.lineTotal)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {showCost && <p className="mt-3 text-right text-[12pt] font-bold">Total {formatMoney(receipt.totalCost)}</p>}
          {receipt.notes && <p className="mt-4">Notes: {receipt.notes}</p>}
          <div className="mt-16 grid grid-cols-2 gap-16">
            <p className="border-t border-black pt-1">Received by (name &amp; signature)</p>
            <p className="border-t border-black pt-1">Checked by (name &amp; signature)</p>
          </div>
        </PrintPage>
      </PrintPortal>
    </>
  );
}
