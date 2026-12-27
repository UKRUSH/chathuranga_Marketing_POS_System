import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { AdjustmentForm } from "../adjustment-form";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "New adjustment" };

export default function NewAdjustmentPage() {
  return (
    <>
      <BackLink href="/inventory/adjustments" />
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
