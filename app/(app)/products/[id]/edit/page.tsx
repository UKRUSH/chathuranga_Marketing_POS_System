import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { categoryOptions, getProduct } from "@/lib/data/products";
import { moneyInput } from "@/lib/format";
import { updateProduct } from "../../actions";
import { ProductForm } from "../../product-form";

export const metadata: Metadata = { title: "Edit product" };

type Props = PageProps<"/products/[id]/edit">;

export default function EditProductPage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Suspense fallback={<Skeleton className="h-8 w-40 rounded-full" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditProduct params={params} />
      </Suspense>
    </div>
  );
}

async function BackLink({ params }: Pick<Props, "params">) {
  const { id } = await params;
  return (
    <Link href={`/products/${id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
      <ArrowLeft /> Back to product
    </Link>
  );
}

async function EditProduct({ params }: Pick<Props, "params">) {
  const { allowed } = await authorize("products.manage");
  if (!allowed) return <AccessDenied />;

  const { id } = await params;
  const data = await getProduct(id);
  if (!data) notFound();
  const { product } = data;
  const categories = await categoryOptions(product.categoryId);

  return (
    <>
      <PageHeader title={`Edit ${product.name}`} description={`SKU ${product.sku}`} />
      <ProductForm
        isEdit
        action={updateProduct.bind(null, product.id)}
        categories={categories}
        submitLabel="Save changes"
        cancelHref={`/products/${product.id}`}
        defaults={{
          name: product.name,
          sku: product.sku,
          barcode: product.barcode ?? "",
          categoryId: product.categoryId,
          unit: product.unit,
          packSize: String(product.packSize),
          costPrice: moneyInput(product.costPrice),
          sellingPrice: moneyInput(product.sellingPrice),
          minSellingPrice: moneyInput(product.minSellingPrice),
          taxable: product.taxable,
          reorderLevel: String(product.reorderLevel),
          description: product.description ?? "",
        }}
      />
    </>
  );
}
