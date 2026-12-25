"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Camera, CreditCard, LoaderCircle, Minus, PackageCheck, Plus, Search, ShieldCheck, ShoppingCart, Store, Trash2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { BarcodeScannerDialog } from "@/components/barcode-scanner";
import { ProductImage } from "@/components/product-image";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { CustomerPick } from "@/lib/data/customers";
import { formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { lineFloor, lineGross, round2, saleTotals } from "@/lib/pos-pricing";
import { allowsFraction, formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import { parseUnitBarcode, rangesContain, type SerialRanges } from "@/lib/unit-barcodes";
import { searchCustomers } from "../customers/actions";
import { loadCustomerAccount } from "../payments/actions";
import { completeSale } from "./actions";

export type TillProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  sellingPrice: number;
  minSellingPrice: number | null;
  free: number;
  coverFileId: string | null;
  /** Blocks of unit-barcode serials made for this product. */
  unitRanges: SerialRanges;
};

type CartLine = { productId: string; qty: string; price: string; discount: string };
type Saved = { lines: CartLine[]; customer: CustomerPick | null; walkInName: string; saleDiscount: string };

const storageKey = (vehicleId: string) => `cms-pos-cart:${vehicleId}`;

/** At or below this many free units a product tile says "Only N left". */
const LOW_STOCK = 5;

const WIDE = "(min-width: 1024px)";
/** True on tablets/desktops (cart beside the products), false on phones (cart in a sheet). */
function useWide() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

export function PosTerminal({
  vehicleId,
  products,
  limitPercent,
  canAuthorize,
  canCustomers,
}: {
  vehicleId: string;
  products: TillProduct[];
  limitPercent: number;
  canAuthorize: boolean;
  canCustomers: boolean;
}) {
  const router = useRouter();
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<CustomerPick | null>(null);
  const [walkInName, setWalkInName] = useState("");
  const [saleDiscount, setSaleDiscount] = useState("");
  const [query, setQuery] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const wide = useWide();

  // Keep the cart if the phone reloads the page or the screen locks.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(vehicleId)) ?? "null") as Saved | null;
      if (saved) {
        /* eslint-disable react-hooks/set-state-in-effect -- restoring from browser storage after mount */
        setLines(saved.lines.filter((l) => products.some((p) => p.id === l.productId)));
        setCustomer(saved.customer);
        setWalkInName(saved.walkInName ?? "");
        setSaleDiscount(saved.saleDiscount ?? "");
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      /* storage unavailable — start empty */
    }
    setRestored(true);
  }, [vehicleId, products]);
  useEffect(() => {
    if (!restored) return;
    try {
      if (lines.length || customer) localStorage.setItem(storageKey(vehicleId), JSON.stringify({ lines, customer, walkInName, saleDiscount } satisfies Saved));
      else localStorage.removeItem(storageKey(vehicleId));
    } catch {
      /* storage unavailable */
    }
  }, [restored, lines, customer, walkInName, saleDiscount, vehicleId]);

  // "/" jumps to the product search, like most web apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function add(product: TillProduct) {
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        const q = parseQuantity(existing.qty || "0", product.unit);
        const next = Number.isNaN(q) ? 1 : roundQty(q + 1);
        if (next > product.free) {
          toast.error(`Only ${formatQty(product.free, product.unit)} of ${product.name} on the vehicle.`);
          return prev;
        }
        return prev.map((l) => (l.productId === product.id ? { ...l, qty: String(next) } : l));
      }
      return [...prev, { productId: product.id, qty: product.free >= 1 ? "1" : String(product.free), price: product.sellingPrice.toFixed(2), discount: "" }];
    });
  }

  function addByCode(code: string) {
    const c = code.trim();
    if (!c) return false;
    const serial = parseUnitBarcode(c);
    const product =
      products.find((p) => p.barcode === c || p.sku.toUpperCase() === c.toUpperCase()) ??
      (serial !== null ? products.find((p) => rangesContain(p.unitRanges, serial)) : undefined);
    if (!product) {
      toast.error(`“${c}” isn't on this vehicle.`);
      return false;
    }
    add(product);
    toast.success(`${product.name} added`, { duration: 1200 });
    return true;
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode?.includes(q));
  }, [products, query]);

  // ---- live pricing ----
  const rows = lines.map((l) => {
    const p = byId.get(l.productId)!;
    const quantity = parseQuantity(l.qty, p.unit);
    const unitPrice = parseMoney(l.price);
    const discount = l.discount.trim() === "" ? 0 : parseMoney(l.discount);
    const valid = !Number.isNaN(quantity) && quantity > 0 && !Number.isNaN(unitPrice) && unitPrice > 0 && !Number.isNaN(discount) && discount >= 0;
    const priced = { quantity: valid ? quantity : 0, unitPrice: valid ? unitPrice : 0, discount: valid ? discount : 0, sellingPrice: p.sellingPrice, minSellingPrice: p.minSellingPrice };
    let problem: string | null = null;
    if (!valid) problem = "Check the quantity, price and discount";
    else if (quantity > p.free) problem = `Only ${formatQty(p.free, p.unit)} on the vehicle`;
    else if (discount > lineGross(priced)) problem = "Discount is more than the line";
    else if (lineGross(priced) - discount < lineFloor(priced) - 0.001)
      problem = p.minSellingPrice == null ? "No discount allowed on this product" : `Lowest price ${formatMoney(p.minSellingPrice)} each`;
    return { line: l, product: p, priced, problem };
  });
  const saleDiscountValue = saleDiscount.trim() === "" ? 0 : parseMoney(saleDiscount);
  const totals = saleTotals(
    rows.map((r) => r.priced),
    Number.isNaN(saleDiscountValue) ? 0 : saleDiscountValue,
  );
  const tooMuchDiscount = totals.total < totals.floorTotal - 0.001;
  const blocked = rows.some((r) => r.problem) || Number.isNaN(saleDiscountValue) || tooMuchDiscount || lines.length === 0;
  const needsApproval = !canAuthorize && totals.discountPercent > limitPercent;
  const units = rows.reduce((s, r) => s + r.priced.quantity, 0);

  const update = (productId: string, patch: Partial<CartLine>) => setLines((prev) => prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  const step = (r: (typeof rows)[number], by: number) => {
    const q = parseQuantity(r.line.qty || "0", r.product.unit);
    const next = roundQty((Number.isNaN(q) ? 0 : q) + by);
    if (next <= 0) setLines((prev) => prev.filter((l) => l.productId !== r.product.id));
    else update(r.product.id, { qty: String(Math.min(next, r.product.free)) });
  };

  function clear() {
    setLines([]);
    setCustomer(null);
    setWalkInName("");
    setSaleDiscount("");
  }

  const cart = (
    <div className="grid gap-4">
      <button
        type="button"
        onClick={() => setCustomerOpen(true)}
        className="pos-customer flex items-center gap-3 rounded-lg px-3.5 py-3 text-left text-sm"
        data-picked={customer ? "" : undefined}
      >
        <span className="pos-customer-icon flex size-9 shrink-0 items-center justify-center rounded-full">{customer ? <Store className="size-4" /> : <UserRound className="size-4" />}</span>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate font-semibold">{customer ? (customer.businessName ?? customer.name) : walkInName || "Walk-in customer"}</span>
          <span className="truncate text-xs text-subtle">{customer ? `${customer.code} · ${formatPhone(customer.phone)}` : "Tap to choose a customer"}</span>
        </span>
        {customer && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              setCustomer(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.stopPropagation();
                setCustomer(null);
              }
            }}
            className="rounded-md p-1 text-subtle hover:bg-accent"
            aria-label="Remove customer"
          >
            <X className="size-4" />
          </span>
        )}
      </button>

      {rows.length === 0 ? (
        <div className="pos-empty flex flex-col items-center gap-2 rounded-lg px-6 py-10 text-center text-sm text-subtle">
          <span className="pos-empty-icon flex size-12 items-center justify-center rounded-full" aria-hidden>
            <ShoppingCart className="size-6" />
          </span>
          <span className="font-semibold text-foreground">The cart is empty</span>
          Tap a product, scan a barcode, or type a code and press Enter.
        </div>
      ) : (
        <ul className="grid gap-2">
          {rows.map((r) => (
            <li key={r.product.id} className="pos-line grid gap-2 rounded-lg p-3" data-problem={r.problem ? "" : undefined}>
              <div className="flex items-start justify-between gap-2">
                <ProductImage fileId={r.product.coverFileId} alt="" className="size-10 shrink-0 rounded-md ring-1 ring-border" sizes="40px" />
                <div className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate text-sm font-semibold">{r.product.name}</span>
                  <span className="text-xs text-subtle">
                    {formatMoney(r.product.sellingPrice)} · {formatQty(r.product.free, r.product.unit)} on vehicle
                  </span>
                </div>
                <span className="grid justify-items-end gap-0.5">
                  <span className="text-sm font-bold whitespace-nowrap tabular-nums">{formatMoney(round2(lineGross(r.priced) - r.priced.discount))}</span>
                  <Button variant="ghost" size="icon-sm" className="-mr-1.5 size-7" onClick={() => setLines((prev) => prev.filter((l) => l.productId !== r.product.id))} aria-label={`Remove ${r.product.name}`} title="Remove">
                    <Trash2 className="text-destructive" />
                  </Button>
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-1.5">
                <div className="pos-stepper flex items-center">
                  <Button variant="ghost" size="icon-sm" className="size-9" onClick={() => step(r, -1)} aria-label={`One less ${r.product.name}`}>
                    <Minus />
                  </Button>
                  <Input
                    aria-label={`Quantity ${r.product.name}`}
                    value={r.line.qty}
                    onChange={(e) => update(r.product.id, { qty: e.target.value })}
                    inputMode={allowsFraction(r.product.unit) ? "decimal" : "numeric"}
                    className="h-9 w-14 border-0 bg-transparent text-center font-bold tabular-nums shadow-none"
                  />
                  <Button variant="ghost" size="icon-sm" className="size-9" onClick={() => step(r, 1)} aria-label={`One more ${r.product.name}`}>
                    <Plus />
                  </Button>
                </div>
                <label className="grid gap-0.5">
                  <span className="text-[10.5px] font-semibold text-subtle">Price</span>
                  <Input aria-label={`Price ${r.product.name}`} value={r.line.price} onChange={(e) => update(r.product.id, { price: e.target.value })} inputMode="decimal" className="h-9 w-[5.25rem] px-2 text-right tabular-nums" />
                </label>
                <label className="grid gap-0.5">
                  <span className="text-[10.5px] font-semibold text-subtle">Discount</span>
                  <Input aria-label={`Discount ${r.product.name}`} value={r.line.discount} onChange={(e) => update(r.product.id, { discount: e.target.value })} inputMode="decimal" placeholder="0" className="h-9 w-16 px-2 text-right tabular-nums" />
                </label>
              </div>
              {r.problem && <p className="pos-problem text-xs font-medium text-destructive">{r.problem}</p>}
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <dl className="pos-totals grid gap-1.5 rounded-lg p-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-subtle">Subtotal</dt>
            <dd className="tabular-nums">{formatMoney(totals.subtotal)}</dd>
          </div>
          {totals.lineDiscountTotal > 0 && (
            <div className="flex justify-between">
              <dt className="text-subtle">Line discounts</dt>
              <dd className="text-destructive tabular-nums">−{formatMoney(totals.lineDiscountTotal)}</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <dt className="text-subtle">
              <label htmlFor="sale-discount">Sale discount</label>
            </dt>
            <dd>
              <Input id="sale-discount" value={saleDiscount} onChange={(e) => setSaleDiscount(e.target.value)} inputMode="decimal" placeholder="0.00" className="h-9 w-28 text-right tabular-nums" aria-invalid={Number.isNaN(saleDiscountValue) || tooMuchDiscount} />
            </dd>
          </div>
          {tooMuchDiscount && <p className="text-xs font-medium text-destructive">Too much discount — the lowest this sale can go is {formatMoney(totals.floorTotal)}.</p>}
          <div className="pos-total-row flex items-baseline justify-between pt-2">
            <dt className="font-semibold">
              Total
              {totals.discountPercent > 0 && (
                <Badge variant={needsApproval ? "warning" : "muted"} className="ml-2">
                  {totals.discountPercent}% off{needsApproval ? " · needs approval" : ""}
                </Badge>
              )}
            </dt>
            <dd key={totals.total} className="pos-total text-2xl font-extrabold tabular-nums">
              {formatMoney(totals.total)}
            </dd>
          </div>
        </dl>
      )}

      <div className="grid grid-cols-[auto_1fr] gap-2">
        <Button variant="ghost" onClick={clear} disabled={!lines.length && !customer}>
          Clear
        </Button>
        <Button size="lg" className="pos-charge" onClick={() => setCheckoutOpen(true)} disabled={blocked}>
          <Banknote /> Charge {lines.length ? formatMoney(totals.total) : ""}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="grid gap-4 pb-24 lg:grid-cols-[1fr_24rem] lg:items-start lg:pb-0">
      <section className="grid content-start gap-3" aria-label="Products">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (addByCode(query) || (filtered.length === 1 && (add(filtered[0]), true))) setQuery("");
              }}
              placeholder="Search, or scan with a barcode reader"
              aria-label="Find product"
              autoComplete="off"
              className="pos-search h-12 pr-12 pl-11 text-base"
            />
            {!query && (
              <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-border bg-canvas px-1.5 py-0.5 font-sans text-[11px] font-semibold text-subtle sm:block" aria-hidden>
                /
              </kbd>
            )}
          </div>
          <Button variant="secondary" className="h-12 px-4" onClick={() => setScanOpen(true)} aria-label="Scan with the camera">
            <Camera /> <span className="hidden sm:inline">Scan</span>
          </Button>
        </div>
        {products.length > 0 && (
          <p className="flex items-center justify-between gap-2 px-0.5 text-xs text-subtle">
            <span>
              {query.trim() ? `${filtered.length} of ${products.length} products` : `${products.length} products on the vehicle`}
              {lines.length > 0 && ` · ${lines.length} in the cart`}
            </span>
            <span className="hidden sm:inline">Tap to add · Enter adds a scanned code</span>
          </p>
        )}
        {products.length === 0 ? (
          <Alert variant="info" title="Nothing to sell on this vehicle">
            Free stock appears here after Inventory approves a loading with extra stock.
          </Alert>
        ) : (
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => {
              const inCart = lines.find((l) => l.productId === p.id);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => add(p)}
                    className="pos-tile relative grid h-full w-full content-start gap-2 overflow-hidden rounded-xl p-2.5 text-left"
                    data-in-cart={inCart ? "" : undefined}
                    aria-label={`Add ${p.name}`}
                  >
                    <span className="pos-tile-media relative block overflow-hidden rounded-lg">
                      <ProductImage fileId={p.coverFileId} alt="" className="aspect-[4/3] w-full" sizes="200px" />
                      <span className="pos-tile-add" aria-hidden>
                        <Plus className="size-4" />
                      </span>
                      {p.free <= LOW_STOCK && <span className="pos-tile-low">Only {formatQty(p.free, p.unit)} left</span>}
                    </span>
                    <span className="line-clamp-2 text-[13px] leading-snug font-semibold">{p.name}</span>
                    <span className="flex items-baseline justify-between gap-1">
                      <span className="text-sm font-extrabold tabular-nums">{formatMoney(p.sellingPrice)}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-subtle">
                        <PackageCheck className="size-3" aria-hidden />
                        {formatQty(p.free, p.unit)}
                      </span>
                    </span>
                    {inCart && (
                      <span key={inCart.qty} className="pos-tile-qty absolute top-2 right-2 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums">
                        ×{inCart.qty}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && <li className="col-span-full py-8 text-center text-sm text-subtle">No product on this vehicle matches “{query}”.</li>}
          </ul>
        )}
      </section>

      {/* Desktop / tablet: cart beside the products. */}
      {wide && (
        <aside className="pos-cart surface sticky top-20 grid gap-3 rounded-xl p-4" aria-label="Cart">
          <h2 className="flex items-center justify-between text-sm font-bold">
            <span className="inline-flex items-center gap-2">
              <ShoppingCart className="size-4 text-primary" aria-hidden /> Cart
            </span>
            {lines.length > 0 && (
              <span className="text-xs font-semibold text-subtle tabular-nums">
                {lines.length} product{lines.length === 1 ? "" : "s"} · {formatQty(roundQty(units))} units
              </span>
            )}
          </h2>
          {cart}
        </aside>
      )}

      {/* Phone: a cart bar at the bottom that opens the cart full screen. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 p-3 backdrop-blur lg:hidden">
        <button type="button" onClick={() => setCartOpen(true)} className="pos-cartbar flex w-full items-center gap-3 rounded-xl bg-primary px-4 py-3 text-primary-foreground shadow-sm">
          <span className="relative">
            <ShoppingCart className="size-5" aria-hidden />
            {lines.length > 0 && (
              <span key={lines.length} className="pos-cartbar-count" aria-hidden>
                {lines.length}
              </span>
            )}
          </span>
          <span className="flex-1 text-left text-sm font-semibold">
            {lines.length ? `${lines.length} product${lines.length === 1 ? "" : "s"} · ${formatQty(roundQty(units))} units` : "Cart is empty"}
          </span>
          <span className="text-lg font-extrabold tabular-nums">{formatMoney(totals.total)}</span>
        </button>
      </div>
      {cartOpen && !wide && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-canvas p-4 lg:hidden" role="dialog" aria-modal="true" aria-label="Cart">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">Cart</h2>
            <Button variant="ghost" size="icon" onClick={() => setCartOpen(false)} aria-label="Back to products">
              <X />
            </Button>
          </div>
          {cart}
        </div>
      )}

      <BarcodeScannerDialog open={scanOpen} onClose={() => setScanOpen(false)} onCode={addByCode} />
      {customerOpen && (
        <CustomerDialog
          canSearch={canCustomers}
          walkInName={walkInName}
          onClose={() => setCustomerOpen(false)}
          onPick={(c) => {
            setCustomer(c);
            setCustomerOpen(false);
          }}
          onWalkIn={(name) => {
            setCustomer(null);
            setWalkInName(name);
            setCustomerOpen(false);
          }}
        />
      )}
      {checkoutOpen && (
        <CheckoutDialog
          total={totals.total}
          discountPercent={totals.discountPercent}
          limitPercent={limitPercent}
          needsApproval={needsApproval}
          customerId={customer?.id ?? null}
          onClose={() => setCheckoutOpen(false)}
          onSubmit={async (payment) => {
            const result = await completeSale({
              vehicleId,
              customerId: customer?.id ?? null,
              walkInName,
              lines: lines.map((l) => ({ productId: l.productId, quantity: l.qty, unitPrice: l.price, discount: l.discount })),
              saleDiscount,
              ...payment,
            });
            if (result.status === "success" && result.data?.saleId) {
              try {
                localStorage.removeItem(storageKey(vehicleId));
              } catch {
                /* ignore */
              }
              clear();
              setCheckoutOpen(false);
              router.push(`/pos/receipt/${result.data.saleId}`);
            }
            return result;
          }}
        />
      )}
    </div>
  );
}

