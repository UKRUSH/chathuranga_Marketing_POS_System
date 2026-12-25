import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { pickerProductsByIds } from "@/lib/data/inventory";
import { firstParam } from "@/lib/data/search";
import { todayIso } from "@/lib/format";
import { saveReceipt } from "../actions";
import { ReceiptForm } from "../receipt-form";

export const metadata: Metadata = { title: "Receive goods" };

export default function NewReceiptPage({ searchParams }: PageProps<"/inventory/receipts/new">) {
  return (
    <>
      <Link href="/inventory/receipts" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Goods received
      </Link>
      <PageHeader
        title="Receive goods"
        description="Record a supplier delivery or restock. Posting adds the stock to the warehouse, updates the average cost and gives every unit its own barcode."
      />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewReceipt searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewReceipt({ searchParams }: Pick<PageProps<"/inventory/receipts/new">, "searchParams">) {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return <AccessDenied />;
  const today = todayIso();
  // "Restock" on a product page opens this form with that product already on it.
  const productIds = firstParam((await searchParams).product).split(",").filter(Boolean).slice(0, 20);
  const products = await pickerProductsByIds(productIds);
  return (
    <ReceiptForm
      action={saveReceipt.bind(null, null)}
      defaults={{ supplierName: "", supplierReference: "", receivedOn: today, notes: "" }}
      initialLines={products.map((product) => ({ product, quantity: "", unitCost: product.costPrice.toFixed(2) }))}
      maxDate={today}
      cancelHref="/inventory/receipts"
    />
  );
}
