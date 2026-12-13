import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { productsForLabels } from "@/lib/data/products";
import { firstParam } from "@/lib/data/search";
import { LabelDesigner } from "./label-designer";

export const metadata: Metadata = { title: "Barcode labels" };

export default function LabelsPage({ searchParams }: PageProps<"/products/labels">) {
  return (
    <div className="grid gap-6">
      <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Products
      </Link>
      <PageHeader
        title="Barcode labels"
        description="Print price and barcode stickers on A4 label sheets from any printer. Choose products, how many of each, and the sheet type."
      />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <Labels searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Labels({ searchParams }: Pick<PageProps<"/products/labels">, "searchParams">) {
  const { allowed } = await authorize("products.manage");
  if (!allowed) return <AccessDenied />;
  const ids = firstParam((await searchParams).ids).split(",").filter(Boolean);
  const initial = await productsForLabels(ids);
  return <LabelDesigner initial={initial} />;
}
