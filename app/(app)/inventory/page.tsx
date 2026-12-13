import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { AlertTriangle, ClipboardCheck, PackageCheck, PackageX, Plus, RotateCcw, Search, ShieldAlert, Truck, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { inventorySummary, listStock, STOCK_PAGE_SIZE } from "@/lib/data/inventory";
import { categoryOptions } from "@/lib/data/products";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatMoney, formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inventory" };

type Props = PageProps<"/inventory">;

export default function InventoryPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Warehouse stock"
        description="Live stock in the main warehouse. Every change comes from a goods received note, an approved adjustment or a damage record — nothing is edited silently."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-full" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
        }
      >
        <Summary />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <StockTable searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function HeaderActions() {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed || !can(user.role, "inventory.manage")) return null;
  return (
    <>
      <Link href="/inventory/adjustments/new" className={buttonVariants({ variant: "outline" })}>
        <ClipboardCheck /> Adjust stock
      </Link>
      <Link href="/inventory/receipts/new" className={buttonVariants()}>
        <Truck /> Receive goods
      </Link>
    </>
  );
}

async function Summary() {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return null;
  const s = await inventorySummary();
  const tiles = [
    { label: "In stock", value: `${s.inStock} / ${s.products}`, hint: "active products", icon: PackageCheck, tone: "text-success bg-success/14", href: "/inventory?stock=in" },
    { label: "Low stock", value: s.low, hint: "at or below alert level", icon: AlertTriangle, tone: s.low ? "text-[color-mix(in_oklch,var(--chart-3)_50%,var(--foreground))] bg-warning/20" : "text-subtle bg-foreground/6", href: "/inventory?stock=low" },
    { label: "Out of stock", value: s.out, hint: "nothing available", icon: PackageX, tone: s.out ? "text-destructive bg-destructive/12" : "text-subtle bg-foreground/6", href: "/inventory?stock=out" },
    { label: "Awaiting approval", value: s.pendingAdjustments, hint: `adjustments${s.draftReceipts ? ` · ${s.draftReceipts} draft GRN` : ""}`, icon: ShieldAlert, tone: s.pendingAdjustments ? "text-primary bg-primary/12" : "text-subtle bg-foreground/6", href: "/inventory/adjustments?status=pending" },
    ...(canSeeCost(user.role)
      ? [{ label: "Stock value", value: formatMoney(s.value), hint: "at average cost", icon: Wallet, tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14", href: "/inventory" }]
      : []),
  ];
  return (
    <div className={cn("grid grid-cols-2 gap-4", tiles.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
      {tiles.map(({ label, value, hint, icon: Icon, tone, href }) => (
        <Link key={label} href={href} className="group">
          <Card className="animate-in h-full transition-transform group-hover:-translate-y-0.5">
            <CardContent className="grid gap-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold tracking-wide text-subtle uppercase">{label}</p>
                <span className={cn("flex size-8 items-center justify-center rounded-xl", tone)}>
                  <Icon className="size-4" aria-hidden />
                </span>
              </div>
              <p className="truncate text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">{value}</p>
              <p className="truncate text-xs text-subtle">{hint}</p>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}

function StockBadge({ available, reorderLevel }: { available: number; reorderLevel: number }) {
  if (available <= 0) return <Badge variant="destructive">Out of stock</Badge>;
  if (reorderLevel > 0 && available <= reorderLevel) return <Badge variant="warning">Low</Badge>;
  return <Badge variant="success">In stock</Badge>;
}

async function StockTable({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const q = firstParam(sp.q);
  const category = firstParam(sp.category);
  const stock = firstParam(sp.stock);
  const page = parsePage(sp.page);
  const [{ rows, total }, categories] = await Promise.all([listStock({ q, categoryId: category, stock, page }), categoryOptions()]);
  const showCost = canSeeCost(user.role);
  const filtered = Boolean(q || category || stock);
  const now = requestTime();

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (category) params.set("category", category);
    if (stock) params.set("stock", stock);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/inventory?${qs}` : "/inventory";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/inventory" className="grid gap-3 border-b border-glass-border p-4 sm:p-5 md:grid-cols-[1fr_14rem_11rem_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input name="q" type="search" defaultValue={q} placeholder="Search name, SKU or barcode…" aria-label="Search stock" className="pl-11" />
        </div>
        <Select name="category" defaultValue={category} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select name="stock" defaultValue={stock} aria-label="Stock status">
          <option value="">Any stock level</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
          <option value="damaged">Has damaged</option>
        </Select>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 md:flex-none">
            Filter
          </Button>
          {filtered && (
            <Link href="/inventory" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>

      {rows.length === 0 ? (
        <EmptyState
          icon={PackageX}
          title={filtered ? "No products match these filters" : "No active products"}
          description={filtered ? "Try a different filter." : "Add products first, then receive stock or enter the opening stock with a stock take."}
          action={
            !filtered && can(user.role, "inventory.manage") ? (
              <Link href="/inventory/stock-take" className={buttonVariants({ variant: "outline" })}>
                <Plus /> Enter opening stock
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">On hand</TH>
              <TH className="text-right">Reserved</TH>
              <TH className="text-right">Available</TH>
              <TH className="text-right">Damaged</TH>
              {showCost && <TH className="text-right">Value</TH>}
              <TH>Status</TH>
              <TH>Last movement</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const availableQty = roundQty(r.onHand - r.reserved);
              return (
                <TR key={r.id} className="relative">
                  <TD>
                    <div className="grid leading-tight">
                      <Link href={`/inventory/${r.id}`} className="font-semibold after:absolute after:inset-0 hover:text-primary">
                        {r.name}
                      </Link>
                      <span className="text-xs text-subtle">
                        <span className="font-mono">{r.sku}</span> · {r.categoryName}
                        {r.reorderLevel > 0 ? ` · alert at ${formatQty(r.reorderLevel)}` : ""}
                      </span>
                    </div>
                  </TD>
                  <TD className="text-right tabular-nums">{formatQty(r.onHand, r.unit)}</TD>
                  <TD className="text-right text-subtle tabular-nums">{r.reserved ? formatQty(r.reserved) : "—"}</TD>
                  <TD className="text-right font-bold tabular-nums">{formatQty(availableQty)}</TD>
                  <TD className={cn("text-right tabular-nums", r.damaged ? "text-destructive" : "text-subtle")}>{r.damaged ? formatQty(r.damaged) : "—"}</TD>
                  {showCost && <TD className="text-right text-subtle tabular-nums">{formatMoney(r.onHand * r.avgCost)}</TD>}
                  <TD>
                    <StockBadge available={availableQty} reorderLevel={r.reorderLevel} />
                  </TD>
                  <TD className="text-xs whitespace-nowrap text-subtle">{r.lastMovementAt ? formatRelative(r.lastMovementAt, now) : "Never"}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={STOCK_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
    </Card>
  );
}
