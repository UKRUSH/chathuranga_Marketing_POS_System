import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { AdjustmentForm } from "../adjustment-form";

export const metadata: Metadata = { title: "New adjustment" };

export default function NewAdjustmentPage() {
  return (
    <>
      <Link href="/inventory/adjustments" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Adjustments
      </Link>
      <PageHeader title="Adjust stock" description="For expired, lost or found stock. To correct many products after a physical count, use Stock take instead." />
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Guard />
      </Suspense>
    </>
  );
}

async function Guard() {
  const { allowed } = await authorize("inventory.manage");
  return allowed ? <AdjustmentForm /> : <AccessDenied />;
}
