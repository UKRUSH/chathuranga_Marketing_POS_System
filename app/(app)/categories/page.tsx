import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { FolderOpen, FolderTree, FolderX, Package, PackageOpen, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listCategories, type CategoryRow } from "@/lib/data/products";
import { cn } from "@/lib/utils";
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
      <Suspense fallback={<CategoriesSkeleton />}>
        <Categories />
      </Suspense>
    </div>
  );
}

async function Categories() {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;
  const categories = await listCategories();
  return (
    <div className="grid gap-6">
      <CategoryStats categories={categories} />
      <CategoryManager categories={categories} canManage={can(user.role, "products.manage")} />
    </div>
  );
}

type Tone = "primary" | "success" | "warning" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  muted: "bg-foreground/6 text-subtle",
};

function CategoryStats({ categories }: { categories: CategoryRow[] }) {
  const main = categories.filter((c) => !c.parentId);
  const subs = categories.length - main.length;
  const products = categories.reduce((n, c) => n + c.activeProductCount, 0);
  const empty = categories.filter((c) => c.isActive && c.productCount === 0 && !categories.some((s) => s.parentId === c.id));
  const inactive = categories.filter((c) => !c.isActive).length;
  const biggest = main
    .map((m) => ({ name: m.name, n: m.activeProductCount + categories.filter((s) => s.parentId === m.id).reduce((t, s) => t + s.activeProductCount, 0) }))
    .sort((a, b) => b.n - a.n)[0];

  const tiles: { label: string; value: number; hint: string; icon: LucideIcon; tone: Tone }[] = [
    { label: "Main categories", value: main.length, hint: subs ? `${subs} sub-categor${subs === 1 ? "y" : "ies"} inside` : "No sub-categories yet", icon: FolderTree, tone: "primary" },
    { label: "Active products", value: products, hint: biggest?.n ? `Largest: ${biggest.name} (${biggest.n})` : "None categorised yet", icon: PackageOpen, tone: "success" },
    { label: "Empty categories", value: empty.length, hint: empty.length ? "Active but no products" : "Every category is in use", icon: FolderOpen, tone: empty.length ? "warning" : "muted" },
    { label: "Inactive", value: inactive, hint: "Not offered for new products", icon: FolderX, tone: "muted" },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="cat-tile surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-subtle">{t.label}</span>
            <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
              <t.icon className="size-4" />
            </span>
          </span>
          <span className="text-2xl font-bold tracking-tight tabular-nums">{t.value.toLocaleString("en-US")}</span>
          <span className="truncate text-xs text-subtle" title={t.hint}>
            {t.hint}
          </span>
        </div>
      ))}
    </div>
  );
}

function CategoriesSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={6} />
    </div>
  );
}
