"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";
import { LoaderCircle, Minus, Plus, Printer, Search, Trash2, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import type { LabelProduct } from "@/lib/data/products";
import { formatMoney } from "@/lib/format";
import { barcodeFormat } from "@/lib/products";
import { searchLabelProducts } from "./actions";

/** Common A4 sticker sheets. Sizes in millimetres. */
const LAYOUTS = {
  "3x8": { label: "A4 · 3 × 8 (24 labels, 70 × 37 mm)", cols: 3, rows: 8, padY: 0.5, padX: 0 },
  "3x7": { label: "A4 · 3 × 7 (21 labels, 70 × 42 mm)", cols: 3, rows: 7, padY: 1.5, padX: 0 },
  "4x10": { label: "A4 · 4 × 10 (40 labels, 52 × 29 mm)", cols: 4, rows: 10, padY: 3.5, padX: 0 },
} as const;
type LayoutKey = keyof typeof LAYOUTS;

type Line = LabelProduct & { qty: number };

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

export function LabelDesigner({ initial }: { initial: LabelProduct[] }) {
  const [lines, setLines] = useState<Line[]>(() => initial.map((p) => ({ ...p, qty: 1 })));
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
  const cells: (Line | null)[] = [
    ...Array.from({ length: Math.min(skipCells, perSheet - 1) }, () => null),
    ...lines.flatMap((l) => Array.from({ length: l.qty }, () => l)),
  ];
  const sheets: (Line | null)[][] = [];
  for (let i = 0; i < cells.length; i += perSheet) sheets.push(cells.slice(i, i + perSheet));
  const totalLabels = lines.reduce((sum, l) => sum + l.qty, 0);
  const usesSku = lines.filter((l) => !l.barcode);

  function add(product: LabelProduct) {
    setLines((prev) => (prev.some((l) => l.id === product.id) ? prev : [...prev, { ...product, qty: 1 }]));
    setQuery("");
    setResults([]);
  }
  const setQty = (id: string, qty: number) =>
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(500, qty || 1)) } : l)));


  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[24rem_1fr]">
      {mounted &&
        createPortal(
          <div className="print-root">
            <Sheets sheets={sheets} layoutKey={layoutKey} showName={showName} showPrice={showPrice} forPrint />
          </div>,
          document.body,
        )}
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
              <ul className="glass-subtle grid max-h-64 overflow-y-auto rounded-2xl p-1">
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
              <p className="py-4 text-center text-sm text-subtle">Search above to add products.</p>
            ) : (
              <ul className="grid gap-2">
                {lines.map((l) => (
                  <li key={l.id} className="glass-subtle flex items-center gap-2 rounded-2xl p-2.5 pl-3.5">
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

      <div className="glass min-w-0 overflow-x-auto rounded-xl p-4 sm:p-6">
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
  sheets: (Line | null)[][];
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
                  <BarcodeSvg value={cell.barcode ?? cell.sku} compact={compact} />
                  {showPrice && <p className={compact ? "text-[8pt] font-bold" : "text-[10pt] font-bold"}>{formatMoney(cell.sellingPrice)}</p>}
                </>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
