import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, PackageX, Plus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { findProductByCode } from "@/lib/data/products";
import { firstParam } from "@/lib/data/search";

export const metadata: Metadata = { title: "Find product" };

export default function LookupPage({ searchParams }: PageProps<"/products/lookup">) {
  return (
    <div className="mx-auto grid w-full max-w-xl gap-6">
      <Link href="/products" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Products
      </Link>
      <Suspense fallback={<CardSkeleton />}>
        <Lookup searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Lookup({ searchParams }: Pick<PageProps<"/products/lookup">, "searchParams">) {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;

  const code = firstParam((await searchParams).code);
  if (!code) redirect("/products");

  const matches = await findProductByCode(code);
  if (matches.length === 1) redirect(`/products/${matches[0].id}`);

  return (
    <Card className="animate-in">
      {matches.length === 0 ? (
        <EmptyState
          icon={PackageX}
          title={`Nothing found for “${code}”`}
          description="No product has this barcode or SKU."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href={`/products?q=${encodeURIComponent(code)}`} className={buttonVariants({ variant: "outline" })}>
                Search instead
              </Link>
              {can(user.role, "products.manage") && (
                <Link href={`/products/new?barcode=${encodeURIComponent(code)}`} className={buttonVariants()}>
                  <Plus /> Add as new product
                </Link>
              )}
            </div>
          }
        />
      ) : (
        <div className="grid gap-2 p-6">
          <p className="font-semibold">Several products match “{code}”:</p>
          {matches.map((m) => (
            <Link key={m.id} href={`/products/${m.id}`} className="surface-muted rounded-xl px-4 py-3 text-sm font-medium hover:text-primary">
              {m.name}
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}
