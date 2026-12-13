import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Import products" };

export default function ImportPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Products
      </Link>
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
