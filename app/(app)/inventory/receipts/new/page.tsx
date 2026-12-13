import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { todayIso } from "@/lib/format";
import { saveReceipt } from "../actions";
import { ReceiptForm } from "../receipt-form";

export const metadata: Metadata = { title: "Receive goods" };

export default function NewReceiptPage() {
  return (
    <>
      <Link href="/inventory/receipts" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Goods received
      </Link>
      <PageHeader title="Receive goods" description="Record a supplier delivery. Posting adds the stock to the warehouse and updates the average cost." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewReceipt />
      </Suspense>
    </>
  );
}

async function NewReceipt() {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return <AccessDenied />;
  const today = todayIso();
  return (
    <ReceiptForm
      action={saveReceipt.bind(null, null)}
      defaults={{ supplierName: "", supplierReference: "", receivedOn: today, notes: "" }}
      initialLines={[]}
      maxDate={today}
      cancelHref="/inventory/receipts"
    />
  );
}
