import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { ImportWizard } from "./import-wizard";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Import products" };

export default function ImportPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <BackLink href="/products" />
      <PageHeader
        title="Import products"
        description="Add many products at once from a spreadsheet — ideal for the first setup. Every row is checked before anything is saved."
      />
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Guard />
      </Suspense>
    </div>
  );
}

async function Guard() {
  const { allowed } = await authorize("products.manage");
  if (!allowed) return <AccessDenied />;
  return <ImportWizard />;
}
