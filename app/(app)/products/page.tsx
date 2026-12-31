import { Suspense, type CSSProperties, type ReactNode } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import {
  ArrowDownUp,
  Boxes,
  FileSpreadsheet,
  FolderTree,
  ImageOff,
  LayoutGrid,
  List,
  Package,
  PackageX,
  Plus,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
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
import { categoryOptions, listCategories, listProducts, PRODUCT_PAGE_SIZE, PRODUCT_SORTS, productCatalogueStats, type ProductSort } from "@/lib/data/products";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ScrollNav } from "@/components/scroll-nav";
import { LiveForm } from "@/components/live-form";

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
      <Suspense fallback={<StatsSkeleton />}>
        <CatalogueStats />
      </Suspense>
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

/* ---------------- Summary tiles ---------------- */

async function CatalogueStats() {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return null;
  const s = await productCatalogueStats();
  const stock = can(user.role, "inventory.view");

  const tiles: { label: string; value: number; hint: string; icon: LucideIcon; tone: Tone; href?: string }[] = [
    { label: "Active products", value: s.active, hint: s.newThisMonth ? `${s.newThisMonth} added in the last 30 days` : "On sale now", icon: Boxes, tone: "primary", href: "/products" },
    ...(stock
      ? [
          { label: "Low stock", value: s.low, hint: "At or below alert level", icon: TriangleAlert, tone: s.low ? "warning" : "muted", href: "/products?stock=low" } as const,
          { label: "Out of stock", value: s.out, hint: "Nothing available to sell", icon: PackageX, tone: s.out ? "danger" : "muted", href: "/products?stock=out" } as const,
        ]
      : [{ label: "Inactive", value: s.inactive, hint: "Hidden from sale", icon: PackageX, tone: "muted", href: "/products?status=inactive" } as const]),
    { label: "Missing photos", value: s.noPhoto, hint: s.noPhoto ? "Active products without a photo" : "Every product has a photo", icon: ImageOff, tone: s.noPhoto ? "primary" : "success" },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <StatTile key={t.label} {...t} />
      ))}
    </div>
  );
}

type Tone = "primary" | "success" | "warning" | "danger" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
};

function StatTile({ label, value, hint, icon: Icon, tone, href }: { label: string; value: number; hint: string; icon: LucideIcon; tone: Tone; href?: string }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-subtle">{label}</span>
        <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[tone])} aria-hidden>
          <Icon className="size-4" />
        </span>
      </span>
      <span className="text-2xl font-bold tracking-tight tabular-nums">{value.toLocaleString("en-US")}</span>
      <span className="truncate text-xs text-subtle">{hint}</span>
    </>
  );
  const cls = "prod-tile surface grid gap-1.5 rounded-xl p-4";
  return href ? (
    <Link href={href} className={cn(cls, "prod-tile-link")} data-tone={tone}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-tone={tone}>
      {body}
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-[104px] rounded-xl" />
      ))}
    </div>
  );
}

/* ---------------- Scan box ---------------- */

/** Barcode scanners type the code and press Enter, so a plain GET form is all a scanner needs. */
function ScanBox() {
  return (
    <Form action="/products/lookup" className="prod-scan surface flex items-center gap-3 rounded-xl py-1.5 pr-1.5 pl-3">
      <span className="prod-scan-icon flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden>
        <ScanLine className="size-5" />
      </span>
      <label htmlFor="scan-code" className="sr-only">
        Scan or type a barcode / SKU
      </label>
      <input
        id="scan-code"
        name="code"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="Scan a barcode or type an exact SKU…"
        className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle/70 sm:text-sm"
      />
      <kbd className="hidden shrink-0 rounded-md border border-border bg-canvas px-2 py-1 font-sans text-[11px] font-semibold text-subtle sm:inline-block">Enter ↵</kbd>
      <Button type="submit" size="md">
        Find
      </Button>
    </Form>
  );
}

/* ---------------- Results ---------------- */

type StockState = "in" | "low" | "out";

function stockState(available: number, reorderLevel: number): StockState {
  if (available <= 0) return "out";
  if (reorderLevel > 0 && available <= reorderLevel) return "low";
  return "in";
}

const STOCK_LABEL: Record<StockState, string> = { in: "In stock", low: "Low stock", out: "Out of stock" };
const STOCK_FILTERS = { in: "In stock", low: "Low stock", out: "Out of stock" } as const;

const qtyFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