function CustomerDialog({
  canSearch,
  walkInName,
  onClose,
  onPick,
  onWalkIn,
}: {
  canSearch: boolean;
  walkInName: string;
  onClose: () => void;
  onPick: (c: CustomerPick) => void;
  onWalkIn: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerPick[]>([]);
  const [name, setName] = useState(walkInName);
  const [searching, startSearch] = useTransition();
  useEffect(() => {
    if (!canSearch || query.trim().length < 2) return;
    const timer = setTimeout(() => startSearch(async () => setResults(await searchCustomers(query))), 250);
    return () => clearTimeout(timer);
  }, [query, canSearch]);
  return (
    <Dialog open onClose={onClose} title="Customer" description="Pick a registered shop for credit sales and their history, or sell to a walk-in customer.">
      <div className="grid gap-4">
        {canSearch && (
          <div className="grid gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Phone, name or shop…" aria-label="Find customer" className="pl-11" autoFocus />
              {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
            </div>
            {query.trim().length >= 2 && (
              <ul className="grid max-h-64 gap-1 overflow-y-auto">
                {results.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={!c.isActive}
                      onClick={() => onPick(c)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-50"
                    >
                      <span className="grid min-w-0 leading-tight">
                        <span className="truncate font-semibold">{c.businessName ?? c.name}</span>
                        <span className="truncate text-xs text-subtle">
                          {c.businessName ? `${c.name} · ` : ""}
                          {formatPhone(c.phone)}
                          {c.areaName ? ` · ${c.areaName}` : ""}
                          {!c.isActive ? " · inactive" : ""}
                        </span>
                      </span>
                      <span className="font-mono text-xs text-subtle">{c.code}</span>
                    </button>
                  </li>
                ))}
                {!searching && results.length === 0 && <li className="px-3 py-2 text-sm text-subtle">No customer found.</li>}
              </ul>
            )}
          </div>
        )}
        <div className="grid gap-2 border-t border-border pt-4">
          <Field id="walk-in" label="Walk-in customer (optional name)">
            <Input id="walk-in" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Nimal (Kottawa)" />
          </Field>
          <Button variant="outline" onClick={() => onWalkIn(name.trim())}>
            <UserRound /> Sell to a walk-in customer
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

type Payment = {
  paymentMethod: "cash" | "card" | "credit";
  cashReceived: string;
  cardAmount: string;
  cardReference: string;
  restOnAccount: boolean;
  notes: string;
  approval: { username: string; password: string } | null;
};

type Account = { balance: number; creditLimit: number };

function CheckoutDialog({
  total,
  discountPercent,
  limitPercent,
  needsApproval,
  customerId,
  onClose,
  onSubmit,
}: {
  total: number;
  discountPercent: number;
  limitPercent: number;
  needsApproval: boolean;
  customerId: string | null;
  onClose: () => void;
  onSubmit: (payment: Payment) => Promise<{ status: string; message?: string; data?: Record<string, string> }>;
}) {
  const [method, setMethod] = useState<"cash" | "card" | "credit">("cash");
  const [cash, setCash] = useState("");
  const [card, setCard] = useState("");
  const [cardRef, setCardRef] = useState("");
  const [restOnAccount, setRestOnAccount] = useState(false);
  const [notes, setNotes] = useState("");
  const [showApproval, setShowApproval] = useState(needsApproval);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!customerId) return;
    let live = true;
    void loadCustomerAccount(customerId).then((a) => live && a && setAccount({ balance: a.balance, creditLimit: a.creditLimit }));
    return () => {
      live = false;
    };
  }, [customerId]);

  const cashValue = cash.trim() === "" ? total : parseMoney(cash);
  const cardValue = card.trim() === "" ? total : parseMoney(card);
  const paidNow = method === "cash" ? (Number.isNaN(cashValue) ? NaN : Math.min(cashValue, total)) : method === "card" ? cardValue : 0;
  const change = method === "cash" && !Number.isNaN(cashValue) ? round2(cashValue - total) : null;
  const unpaid = Number.isNaN(paidNow) ? NaN : round2(total - paidNow);
  const available = account ? Math.max(0, round2(account.creditLimit - account.balance)) : null;
  const overLimit = available != null && unpaid > available + 0.005;
  const quick = [...new Set([total, Math.ceil(total / 100) * 100, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, Math.ceil(total / 5000) * 5000])].slice(0, 4);
  const blocked =
    Number.isNaN(unpaid) ||
    (method === "card" && (cardValue <= 0 || cardValue > total + 0.005)) ||
    (unpaid > 0.005 && (!customerId || (method !== "credit" && !restOnAccount))) ||
    (showApproval && (!username || !password));

  function submit() {
    setError(null);
    start(async () => {
      const result = await onSubmit({
        paymentMethod: method,
        cashReceived: method === "cash" ? cash : "",
        cardAmount: method === "card" ? card : "",
        cardReference: cardRef,
        restOnAccount: method === "credit" || restOnAccount,
        notes,
        approval: showApproval ? { username, password } : null,
      });
      if (result.status === "error") {
        setError(result.message ?? "Something went wrong.");
        if (result.data?.code === "approval") {
          setShowApproval(true);
          setPassword("");
        }
      }
    });
  }

  return (
    <Dialog open onClose={() => !pending && onClose()} title={`Charge ${formatMoney(total)}`} className="max-w-lg">
      <div className="grid gap-4">
        {error && <Alert variant="error">{error}</Alert>}
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment">
          {(
            [
              ["cash", "Cash", Banknote],
              ["card", "Card", CreditCard],
              ["credit", "On account", Store],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={method === value}
              disabled={value === "credit" && !customerId}
              onClick={() => setMethod(value)}
              className="pos-method flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-3 text-sm font-semibold disabled:opacity-45"
              data-active={method === value ? "" : undefined}
            >
              <Icon className="size-5" /> {label}
            </button>
          ))}
        </div>
        {customerId && account && (
          <p className="-mt-1 rounded-lg bg-foreground/5 px-3 py-2 text-xs">
            Owes {formatMoney(Math.max(0, account.balance))}
            {account.balance < 0 ? ` (in credit ${formatMoney(-account.balance)})` : ""} · credit limit {account.creditLimit > 0 ? formatMoney(account.creditLimit) : "none (cash only)"} · can take{" "}
            <strong>{formatMoney(available ?? 0)}</strong> on account
          </p>
        )}
        {!customerId && <p className="-mt-1 text-xs text-subtle">Walk-in customers pay in full. Choose a registered customer to sell on account.</p>}

        {method === "cash" && (
          <div className="grid gap-2">
            <Field id="cash-received" label="Cash received">
              <Input id="cash-received" value={cash} onChange={(e) => setCash(e.target.value)} inputMode="decimal" placeholder={total.toFixed(2)} className="h-12 text-right text-lg font-bold tabular-nums" autoFocus />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {quick.map((q) => (
                <button key={q} type="button" className="pos-quick" data-active={cash === q.toFixed(2) ? "" : undefined} onClick={() => setCash(q.toFixed(2))}>
                  {q === total ? "Exact" : formatMoney(q)}
                </button>
              ))}
            </div>
            {change != null && change >= 0 && (
              <p className="pos-change flex items-baseline justify-between rounded-lg px-4 py-3">
                <span className="text-sm font-semibold">Change to give</span>
                <span key={change} className="text-2xl font-extrabold tabular-nums">
                  {formatMoney(change)}
                </span>
              </p>
            )}
          </div>
        )}
        {method === "card" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="card-amount" label="Amount charged">
              <Input id="card-amount" value={card} onChange={(e) => setCard(e.target.value)} inputMode="decimal" placeholder={total.toFixed(2)} className="h-12 text-right text-lg font-bold tabular-nums" autoFocus />
            </Field>
            <Field id="card-ref" label="Approval code">
              <Input id="card-ref" value={cardRef} onChange={(e) => setCardRef(e.target.value)} maxLength={60} placeholder="From the card slip" className="h-12" />
            </Field>
          </div>
        )}
        {method === "credit" && <Alert variant="info">The whole amount goes on the customer&apos;s account.</Alert>}

        {method !== "credit" && unpaid > 0.005 && (
          customerId ? (
            <label className="flex items-start gap-2.5 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
              <input type="checkbox" checked={restOnAccount} onChange={(e) => setRestOnAccount(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                Put the rest — <strong>{formatMoney(unpaid)}</strong> — on the customer&apos;s account
              </span>
            </label>
          ) : (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm font-semibold text-destructive">{formatMoney(unpaid)} short</p>
          )
        )}
        {overLimit && unpaid > 0.005 && (
          <Alert variant="error">
            That is over the customer&apos;s credit limit — collect at least {formatMoney(round2(unpaid - (available ?? 0)))} more now.
          </Alert>
        )}

        {showApproval && (
          <div className="grid gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-4" /> Team leader approval — {discountPercent}% off is over your {limitPercent}% limit
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Leader's username" aria-label="Team leader username" autoComplete="off" autoCapitalize="none" />
              <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Password" aria-label="Team leader password" autoComplete="off" />
            </div>
          </div>
        )}

        <Field id="sale-notes" label="Note on the receipt">
          <Input id="sale-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Optional" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button size="lg" onClick={submit} disabled={pending || blocked}>
            {pending ? <LoaderCircle className="animate-spin" /> : <Banknote />} Complete sale
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
