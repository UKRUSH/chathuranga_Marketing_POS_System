import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FileSpreadsheet, FolderTree, LayoutGrid, List, Package, Plus, Printer, RotateCcw, ScanLine, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ProductImage } from "@/components/product-image";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { categoryOptions, listProducts, PRODUCT_PAGE_SIZE } from "@/lib/data/products";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Products" };

type Props = PageProps<"/products">;

export default function ProductsPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Products"
        description="Everything the business sells: codes, barcodes, prices and photos. Products are deactivated, never deleted."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <ScanBox />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <ProductResults searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HeaderActions() {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return null;
  const manage = can(user.role, "products.manage");
  return (
    <>
      <Link href="/categories" className={buttonVariants({ variant: "outline" })}>
        <FolderTree /> Categories
      </Link>
      {manage && (
        <>
          <Link href="/products/labels" className={buttonVariants({ variant: "outline" })}>
            <Printer /> Labels
          </Link>
          <Link href="/products/import" className={buttonVariants({ variant: "outline" })}>
            <FileSpreadsheet /> Import
          </Link>
          <Link href="/products/new" className={buttonVariants()}>
            <Plus /> New product
          </Link>
        </>
      )}
    </>
  );
}

/** Barcode scanners type the code and press Enter, so a plain GET form is all a scanner needs. */
function ScanBox() {
  return (
    <Form action="/products/lookup" className="surface flex items-center gap-3 rounded-xl py-1.5 pr-1.5 pl-4">
      <ScanLine className="size-5 shrink-0 text-primary" aria-hidden />
      <label htmlFor="scan-code" className="sr-only">
        Scan or type a barcode / SKU
      </label>
      <input
        id="scan-code"
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="Scan a barcode or type an exact SKU, then press Enter"
        className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle/70"
      />
      <Button type="submit" size="md">
        Find
      </Button>
    </Form>
  );
}

async function ProductResults({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const q = firstParam(sp.q);
  const category = firstParam(sp.category);
  const status = firstParam(sp.status) || "active";
  const view = firstParam(sp.view) === "table" ? "table" : "grid";
  const page = parsePage(sp.page);

  const [{ rows, total }, categories] = await Promise.all([
    listProducts({ q, categoryId: category, status, page }),
    categoryOptions(),
  ]);
  const showCost = canSeeCost(user.role);
  const filtered = Boolean(q || category || status !== "active");

  const href = (overrides: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const merged = { q, category, status: status === "active" ? "" : status, view: view === "grid" ? "" : view, page: "", ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "page" && Number(v) <= 1)) params.set(k, String(v));
    const qs = params.toString();
    return qs ? `/products?${qs}` : "/products";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/products" className="grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[1fr_14rem_10rem_auto_auto]">
        {view === "table" && <input type="hidden" name="view" value="table" />}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input name="q" type="search" defaultValue={q} placeholder="Search name, SKU or barcode…" aria-label="Search products" className="pl-11" />
        </div>
        <Select name="category" defaultValue={category} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={status} aria-label="Status">
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="all">All</option>
        </Select>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 md:flex-none">
            Filter
          </Button>
          {filtered && (
            <Link href={view === "table" ? "/products?view=table" : "/products"} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
        <div className="flex items-center gap-0.5 justify-self-start rounded-lg border border-border bg-canvas p-0.5" role="group" aria-label="View">
          <Link
            href={href({ view: "" })}
            aria-label="Grid view"
            aria-current={view === "grid" ? "true" : undefined}
            className={cn("flex size-8 items-center justify-center rounded-md text-subtle hover:text-foreground", view === "grid" && "bg-primary text-primary-foreground hover:text-primary-foreground")}
          >
            <LayoutGrid className="size-4" />
          </Link>
          <Link
            href={href({ view: "table" })}
            aria-label="Table view"
            aria-current={view === "table" ? "true" : undefined}
            className={cn("flex size-8 items-center justify-center rounded-md text-subtle hover:text-foreground", view === "table" && "bg-primary text-primary-foreground hover:text-primary-foreground")}
          >
            <List className="size-4" />
          </Link>
        </div>
      </Form>

      {rows.length === 0 ? (
        <EmptyState
          icon={Package}
          title={filtered ? "No products match these filters" : "No products yet"}
          description={
            filtered
              ? "Try a different search or clear the filters."
              : can(user.role, "products.manage")
                ? "Create categories, then add products one by one or import them from a spreadsheet."
                : "Products will appear here once they are added."
          }
        />
      ) : view === "grid" ? (
        <ul className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 sm:gap-4 sm:p-5 lg:grid-cols-4 xl:grid-cols-5">
          {rows.map((p) => (
            <li key={p.id}>
              <Link
                href={`/products/${p.id}`}
                className={cn(
                  "surface-muted group flex h-full flex-col overflow-hidden rounded-lg transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none",
                  !p.isActive && "opacity-60",
                )}
              >
                <ProductImage fileId={p.coverFileId} alt={p.name} className="aspect-square" sizes="(min-width:1280px) 18vw, (min-width:640px) 30vw, 45vw" />
                <div className="grid flex-1 content-start gap-1 p-3">
                  <p className="line-clamp-2 text-sm leading-snug font-semibold group-hover:text-primary">{p.name}</p>
                  <p className="truncate font-mono text-[11px] text-subtle">{p.sku}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold tabular-nums">{formatMoney(p.sellingPrice)}</span>
                    {!p.isActive && <Badge variant="muted">Inactive</Badge>}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH>Category</TH>
              <TH>Barcode</TH>
              <TH>Unit</TH>
              {showCost && <TH className="text-right">Cost</TH>}
              <TH className="text-right">Price</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((p) => (
              <TR key={p.id} className="relative">
                <TD>
                  <div className="flex items-center gap-3">
                    <ProductImage fileId={p.coverFileId} alt="" className="size-10 shrink-0 rounded-xl" sizes="40px" />
                    <div className="grid min-w-0 leading-tight">
                      <Link href={`/products/${p.id}`} className="truncate font-semibold after:absolute after:inset-0 hover:text-primary">
                        {p.name}
                      </Link>
                      <span className="font-mono text-xs text-subtle">{p.sku}</span>
                    </div>
                  </div>
                </TD>
                <TD className="text-subtle">{p.categoryName}</TD>
                <TD className="font-mono text-xs">{p.barcode ?? <span className="text-subtle">—</span>}</TD>
                <TD className="text-xs text-subtle">
                  {p.unit}
                  {p.packSize > 1 ? ` · ${p.packSize}/pack` : ""}
                </TD>
                {showCost && <TD className="text-right text-subtle tabular-nums">{formatMoney(p.costPrice)}</TD>}
                <TD className="text-right font-semibold tabular-nums">{formatMoney(p.sellingPrice)}</TD>
                <TD>
                  <Badge variant={p.isActive ? "success" : "muted"}>{p.isActive ? "Active" : "Inactive"}</Badge>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {total > 0 && <Pagination page={page} pageSize={PRODUCT_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
    </Card>
  );
}