async function ProductResults({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("products.view");
  if (!allowed) return <AccessDenied />;

  const canStock = can(user.role, "inventory.view");
  const sp = await searchParams;
  const q = firstParam(sp.q);
  const category = firstParam(sp.category);
  const status = firstParam(sp.status) || "active";
  const stockParam = firstParam(sp.stock);
  const stock = canStock && stockParam in STOCK_FILTERS ? (stockParam as keyof typeof STOCK_FILTERS) : "";
  const sortParam = firstParam(sp.sort);
  const sort: ProductSort = sortParam in PRODUCT_SORTS && (canStock || sortParam !== "stock-asc") ? (sortParam as ProductSort) : "name";
  const view = firstParam(sp.view) === "table" ? "table" : "grid";
  const page = parsePage(sp.page);

  const [{ rows, total }, options, categories] = await Promise.all([
    listProducts({ q, categoryId: category, status, stock, sort, page }),
    categoryOptions(),
    listCategories(),
  ]);
  const showCost = canSeeCost(user.role);
  const filtered = Boolean(q || category || status !== "active" || stock);

  // Top-level categories for the quick chips, counting their sub-categories' products too.
  const chips = categories
    .filter((c) => !c.parentId && c.isActive)
    .map((c) => ({
      id: c.id,
      name: c.name,
      count: c.activeProductCount + categories.filter((sub) => sub.parentId === c.id).reduce((n, sub) => n + sub.activeProductCount, 0),
    }));
  const categoryLabel = options.find((o) => o.id === category)?.label;

  const href = (overrides: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const merged = { q, category, status: status === "active" ? "" : status, stock, sort: sort === "name" ? "" : sort, view: view === "grid" ? "" : view, page: "", ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "page" && Number(v) <= 1)) params.set(k, String(v));
    const qs = params.toString();
    return qs ? `/products?${qs}` : "/products";
  };

  const from = total === 0 ? 0 : (page - 1) * PRODUCT_PAGE_SIZE + 1;
  const to = Math.min(total, page * PRODUCT_PAGE_SIZE);
  const activeFilters: { label: string; clear: string }[] = [
    ...(q ? [{ label: `“${q}”`, clear: href({ q: "" }) }] : []),
    ...(categoryLabel ? [{ label: categoryLabel, clear: href({ category: "" }) }] : []),
    ...(status !== "active" ? [{ label: status === "inactive" ? "Inactive" : "Active + inactive", clear: href({ status: "" }) }] : []),
    ...(stock ? [{ label: STOCK_FILTERS[stock], clear: href({ stock: "" }) }] : []),
  ];

  return (
    <Card className="animate-in overflow-hidden">
      {/* Filters */}
      <LiveForm action="/products" className="prod-toolbar grid gap-3 border-b border-border p-4 sm:p-5">
        {view === "table" && <input type="hidden" name="view" value="table" />}
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input name="q" type="search" defaultValue={q} placeholder="Search name, SKU or barcode…" aria-label="Search products" className="pl-11" />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary" className="flex-1 sm:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href={view === "table" ? "/products?view=table" : "/products"} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-canvas p-0.5" role="group" aria-label="View">
              <ViewLink href={href({ view: "" })} active={view === "grid"} label="Grid view">
                <LayoutGrid className="size-4" />
              </ViewLink>
              <ViewLink href={href({ view: "table" })} active={view === "table"} label="Table view">
                <List className="size-4" />
              </ViewLink>
            </div>
          </div>
        </div>
        <div className={cn("grid grid-cols-2 gap-3", canStock ? "md:grid-cols-4" : "md:grid-cols-3")}>
          <Select name="category" defaultValue={category} aria-label="Category">
            <option value="">All categories</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select name="status" defaultValue={status} aria-label="Status">
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">Active + inactive</option>
          </Select>
          {canStock && (
            <Select name="stock" defaultValue={stock} aria-label="Stock">
              <option value="">Any stock level</option>
              {Object.entries(STOCK_FILTERS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          )}
          <Select name="sort" defaultValue={sort} aria-label="Sort by">
            {Object.entries(PRODUCT_SORTS)
              .filter(([k]) => canStock || k !== "stock-asc")
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </Select>
        </div>
      </LiveForm>

      {/* Category quick chips */}
      {chips.length > 0 && (
        <ScrollNav current={category} aria-label="Categories" className="prod-chips flex gap-1.5 overflow-x-auto border-b border-border bg-[var(--surface-muted-bg)] px-4 py-2.5 sm:px-5">
          <CategoryChip href={href({ category: "" })} active={!category} label="All" />
          {chips.map((c) => (
            <CategoryChip key={c.id} href={href({ category: c.id })} active={category === c.id} label={c.name} count={c.count} />
          ))}
        </ScrollNav>
      )}

      {/* Result summary */}
      {total > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
          <span>
            Showing <strong className="font-semibold text-foreground tabular-nums">{from}</strong>–<strong className="font-semibold text-foreground tabular-nums">{to}</strong> of{" "}
            <strong className="font-semibold text-foreground tabular-nums">{total.toLocaleString("en-US")}</strong> products
          </span>
          <span className="inline-flex items-center gap-1 text-xs">
            <ArrowDownUp className="size-3.5" aria-hidden />
            {PRODUCT_SORTS[sort]}
          </span>
          {activeFilters.map((f) => (
            <Link key={f.label} href={f.clear} className="prod-filter-pill" title="Remove filter">
              {f.label}
              <X className="size-3" aria-hidden />
              <span className="sr-only">Remove filter</span>
            </Link>
          ))}
        </div>
      )}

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
          action={
            filtered ? (
              <Link href="/products" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <RotateCcw /> Clear filters
              </Link>
            ) : can(user.role, "products.manage") ? (
              <Link href="/products/new" className={buttonVariants({ size: "sm" })}>
                <Plus /> New product
              </Link>
            ) : undefined
          }
        />
      ) : view === "grid" ? (
        <ul className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 sm:gap-4 sm:p-5 lg:grid-cols-4 xl:grid-cols-5">
          {rows.map((p, i) => {
            const state = stockState(p.available, p.reorderLevel);
            return (
              <li key={p.id} className="prod-item" style={{ "--i": i } as CSSProperties}>
                <Link href={`/products/${p.id}`} className={cn("prod-card group", !p.isActive && "is-inactive")}>
                  <div className="prod-media relative">
                    <ProductImage fileId={p.coverFileId} alt={p.name} className="aspect-square" sizes="(min-width:1280px) 18vw, (min-width:640px) 30vw, 45vw" />
                    <span className="prod-cat">{p.categoryName}</span>
                    {!p.isActive && <span className="prod-inactive">Inactive</span>}
                    {canStock && p.isActive && (
                      <span className="prod-stock" data-state={state}>
                        <span className="prod-stock-dot" aria-hidden />
                        {state === "out" ? STOCK_LABEL.out : `${qtyFmt.format(p.available)} ${p.unit}`}
                        {state === "low" && <span className="sr-only"> ({STOCK_LABEL.low})</span>}
                      </span>
                    )}
                  </div>
                  <div className="grid flex-1 content-start gap-1 p-3">
                    <p className="line-clamp-2 text-sm leading-snug font-semibold transition-colors group-hover:text-primary">{p.name}</p>
                    <p className="truncate font-mono text-[11px] text-subtle">{p.sku}</p>
                    <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                      <span className="grid leading-tight">
                        <span className="text-[15px] font-bold tabular-nums">{formatMoney(p.sellingPrice)}</span>
                        <span className="text-[11px] text-subtle">
                          per {p.unit}
                          {p.packSize > 1 ? ` · ${p.packSize}/pack` : ""}
                        </span>
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="pt-3">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH>Category</TH>
                <TH>Barcode</TH>
                <TH>Unit</TH>
                {canStock && <TH className="text-right">Available</TH>}
                {showCost && <TH className="text-right">Cost</TH>}
                <TH className="text-right">Price</TH>
                {showCost && <TH className="text-right">Margin</TH>}
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((p) => {
                const state = stockState(p.available, p.reorderLevel);
                const margin = p.sellingPrice > 0 ? ((p.sellingPrice - p.costPrice) / p.sellingPrice) * 100 : null;
                return (
                  <TR key={p.id} className={cn("prod-row relative", !p.isActive && "opacity-65")}>
                    <TD>
                      <div className="flex items-center gap-3">
                        <ProductImage fileId={p.coverFileId} alt="" className="size-11 shrink-0 rounded-lg ring-1 ring-border" sizes="44px" />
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
                    {canStock && (
                      <TD className="text-right">
                        <span className="prod-qty" data-state={state} title={STOCK_LABEL[state]}>
                          <span className="prod-stock-dot" aria-hidden />
                          <span className="tabular-nums">{qtyFmt.format(p.available)}</span>
                          <span className="sr-only"> ({STOCK_LABEL[state]})</span>
                        </span>
                      </TD>
                    )}
                    {showCost && <TD className="text-right text-subtle tabular-nums">{formatMoney(p.costPrice)}</TD>}
                    <TD className="text-right font-semibold tabular-nums">{formatMoney(p.sellingPrice)}</TD>
                    {showCost && (
                      <TD className={cn("text-right text-xs font-semibold tabular-nums", margin == null ? "text-subtle" : margin < 0 ? "text-destructive" : margin < 10 ? "text-[color-mix(in_oklch,var(--chart-3)_50%,var(--foreground))]" : "text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]")}>
                        {margin == null ? "—" : `${margin.toFixed(1)}%`}
                      </TD>
                    )}
                    <TD>
                      <Badge variant={p.isActive ? "success" : "muted"}>{p.isActive ? "Active" : "Inactive"}</Badge>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}

      {total > 0 && <Pagination page={page} pageSize={PRODUCT_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
    </Card>
  );
}

function ViewLink({ href, active, label, children }: { href: string; active: boolean; label: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex size-8 items-center justify-center rounded-md text-subtle transition-colors hover:text-foreground",
        active && "bg-primary text-primary-foreground shadow-sm hover:text-primary-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function CategoryChip({ href, active, label, count }: { href: string; active: boolean; label: string; count?: number }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className="prod-chip" data-active={active ? "" : undefined}>
      {label}
      {count != null && <span className="prod-chip-count">{count}</span>}
    </Link>
  );
}
