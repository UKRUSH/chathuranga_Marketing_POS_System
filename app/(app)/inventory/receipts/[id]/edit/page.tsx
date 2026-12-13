import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getReceipt } from "@/lib/data/inventory";
import { todayIso } from "@/lib/format";
import { saveReceipt } from "../../actions";
import { ReceiptForm } from "../../receipt-form";

export const metadata: Metadata = { title: "Edit draft receipt" };

type Props = PageProps<"/inventory/receipts/[id]/edit">;

export default function EditReceiptPage({ params }: Props) {
  return (
    <>
      <Link href="/inventory/receipts" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Goods received
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditReceipt params={params} />
      </Suspense>
    </>
  );
}

async function EditReceipt({ params }: Pick<Props, "params">) {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getReceipt(id);
  if (!data) notFound();
  if (data.receipt.status !== "draft") redirect(`/inventory/receipts/${id}`);
  const { receipt, items } = data;

  return (
    <>
      <PageHeader title={`Edit ${receipt.number}`} description="Drafts don't change stock until they are posted." />
      <ReceiptForm
        action={saveReceipt.bind(null, receipt.id)}
        defaults={{
          supplierName: receipt.supplierName,
          supplierReference: receipt.supplierReference ?? "",
          receivedOn: receipt.receivedOn,
          notes: receipt.notes ?? "",
        }}
        initialLines={items.map((i) => ({
          product: {
            id: i.productId,
            name: i.name,
            sku: i.sku,
            barcode: i.barcode,
            unit: i.unit,
            onHand: i.onHand,
            reserved: i.reserved,
            damaged: i.damaged,
            costPrice: i.costPrice,
          },
          quantity: String(i.quantity),
          unitCost: i.unitCost.toFixed(2),
        }))}
        maxDate={todayIso()}
        cancelHref={`/inventory/receipts/${receipt.id}`}
      />
    </>
  );
}
