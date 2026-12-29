"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { LoaderCircle, PackageSearch, Plus, ScanLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { PickerProduct } from "@/lib/data/inventory";
import { formatMoney } from "@/lib/format";
import { allowsFraction, formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { findInventoryProduct, searchInventoryProducts } from "./actions";

export type EditorLine = {
  product: PickerProduct;
  quantity: string;
  unitCost: string;
  /** Receipts only: the selling price to set when the stock is posted. */
  sellingPrice?: string;
};

/**
 * Product lines for inventory documents.
 * mode "receipt": quantity received + unit cost (buying price) + selling price; "adjustment": signed change (+5 / −3).
 * The lines are submitted as JSON in a hidden input named "lines". It joins the form through the
 * `form` attribute, so the editor can sit outside a form that remounts after errors (lines survive).
 */
export function LineItemsEditor({
  formId,
  mode,
  initial = [],
  alreadyDeducted = {},
  showCost = true,
  search = searchInventoryProducts,
  findByCode = findInventoryProduct,
}: {
  formId: string;
  /** "load": quantity to take out of the warehouse, checked against free stock. */
  mode: "receipt" | "adjustment" | "load" | "package";
  initial?: EditorLine[];
  alreadyDeducted?: Record<string,number>;
  showCost?: boolean;
  /** Product search / scan lookups (Server Actions); default to the inventory ones. */
  search?: (q: string) => Promise<PickerProduct[]>;
  findByCode?: (code: string) => Promise<PickerProduct | null>;
}) {
  const [lines, setLines] = useState<EditorLine[]>(initial);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickerProduct[]>([]);
  const [searching, startSearch] = useTransition();
  const [scanning, startScan] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const timer = setTimeout(() => startSearch(async () => setResults(await search(query))), 250);
    return () => clearTimeout(timer);
  }, [query, search]);

  function add(product: PickerProduct) {
    setLines((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        // Scanning the same item again adds one more.
        return prev.map((l) => {
          if (l.product.id !== product.id) return l;
          const current = parseQuantity(l.quantity || "0", product.unit, { signed: mode === "adjustment" });
          return Number.isNaN(current) ? l : { ...l, quantity: String(roundQty(current + 1)) };
        });
      }
      return [
        ...prev,
        {
          product,
          quantity: mode === "adjustment" ? "" : "1",
          unitCost: mode === "receipt" ? product.costPrice.toFixed(2) : "",
          sellingPrice: mode === "receipt" ? product.sellingPrice.toFixed(2) : undefined,
        },
      ];
    });
    setQuery("");
    setResults([]);
    searchRef.current?.focus();
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault(); // never submit the whole form from the search box
    const code = query.trim();
    if (!code) return;
    if (results.length === 1) return add(results[0]);
    startScan(async () => {
      const product = await findByCode(code);
      if (product) add(product);
      else toast.error(`No active product with barcode or SKU “${code}”.`);
    });
  }

  const update = (id: string, patch: Partial<EditorLine>) =>
    setLines((prev) => prev.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));

  const total = lines.reduce((sum, l) => {
    const q = parseQuantity(l.quantity, l.product.unit);
    const c = parseMoney(l.unitCost);
    return Number.isNaN(q) || Number.isNaN(c) ? sum : sum + q * c;
  }, 0);

  return (
    <div className="grid gap-4">
      <input
        type="hidden"
        form={formId}
        name="lines"
        value={JSON.stringify(lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, unitCost: l.unitCost, sellingPrice: l.sellingPrice ?? "" })))}
      />

      <div className="relative">
        <ScanLine className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-primary" aria-hidden />
        <Input
          ref={searchRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length < 2) setResults([]);
          }}
          onKeyDown={onSearchKey}
          placeholder="Scan a barcode, or type a product name / SKU"
          aria-label="Add product"
          autoComplete="off"
          className="pl-11"
        />
        {(searching || scanning) && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
        {results.length > 0 && (
          <ul className="surface-raised absolute inset-x-0 top-full z-20 mt-2 grid max-h-72 overflow-y-auto rounded-lg p-1.5">
            {results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => add(r)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">{r.name}</span>
                    <span className="font-mono text-[11px] text-subtle">
                      {r.sku}
                      {r.barcode ? ` · ${r.barcode}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-subtle">
                    {formatQty(r.onHand, r.unit)} in stock <Plus className="size-4 text-primary" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {lines.length === 0 ? (
        <div className="surface-muted flex flex-col items-center gap-2 rounded-lg px-6 py-10 text-center text-sm text-subtle">
          <PackageSearch className="size-7 text-primary" aria-hidden />
          Scan or search above to add products.
        </div>
      ) : (
        <ul className="grid gap-2">
          {lines.map((line) => {
            const p = line.product;
            const q = parseQuantity(line.quantity, p.unit, { signed: mode === "adjustment" });
            const free = roundQty(p.onHand - p.reserved + (alreadyDeducted[p.id] ?? 0));
            const qtyInvalid = line.quantity !== "" && (Number.isNaN(q) || (mode !== "adjustment" && q <= 0) || q === 0 || (mode === "load" && q > free));
            const after = Number.isNaN(q) ? null : mode === "load" ? roundQty(free - q) : roundQty(p.onHand + q);
            const cost = parseMoney(line.unitCost);
            const price = line.sellingPrice ? parseMoney(line.sellingPrice) : NaN;
            const priceInvalid =
              !!line.sellingPrice && (Number.isNaN(price) || price <= 0 || (p.minSellingPrice != null && price < p.minSellingPrice));
            const priceChanged = !Number.isNaN(price) && price !== p.sellingPrice;
            return (
              <li key={p.id} className="surface-muted grid gap-3 rounded-lg p-3.5 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="grid min-w-0 gap-0.5">
                  <span className="truncate text-sm font-semibold">{p.name}</span>
                  <span className="text-xs text-subtle">
                    <span className="font-mono">{p.sku}</span> · On hand {formatQty(p.onHand, p.unit)}
                    {p.reserved > 0 ? ` (${formatQty(p.reserved, p.unit)} reserved)` : ""}
                  </span>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1">
                    <span className="text-[11px] font-semibold text-subtle">{mode === "adjustment" ? `Change (${p.unit})` : `Qty (${p.unit})`}</span>
                    <Input
                      value={line.quantity}
                      onChange={(e) => update(p.id, { quantity: e.target.value })}
                      inputMode={allowsFraction(p.unit) ? "decimal" : "numeric"}
                      placeholder={mode === "adjustment" ? "e.g. -3 or +5" : "0"}
                      aria-label={`Quantity for ${p.name}`}
                      aria-invalid={qtyInvalid}
                      className="h-10 w-28 text-right tabular-nums"
                    />
                  </label>
                  {mode === "receipt" && showCost && (
                    <label className="grid gap-1">
                      <span className="text-[11px] font-semibold text-subtle">Buying price (Rs)</span>
                      <Input
                        value={line.unitCost}
                        onChange={(e) => update(p.id, { unitCost: e.target.value })}
                        inputMode="decimal"
                        aria-label={`Buying price for ${p.name}`}
                        aria-invalid={line.unitCost !== "" && Number.isNaN(cost)}
                        className="h-10 w-32 text-right tabular-nums"
                      />
                    </label>
                  )}
                  {mode === "receipt" && showCost && (
                    <label className="grid gap-1">
                      <span className="text-[11px] font-semibold text-subtle">
                        Selling price (Rs)
                        {priceChanged && <span className="ml-1 font-normal text-primary">was {p.sellingPrice.toFixed(2)}</span>}
                      </span>
                      <Input
                        value={line.sellingPrice ?? ""}
                        onChange={(e) => update(p.id, { sellingPrice: e.target.value })}
                        inputMode="decimal"
                        placeholder={p.sellingPrice.toFixed(2)}
                        aria-label={`Selling price for ${p.name}`}
                        aria-invalid={priceInvalid}
                        title={p.minSellingPrice != null ? `Minimum Rs ${p.minSellingPrice.toFixed(2)}` : undefined}
                        className="h-10 w-32 text-right tabular-nums"
                      />
                    </label>
                  )}
                  {mode !== "package" && <div className="grid min-w-24 gap-1 text-right">
                    <span className="text-[11px] font-semibold text-subtle">{mode === "receipt" ? "Line total" : mode === "load" ? "Free after" : "After"}</span>
                    <span
                      className={cn(
                        "flex h-10 items-center justify-end text-sm font-semibold tabular-nums",
                        mode !== "receipt" && after != null && after < 0 && "text-destructive",
                      )}
                    >
                      {mode === "receipt"
                        ? !Number.isNaN(q) && !Number.isNaN(cost)
                          ? formatMoney(q * cost)
                          : "—"
                        : after != null
                          ? formatQty(after, p.unit)
                          : "—"}
                    </span>
                  </div>}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setLines((prev) => prev.filter((l) => l.product.id !== p.id))}
                    aria-label={`Remove ${p.name}`}
                    className="mb-1"
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {mode === "receipt" && showCost && lines.length > 0 && (
        <div className="flex items-center justify-between rounded-lg bg-primary/8 px-4 py-3">
          <span className="text-sm font-semibold">
            {lines.length} product{lines.length === 1 ? "" : "s"}
          </span>
          <span className="text-lg font-extrabold tabular-nums">{formatMoney(total)}</span>
        </div>
      )}
    </div>
  );
}
