"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { PrintPortal } from "@/components/print-portal";
import JsBarcode from "jsbarcode";
import { Boxes, LoaderCircle, Minus, Plus, Printer, Search, Trash2, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import type { LabelProduct } from "@/lib/data/products";
import type { LabelBatch } from "@/lib/data/unit-barcodes";
import { formatMoney } from "@/lib/format";
import { barcodeFormat } from "@/lib/products";
import { formatSerial, formatSerialRange, MAX_LABELS_PER_PRINT, unitBarcode } from "@/lib/unit-barcodes";
import { searchLabelProducts } from "./actions";

/** Common A4 sticker sheets. Sizes in millimetres. */
const LAYOUTS = {
  "3x8": { label: "A4 · 3 × 8 (24 labels, 70 × 37 mm)", cols: 3, rows: 8, padY: 0.5, padX: 0 },
  "3x7": { label: "A4 · 3 × 7 (21 labels, 70 × 42 mm)", cols: 3, rows: 7, padY: 1.5, padX: 0 },
  "4x10": { label: "A4 · 4 × 10 (40 labels, 52 × 29 mm)", cols: 4, rows: 10, padY: 3.5, padX: 0 },
} as const;
type LayoutKey = keyof typeof LAYOUTS;

type Line = LabelProduct & { qty: number };
/** A block of unit barcodes: one label per serial from `from` to `to` (within the block). */
type UnitLine = LabelBatch & { from: number; to: number };
/** What one printed label shows. */
type Cell = { name: string; code: string; price: number; serial?: number };

function BarcodeSvg({ value, compact }: { value: string; compact: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, value, {
        format: barcodeFormat(value),
        width: compact ? 1.3 : 1.6,
        height: compact ? 26 : 36,
        fontSize: compact ? 10 : 12,
        margin: 0,
        textMargin: 1,
        background: "transparent",
      });
    } catch {
      // Invalid for the symbology: fall back to Code 128, which accepts any printable ASCII.
      JsBarcode(ref.current, value, { format: "CODE128", width: 1.2, height: compact ? 26 : 36, fontSize: 10, margin: 0 });
    }
  }, [value, compact]);
  return <svg ref={ref} className="mx-auto block h-auto max-w-full" aria-label={`Barcode ${value}`} />;
}

