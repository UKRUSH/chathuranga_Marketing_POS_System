import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FolderPlus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { categoryOptions } from "@/lib/data/products";
import { firstParam } from "@/lib/data/search";
import { createProduct } from "../actions";
import { EMPTY_PRODUCT } from "../form-values";
import { ProductForm } from "../product-form";

export const metadata: Metadata = { title: "New product" };

export default function NewProductPage({ searchParams }: PageProps<"/products/new">) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Products
      </Link>
      <PageHeader title="New product" description="You can add photos after saving. Opening stock gets its unit barcodes automatically." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewProduct searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewProduct({ searchParams }: Pick<PageProps<"/products/new">, "searchParams">) {
  const { user, allowed } = await authorize("products.manage");
  if (!allowed) return <AccessDenied />;

  const [categories, sp] = await Promise.all([categoryOptions(), searchParams]);
  if (categories.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={FolderPlus}
          title="Create a category first"
          description="Every product belongs to a category, e.g. Beverages, Snacks, Household."
          action={
            <Link href="/categories" className={buttonVariants()}>
              Go to categories
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <ProductForm
      action={createProduct}
      categories={categories}
      submitLabel="Save product"
      cancelHref="/products"
      canReceiveStock={can(user.role, "inventory.manage")}
      defaults={{ ...EMPTY_PRODUCT, barcode: firstParam(sp.barcode) }}
    />
  );
}
