import { cache, Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import { DateControls, InventoryFilters, StockControls } from "./live-filters";
import Link from "next/link";
import {
  AlertTriangle,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  Clock,
  PackageCheck,
  PackageX,
  Plus,
  RotateCcw,
  ShieldAlert,
  Truck,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ProductImage } from "@/components/product-image";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { backorderLines, backorderProducts, backorderTotals, inventorySummary, listStock, STOCK_PAGE_SIZE } from "@/lib/data/inventory";
import { PrintButton } from "@/components/print-portal";
import { BackordersPrint } from "./backorders-print";
import { categoryOptions } from "@/lib/data/products";
import { firstParam, parsePage } from "@/lib/data/search";
import { isIsoDate } from "@/lib/route-labels";
import { todayIso, formatDate, formatMoney, formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inventory" };

type Props = PageProps<"/inventory">;

/** The summary feeds both the tiles and the filter chip counts: query it once per request. */
const getSummary = cache((from: string, to: string) => inventorySummary({ from, to }));

function dateRange(sp: Awaited<Props["searchParams"]>) {
  const start = firstParam(sp.from);
  const end = firstParam(sp.to);
  const from = isIsoDate(start) ? start : "";
  const to = isIsoDate(end) ? end : "";
  return from && to && from > to ? { from: to, to: from } : { from, to };
}

function stockLink(stock: string, dates: ReturnType<typeof dateRange>) {
  const params = new URLSearchParams({ stock });
  if (dates.from) params.set("from", dates.from);
  if (dates.to) params.set("to", dates.to);
  return "/inventory?" + params.toString();
}

const STOCK_FILTERS = {
  backorder: "Orders waiting",
  in: "In stock",
  low: "Low stock",
  out: "Out of stock",
  damaged: "Has damaged",
} as const;
type StockFilter = keyof typeof STOCK_FILTERS;

export default function InventoryPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Warehouse stock"
        description="Live stock in the main warehouse. Every change comes from a goods received note, an approved adjustment or a damage record — nothing is edited silently."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense fallback={<SummarySkeleton />}>
        <InventoryContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function InventoryContent({ searchParams }: Pick<Props, "searchParams">) {
  const { allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const stock = firstParam(sp.stock);
  const initial = {
    ...dateRange(sp),
    q: (Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "",
    category: firstParam(sp.category),
    stock: Object.hasOwn(STOCK_FILTERS, stock) ? stock : "",
  };
  return (
    <InventoryFilters initial={initial}>
      <DateControls today={todayIso()} />
      <Suspense fallback={<SummarySkeleton />}>
        <Summary searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <Backorders searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <StockTable searchParams={searchParams} />
      </Suspense>
    </InventoryFilters>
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

/* ---------------- Summary: tiles + stock health bar ---------------- */

type Tone = "primary" | "success" | "warning" | "danger" | "teal" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  teal: "bg-[var(--chart-2)]/14 text-[color-mix(in_oklch,var(--chart-2)_75%,var(--foreground))]",
  muted: "bg-foreground/6 text-subtle",
};

async function Summary({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return null;
  const dates = dateRange(await searchParams);
  const s = await getSummary(dates.from, dates.to);
  const healthy = Math.max(0, s.inStock - s.low);
  const pct = (n: number) => (s.products ? Math.round((n / s.products) * 1000) / 10 : 0);

  const tiles: { label: string; value: string | number; hint: string; icon: LucideIcon; tone: Tone; href?: string }[] = [
    { label: "In stock", value: `${s.inStock} / ${s.products}`, hint: `${pct(s.inStock)}% of active products`, icon: PackageCheck, tone: "success", href: stockLink("in", dates) },
    { label: "Low stock", value: s.low, hint: "At or below alert level", icon: AlertTriangle, tone: s.low ? "warning" : "muted", href: stockLink("low", dates) },
    { label: "Out of stock", value: s.out, hint: "Nothing available to sell", icon: PackageX, tone: s.out ? "danger" : "muted", href: stockLink("out", dates) },
    {
      label: "Awaiting approval",
      value: s.pendingAdjustments,
      hint: `Adjustments${s.draftReceipts ? ` · ${s.draftReceipts} draft GRN` : ""}`,
      icon: ShieldAlert,
      tone: s.pendingAdjustments ? "primary" : "muted",
      href: "/inventory/adjustments?status=pending",
    },
    ...(canSeeCost(user.role) ? [{ label: "Stock value", value: formatMoney(s.value), hint: "On hand at average cost", icon: Wallet, tone: "teal" as const }] : []),
  ];

  const segments = [
    { key: "healthy", label: "Healthy", n: healthy, href: stockLink("in", dates) },
    { key: "low", label: "Low", n: s.low, href: stockLink("low", dates) },
    { key: "out", label: "Out", n: s.out, href: stockLink("out", dates) },
  ];

  return (
    <div className="grid gap-4">
      <div className={cn("grid grid-cols-2 gap-3", tiles.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {tiles.map((t, i) => {
          // An odd last tile fills the row on the two-column (phone) layout.
          const span = tiles.length % 2 === 1 && i === tiles.length - 1 ? "col-span-2 lg:col-span-1" : "";
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-subtle">{t.label}</span>
                <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                  <t.icon className="size-4" />
                </span>
              </span>
              <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
              <span className="truncate text-xs text-subtle">{t.hint}</span>
            </>
          );
          return t.href ? (
            <Link key={t.label} href={t.href} className={cn("inv-tile inv-tile-link surface grid gap-1.5 rounded-xl p-4", span)} data-tone={t.tone}>
              {body}
            </Link>
          ) : (
            <div key={t.label} className={cn("inv-tile surface grid gap-1.5 rounded-xl p-4", span)} data-tone={t.tone}>
              {body}
            </div>
          );
        })}
      </div>

      {s.products > 0 && (
        <section aria-label="Stock health" className="surface grid gap-3 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">Stock health</h2>
            <p className="text-xs text-subtle">
              {s.products} active products{s.damagedProducts ? ` · ${s.damagedProducts} with damaged stock` : ""}
            </p>
          </div>
          <div className="inv-health" role="img" aria-label={segments.map((g) => `${g.label}: ${g.n}`).join(", ")}>
            {segments.map((g) =>
              g.n ? <span key={g.key} className="inv-health-seg" data-kind={g.key} style={{ flexGrow: g.n } as CSSProperties} title={`${g.label}: ${g.n}`} /> : null,
            )}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            {segments.map((g) => (
              <li key={g.key}>
                <Link href={g.href} className="inv-legend inline-flex items-center gap-1.5 text-subtle hover:text-foreground" data-kind={g.key}>
                  <span className="inv-legend-dot" aria-hidden />
                  {g.label}
                  <strong className="font-semibold text-foreground tabular-nums">{g.n}</strong>
                  <span className="tabular-nums">({pct(g.n)}%)</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function SummarySkeleton() {
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-28 rounded-xl" />
    </div>
  );
}

/* ---------------- Orders waiting for stock (backorders) ---------------- */

/**
 * Orders may be confirmed with too little stock. What they still need is listed here, most
 * urgent first; it is reserved for them automatically (oldest order first) when stock arrives.
 */
async function Backorders({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return null;
  const dates = dateRange(await searchParams);
  const [all, totals] = await Promise.all([backorderProducts(500, dates), backorderTotals(dates)]);
  if (!all.length) return null;
  const rows = all.slice(0, 8);
  const lines = await backorderLines(1000, dates);
  const manage = can(user.role, "inventory.manage");
  const canReport = can(user.role, "reports.view");
  return (
    <section aria-labelledby="backorders-title" className="animate-in surface overflow-hidden rounded-xl border border-warning/50">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-warning/10 px-4 py-3.5 sm:px-5">
        <div className="flex items-start gap-3">
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", TONE_ICON.warning)} aria-hidden>
            <ClipboardList className="size-4.5" />
          </span>
          <div className="grid gap-0.5">
            <h2 id="backorders-title" className="text-sm font-bold">
              Orders waiting for stock
            </h2>
            <p className="text-xs text-subtle">
              <strong className="text-foreground tabular-nums">{totals.orders}</strong> confirmed order{totals.orders === 1 ? "" : "s"} need{totals.orders === 1 ? "s" : ""} more of{" "}
              <strong className="text-foreground tabular-nums">{totals.products}</strong> product{totals.products === 1 ? "" : "s"}. Receiving stock fills them automatically, oldest order first.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintButton label="Print (A4)" />
          {totals.products > rows.length && (
            <Link href={stockLink("backorder", dates)} className={buttonVariants({ variant: "outline", size: "sm" })}>
              All {totals.products}
            </Link>
          )}
          {canReport && (
            <Link href="/reports/backorders" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <FileBarChart2 /> Report
            </Link>
          )}
        </div>
      </div>
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            <TH>Product</TH>
            <TH className="text-right">Still to fill</TH>
            <TH className="text-right">Free now</TH>
            <TH className="text-right">Orders</TH>
            <TH>Waiting since</TH>
            {manage && (
              <TH className="text-right">
                <span className="sr-only">Actions</span>
              </TH>
            )}
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.productId}>
              <TD>
                <Link href={`/inventory/${r.productId}`} className="grid min-w-44 leading-tight hover:text-primary">
                  <span className="font-semibold">{r.name}</span>
                  <span className="font-mono text-xs text-subtle">{r.sku}</span>
                </Link>
              </TD>
              <TD className="text-right">
                <span className="text-base font-extrabold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))] tabular-nums">{formatQty(r.toFill, r.unit)}</span>
              </TD>
              <TD className="text-right text-subtle tabular-nums">{formatQty(Math.max(0, roundQty(r.onHand - r.reserved)), r.unit)}</TD>
              <TD className="text-right tabular-nums">{r.orders}</TD>
              <TD className="text-xs whitespace-nowrap text-subtle">
                {formatDate(r.oldest)}
                <span className="block">first delivery {formatDate(r.earliestDelivery)}</span>
              </TD>
              {manage && (
                <TD className="text-right">
                  <Link href={`/inventory/receipts/new?product=${r.productId}`} className={buttonVariants({ size: "sm" })}>
                    <Truck /> Receive
                  </Link>
                </TD>
              )}
            </TR>
          ))}
        </TBody>
      </Table>
      <BackordersPrint dates={dates} products={all} lines={lines} preparedBy={user.fullName} />
    </section>
  );
}

/* ---------------- Stock table ---------------- */

type State = "in" | "low" | "out";

function stockState(available: number, reorderLevel: number): State {
  if (available <= 0) return "out";
  if (reorderLevel > 0 && available <= reorderLevel) return "low";
  return "in";
}

function StockBadge({ state }: { state: State }) {
  if (state === "out") return <Badge variant="destructive">Out of stock</Badge>;
  if (state === "low") return <Badge variant="warning">Low</Badge>;
  return <Badge variant="success">In stock</Badge>;
}

/**
 * Available quantity against the alert level: the bar's midpoint marks the alert level, so a
 * bar under the marker is low. Without an alert level there is nothing to compare against.
 */
function AvailabilityMeter({ available, reorderLevel, state }: { available: number; reorderLevel: number; state: State }) {
  if (reorderLevel <= 0) return null;
  const fill = Math.max(0, Math.min(1, available / (reorderLevel * 2)));
  return (
    <span className="inv-meter" data-state={state} aria-hidden>
      <span className="inv-meter-fill" style={{ width: `${fill * 100}%` }} />
      <span className="inv-meter-mark" />
    </span>
  );
}

async function StockTable({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const dates = dateRange(sp);
  const q = firstParam(sp.q);
  const category = firstParam(sp.category);
  const stockParam = firstParam(sp.stock);
  const stock: StockFilter | "" = Object.hasOwn(STOCK_FILTERS, stockParam) ? (stockParam as StockFilter) : "";
  const page = parsePage(sp.page);
  const [{ rows, total }, categories, summary] = await Promise.all([
    listStock({ ...dates, q, categoryId: category, stock, page }),
    categoryOptions(),
    getSummary(dates.from, dates.to),
  ]);
  const showCost = canSeeCost(user.role);
  const filtered = Boolean(q || category || stock || dates.from || dates.to);
  const now = requestTime();

  const href = (overrides: { q?: string; category?: string; stock?: string; page?: number }) => {
    const params = new URLSearchParams();
    if (dates.from) params.set("from", dates.from);
    if (dates.to) params.set("to", dates.to);
    const merged = { q, category, stock, page: 1, ...overrides };
    if (merged.q) params.set("q", merged.q);
    if (merged.category) params.set("category", merged.category);
    if (merged.stock) params.set("stock", merged.stock);
    if (merged.page > 1) params.set("page", String(merged.page));
    const qs = params.toString();
    return qs ? `/inventory?${qs}` : "/inventory";
  };

  const chipCounts: Record<StockFilter | "", number> = {
    "": summary.products,
    backorder: summary.backorderProducts,
    in: summary.inStock,
    low: summary.low,
    out: summary.out,
    damaged: summary.damagedProducts,
  };
  const categoryLabel = categories.find((c) => c.id === category)?.label;
  const from = total === 0 ? 0 : (page - 1) * STOCK_PAGE_SIZE + 1;
  const to = Math.min(total, page * STOCK_PAGE_SIZE);

  return (
    <Card className="animate-in overflow-hidden">
      <StockControls
        categories={categories}
        levels={(["", "backorder", "in", "low", "out", "damaged"] as const)
          .filter(k => k !== "backorder" || summary.backorderProducts || stock === "backorder")
          .map(key => ({ key, label: key ? STOCK_FILTERS[key] : "All products", count: chipCounts[key] }))}
      />

      {total > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
          <span>
            Showing <strong className="font-semibold text-foreground tabular-nums">{from}</strong>–<strong className="font-semibold text-foreground tabular-nums">{to}</strong> of{" "}
            <strong className="font-semibold text-foreground tabular-nums">{total}</strong> products · most urgent first
          </span>
          {q && (
            <Link href={href({ q: "" })} className="inv-filter-pill" title="Remove filter">
              “{q}” <X className="size-3" aria-hidden />
              <span className="sr-only">Remove filter</span>
            </Link>
          )}
          {categoryLabel && (
            <Link href={href({ category: "" })} className="inv-filter-pill" title="Remove filter">
              {categoryLabel} <X className="size-3" aria-hidden />
              <span className="sr-only">Remove filter</span>
            </Link>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={PackageX}
          title={filtered ? "No products match these filters" : "No active products"}
          description={filtered ? "Try a different filter." : "Add products first, then receive stock or enter the opening stock with a stock take."}
          action={
            filtered ? (
              <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <RotateCcw /> Clear filters
              </Link>
            ) : can(user.role, "inventory.manage") ? (
              <Link href="/inventory/stock-take" className={buttonVariants({ variant: "outline" })}>
                <Plus /> Enter opening stock
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="pt-3">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">On hand</TH>
                <TH className="text-right">Reserved</TH>
                <TH className="w-40 text-right">Available</TH>
                {summary.backorderProducts > 0 && <TH className="text-right">To fill</TH>}
                <TH className="text-right">Damaged</TH>
                {showCost && <TH className="text-right">Value</TH>}
                <TH>Status</TH>
                <TH>Last movement</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => {
                const availableQty = roundQty(r.onHand - r.reserved);
                const state = stockState(availableQty, r.reorderLevel);
                return (
                  <TR key={r.id} className="inv-row relative" data-state={state} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="flex min-w-56 items-center gap-3">
                        <ProductImage fileId={r.coverFileId} alt="" className="size-10 shrink-0 rounded-lg ring-1 ring-border" sizes="40px" />
                        <div className="grid min-w-0 leading-tight">
                          <Link href={`/inventory/${r.id}`} className="line-clamp-2 font-semibold after:absolute after:inset-0 hover:text-primary" title={r.name}>
                            {r.name}
                          </Link>
                          <span className="truncate text-xs text-subtle">
                            <span className="font-mono">{r.sku}</span> · {r.categoryName}
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD className="text-right whitespace-nowrap tabular-nums">{formatQty(r.onHand, r.unit)}</TD>
                    <TD className="text-right text-subtle tabular-nums">{r.reserved ? formatQty(r.reserved) : "—"}</TD>
                    <TD className="text-right">
                      <div className="ml-auto grid w-full max-w-36 justify-items-end gap-1">
                        <span className={cn("font-bold tabular-nums", state === "out" && "text-destructive")}>{formatQty(availableQty)}</span>
                        <AvailabilityMeter available={availableQty} reorderLevel={r.reorderLevel} state={state} />
                        {r.reorderLevel > 0 && <span className="text-[10.5px] text-subtle">alert at {formatQty(r.reorderLevel)}</span>}
                      </div>
                    </TD>
                    {summary.backorderProducts > 0 && (
                      <TD className="text-right tabular-nums">
                        {r.toFill > 0 ? (
                          <span className="font-bold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]" title="Confirmed orders still need this much">
                            {formatQty(r.toFill)}
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </TD>
                    )}
                    <TD className={cn("text-right tabular-nums", r.damaged ? "font-semibold text-destructive" : "text-subtle")}>{r.damaged ? formatQty(r.damaged) : "—"}</TD>
                    {showCost && <TD className="text-right whitespace-nowrap text-subtle tabular-nums">{formatMoney(r.onHand * r.avgCost)}</TD>}
                    <TD>
                      <StockBadge state={state} />
                    </TD>
                    <TD className="text-xs whitespace-nowrap text-subtle">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="size-3.5 opacity-60" aria-hidden />
                        {r.lastMovementAt ? (dates.from || dates.to ? formatDate(r.lastMovementAt) : formatRelative(r.lastMovementAt, now)) : "Never"}
                      </span>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}
      {total > 0 && <Pagination page={page} pageSize={STOCK_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
    </Card>
  );
}