export function LabelDesigner({
  initial,
  initialBatches = [],
  initialFrom,
  initialTo,
}: {
  initial: LabelProduct[];
  initialBatches?: LabelBatch[];
  /** Optional sub-range of the first block (serials), e.g. to reprint one lost label. */
  initialFrom?: number;
  initialTo?: number;
}) {
  const [lines, setLines] = useState<Line[]>(() => initial.map((p) => ({ ...p, qty: 1 })));
  const [unitLines, setUnitLines] = useState<UnitLine[]>(() =>
    initialBatches.map((b, i) => {
      const clamp = (n: number | undefined, fallback: number) => (n && n >= b.firstSerial && n <= b.lastSerial ? n : fallback);
      const from = i === 0 ? clamp(initialFrom, b.firstSerial) : b.firstSerial;
      return { ...b, from, to: i === 0 ? Math.max(from, clamp(initialTo, b.lastSerial)) : b.lastSerial };
    }),
  );
  const [layoutKey, setLayoutKey] = useState<LayoutKey>("3x8");
  const [showPrice, setShowPrice] = useState(true);
  const [showName, setShowName] = useState(true);
  const [skipCells, setSkipCells] = useState(0);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LabelProduct[]>([]);
  const [searching, startSearch] = useTransition();

  useEffect(() => {
    if (query.trim().length < 2) return;
    const timer = setTimeout(() => {
      startSearch(async () => setResults(await searchLabelProducts(query)));
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const layout = LAYOUTS[layoutKey];
  const perSheet = layout.cols * layout.rows;
  const unitCount = unitLines.reduce((sum, u) => sum + (u.to - u.from + 1), 0);
  const tooMany = unitCount > MAX_LABELS_PER_PRINT;
  const cells: (Cell | null)[] = [
    ...Array.from({ length: Math.min(skipCells, perSheet - 1) }, () => null),
    ...lines.flatMap((l) => Array.from({ length: l.qty }, () => ({ name: l.name, code: l.barcode ?? l.sku, price: l.sellingPrice }))),
    // Each unit label carries its own code; nothing is rendered past the print limit.
    ...(tooMany
      ? []
      : unitLines.flatMap((u) =>
          Array.from({ length: u.to - u.from + 1 }, (_, k) => ({ name: u.name, code: unitBarcode(u.from + k), price: u.sellingPrice, serial: u.from + k })),
        )),
  ];
  const sheets: (Cell | null)[][] = [];
  for (let i = 0; i < cells.length; i += perSheet) sheets.push(cells.slice(i, i + perSheet));
  const totalLabels = lines.reduce((sum, l) => sum + l.qty, 0) + (tooMany ? 0 : unitCount);
  const usesSku = lines.filter((l) => !l.barcode);
  const setRange = (id: string, edge: "from" | "to", value: number) =>
    setUnitLines((prev) =>
      prev.map((u) => {
        if (u.id !== id) return u;
        const v = Math.max(u.firstSerial, Math.min(u.lastSerial, Math.round(value) || u.firstSerial));
        return edge === "from" ? { ...u, from: v, to: Math.max(v, u.to) } : { ...u, to: v, from: Math.min(v, u.from) };
      }),
    );

  function add(product: LabelProduct) {
    setLines((prev) => (prev.some((l) => l.id === product.id) ? prev : [...prev, { ...product, qty: 1 }]));
    setQuery("");
    setResults([]);
  }
  const setQty = (id: string, qty: number) =>
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(500, qty || 1)) } : l)));


  return (
    <div className="grid gap-6 xl:grid-cols-[24rem_1fr]">
      <PrintPortal>
        <Sheets sheets={sheets} layoutKey={layoutKey} showName={showName} showPrice={showPrice} forPrint />
      </PrintPortal>
      <div className="grid content-start gap-6">
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Products</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (e.target.value.trim().length < 2) setResults([]);
                }}
                placeholder="Add a product: name, SKU or barcode"
                aria-label="Search products to add"
                className="pl-11"
              />
              {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
            </div>
            {results.length > 0 && (
              <ul className="surface-muted grid max-h-64 overflow-y-auto rounded-lg p-1">
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => add(r)} className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-accent">
                      <span className="grid min-w-0">
                        <span className="truncate font-medium">{r.name}</span>
                        <span className="font-mono text-[11px] text-subtle">{r.barcode ?? r.sku}</span>
                      </span>
                      <Plus className="size-4 shrink-0 text-primary" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {lines.length === 0 ? (
              <p className="py-4 text-center text-sm text-subtle">
                {unitLines.length ? "Add products here for pack labels (same code on every label)." : "Search above to add products."}
              </p>
            ) : (
              <ul className="grid gap-2">
                {lines.map((l) => (
                  <li key={l.id} className="surface-muted flex items-center gap-2 rounded-lg p-2.5 pl-3.5">
                    <div className="grid min-w-0 flex-1">
                      <span className="truncate text-sm font-semibold">{l.name}</span>
                      <span className="font-mono text-[11px] text-subtle">{l.barcode ?? `${l.sku} (SKU)`}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon-sm" onClick={() => setQty(l.id, l.qty - 1)} aria-label={`Fewer ${l.name} labels`}>
                        <Minus />
                      </Button>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={l.qty}
                        onChange={(e) => setQty(l.id, Number(e.target.value))}
                        aria-label={`Number of ${l.name} labels`}
                        className="h-8 w-12 rounded-lg bg-transparent text-center text-sm font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      />
                      <Button variant="ghost" size="icon-sm" onClick={() => setQty(l.id, l.qty + 1)} aria-label={`More ${l.name} labels`}>
                        <Plus />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setLines((prev) => prev.filter((x) => x.id !== l.id))} aria-label={`Remove ${l.name}`}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {unitLines.length > 0 && (
          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Boxes className="size-4 text-primary" aria-hidden /> Unit barcodes
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p className="text-xs text-subtle">Every label gets its own code. Narrow the numbers to reprint only some, or set both to the same number for a single label.</p>
              <ul className="grid gap-2">
                {unitLines.map((u) => (
                  <li key={u.id} className="surface-muted grid gap-2.5 rounded-lg p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="grid min-w-0">
                        <span className="truncate text-sm font-semibold">{u.name}</span>
                        <span className="text-[11px] text-subtle">
                          {u.referenceNumber ?? "Stock on hand"} · block {formatSerialRange(u.firstSerial, u.lastSerial)} ({u.quantity})
                        </span>
                      </div>
                      <Button variant="ghost" size="icon-sm" onClick={() => setUnitLines((prev) => prev.filter((x) => x.id !== u.id))} aria-label={`Remove ${u.name} unit labels`}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 text-xs font-semibold">
                        From No.
                        <Input
                          key={u.from}
                          type="number"
                          inputMode="numeric"
                          min={u.firstSerial}
                          max={u.lastSerial}
                          defaultValue={u.from}
                          onBlur={(e) => setRange(u.id, "from", Number(e.target.value))}
                          onKeyDown={(e) => e.key === "Enter" && setRange(u.id, "from", Number(e.currentTarget.value))}
                          className="font-mono"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-semibold">
                        To No.
                        <Input
                          key={u.to}
                          type="number"
                          inputMode="numeric"
                          min={u.firstSerial}
                          max={u.lastSerial}
                          defaultValue={u.to}
                          onBlur={(e) => setRange(u.id, "to", Number(e.target.value))}
                          onKeyDown={(e) => e.key === "Enter" && setRange(u.id, "to", Number(e.currentTarget.value))}
                          className="font-mono"
                        />
                      </label>
                    </div>
                    <p className="font-mono text-[11px] text-subtle">
                      {u.to - u.from + 1} label{u.to === u.from ? "" : "s"}: {unitBarcode(u.from)}
                      {u.to > u.from ? ` … ${unitBarcode(u.to)}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
              {tooMany && (
                <Alert variant="warning">
                  {unitCount.toLocaleString("en-US")} unit labels is more than one print run can take ({MAX_LABELS_PER_PRINT.toLocaleString("en-US")}). Narrow the
                  numbers and print in parts.
                </Alert>
              )}
            </CardContent>
          </Card>
        )}

        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Sheet</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="layout">Label sheet</Label>
              <Select id="layout" value={layoutKey} onChange={(e) => setLayoutKey(e.target.value as LayoutKey)}>
                {Object.entries(LAYOUTS).map(([key, l]) => (
                  <option key={key} value={key}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="skip">Skip used labels at the start</Label>
              <Input id="skip" type="number" min={0} max={perSheet - 1} value={skipCells} onChange={(e) => setSkipCells(Math.max(0, Math.min(perSheet - 1, Number(e.target.value) || 0)))} />
              <p className="text-xs text-subtle">Reuse a part-used sheet by skipping the labels already peeled off.</p>
            </div>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="size-4 accent-[var(--primary)]" /> Show product name
            </label>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} className="size-4 accent-[var(--primary)]" /> Show price
            </label>
            {usesSku.length > 0 && (
              <Alert variant="warning">
                {usesSku.length === 1 ? "1 product has" : `${usesSku.length} products have`} no barcode, so the SKU is printed as a Code 128
                barcode. Scanners will still find it.
              </Alert>
            )}
            <Button size="lg" onClick={() => window.print()} disabled={totalLabels === 0}>
              <Printer /> Print {totalLabels} label{totalLabels === 1 ? "" : "s"} ({sheets.length} sheet{sheets.length === 1 ? "" : "s"})
            </Button>
            <p className="flex items-start gap-2 text-xs text-subtle">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              In the print dialog choose A4, margins “None” and scale 100%.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="surface min-w-0 overflow-x-auto rounded-xl p-4 sm:p-6">
        {sheets.length === 0 ? (
          <p className="py-20 text-center text-sm text-subtle">The label preview appears here.</p>
        ) : (
          // w-max + mx-auto centres the sheet when it fits and scrolls from its left edge when it
          // doesn't (justify-center would push the left side out of reach).
          <div className="mx-auto grid w-max gap-6">
            <Sheets sheets={sheets} layoutKey={layoutKey} showName={showName} showPrice={showPrice} />
          </div>
        )}
      </div>
    </div>
  );
}

function Sheets({
  sheets,
  layoutKey,
  showName,
  showPrice,
  forPrint,
}: {
  sheets: (Cell | null)[][];
  layoutKey: LayoutKey;
  showName: boolean;
  showPrice: boolean;
  forPrint?: boolean;
}) {
  const layout = LAYOUTS[layoutKey];
  const compact = layoutKey === "4x10";
  const labelHeight = (297 - layout.padY * 2) / layout.rows;
  return (
    <>
      {sheets.map((sheet, s) => (
        <div
          key={s}
          className={forPrint ? "grid bg-white text-black" : "grid bg-white text-black shadow-lg"}
          style={{
            width: "210mm",
            height: "297mm",
            padding: `${layout.padY}mm ${layout.padX}mm`,
            gridTemplateColumns: `repeat(${layout.cols}, 1fr)`,
            gridTemplateRows: `repeat(${layout.rows}, ${labelHeight}mm)`,
            breakAfter: s < sheets.length - 1 ? "page" : "auto",
            overflow: "hidden",
          }}
        >
          {sheet.map((cell, i) => (
            <div
              key={i}
              className={
                forPrint
                  ? "flex flex-col items-center justify-center overflow-hidden px-[3mm] text-center"
                  : "flex flex-col items-center justify-center overflow-hidden px-[3mm] text-center outline outline-dashed outline-black/10"
              }
            >
              {cell && (
                <>
                  {showName && (
                    <p className={compact ? "line-clamp-1 text-[7pt] leading-tight font-semibold" : "line-clamp-2 text-[8pt] leading-tight font-semibold"}>
                      {cell.name}
                    </p>
                  )}
                  <BarcodeSvg value={cell.code} compact={compact} />
                  {(showPrice || cell.serial) && (
                    <p className={compact ? "text-[8pt] font-bold" : "text-[10pt] font-bold"}>
                      {showPrice && formatMoney(cell.price)}
                      {cell.serial && <span className="font-mono text-[7pt] font-semibold">{showPrice ? " · " : ""}No. {formatSerial(cell.serial)}</span>}
                    </p>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
