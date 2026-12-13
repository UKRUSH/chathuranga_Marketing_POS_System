import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Package } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listCategories } from "@/lib/data/products";
import { CategoryManager } from "./category-manager";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage() {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Products"
        title="Categories"
        description="Group products for searching, ordering and reports. Categories are deactivated, never deleted."
        actions={
          <Link href="/products" className={buttonVariants({ variant: "outline" })}>
            <Package /> Products
          </Link>
        }
      />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Categories />
      </Suspense>
    </div>
  );
}

async function Categories() {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;
  const categories = await listCategories();
  return <CategoryManager categories={categories} canManage={can(user.role, "products.manage")} />;
}
