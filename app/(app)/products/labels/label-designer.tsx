"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { PrintPortal } from "@/components/print-portal";
import JsBarcode from "jsbarcode";
import Link from "next/link";
import { Boxes, LoaderCircle, Minus, Plus, Printer, Search, Trash2, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import type { LabelProduct } from "@/lib/data/products";
import type { LabelBatch } from "@/lib/data/unit-barcodes";
import { formatMoney } from "@/lib/format";
import { barcodeFormat } from "@/lib/products";
import { formatSerial, formatSerialRange, labelSerials, MAX_LABELS_PER_PRINT, tracksUnitBarcodes, unitBarcode } from "@/lib/unit-barcodes";
import { searchLabelProducts } from "./actions";

/** One print page is one roll row or one A4 sheet. Sizes in millimetres. */
const LAYOUTS = {
  roll: { label: "Roll · 38 × 25 mm (2 across)", cols: 2, rows: 1, padY: 0, padX: 0 },
  "3x8": { label: "A4 · 3 × 8 (24 labels, 70 × 37 mm)", cols: 3, rows: 8, padY: 0.5, padX: 0 },
  "3x7": { label: "A4 · 3 × 7 (21 labels, 70 × 42 mm)", cols: 3, rows: 7, padY: 1.5, padX: 0 },
  "4x10": { label: "A4 · 4 × 10 (40 labels, 52 × 29 mm)", cols: 4, rows: 10, padY: 3.5, padX: 0 },
} as const;
type LayoutKey = keyof typeof LAYOUTS;

type Line = LabelProduct & { qty: number };
const usesUnits = (line: Line) => line.qty > 1 && tracksUnitBarcodes(line.unit);
/** A block of unit barcodes: one label per serial from `from` to `to` (within the block). */
type UnitLine = LabelBatch & { from: number; to: number };
/** What one printed label shows. */
type Cell = { name: string; code: string; price: number; serial?: number };

function BarcodeSvg({ value, compact, roll }: { value: string; compact: boolean; roll: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const options = {
      displayValue: !roll,
      width: compact ? 1.3 : 1.6,
      height: compact ? 26 : 36,
      fontSize: compact ? 10 : 12,
      margin: 0,
      textMargin: 1,
      background: "transparent",
    };
    try {
      JsBarcode(ref.current, value, { ...options, format: barcodeFormat(value) });
    } catch {
      // Invalid for the symbology: fall back to Code 128, which accepts any printable ASCII.
      JsBarcode(ref.current, value, { ...options, format: "CODE128", width: 1.2, fontSize: 10 });
    }
  }, [value, compact, roll]);
  if (roll) {
    return (
      <>
        <svg ref={ref} preserveAspectRatio="none" className="block min-h-0 w-full flex-1 max-h-[17mm]" aria-label={`Barcode ${value}`} />
        <p className="shrink-0 font-mono text-[7pt] leading-tight">{/^\d+$/.test(value) ? `CMS${value}` : value}</p>
      </>
    );
  }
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
  const [layoutKey, setLayoutKey] = useState<LayoutKey>("roll");
  const [rollWidth, setRollWidth] = useState(83);
  const [gap, setGap] = useState(3);
  // Measured from the two printed columns. Keep the preview centered on the sticker.
  const [printOffsets, setPrintOffsets] = useState([-3.5, -2.5]);
  const [shiftY, setShiftY] = useState(2.5);
  const roll = layoutKey === "roll";
  const [showPrice, setShowPrice] = useState(false);
  const [showName, setShowName] = useState(false);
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
  const invalidRoll = roll && (gap < 0 || rollWidth < 76 + gap);
  const paper = roll
    ? { width: Math.max(rollWidth, 76 + Math.max(0, gap)), height: 25, gap: Math.max(0, gap), printOffsets, shiftY }
    : { width: 210, height: 297, gap: 0 };
  const perSheet = layout.cols * layout.rows;
  const unitCount = unitLines.reduce((sum, u) => sum + (u.to - u.from + 1), 0);
  const totalLabels = lines.reduce((sum, l) => sum + l.qty, unitCount);
  const tooMany = totalLabels > MAX_LABELS_PER_PRINT;
  const selected = new Set<number>();
  const shortages = new Map<string, number>();
  const cells: (Cell | null)[] = [];
  if (!tooMany && totalLabels) {
    for (const u of unitLines) {
      for (let serial = u.from; serial <= u.to; serial++) selected.add(serial);
    }
    for (let i = 0; i < Math.min(skipCells, perSheet - 1); i++) cells.push(null);
    for (const line of lines) {
      const label = { name: line.name, price: line.sellingPrice };
      if (usesUnits(line)) {
        const serials = labelSerials(line.ranges, line.qty, selected);
        if (serials.length < line.qty) shortages.set(line.id, serials.length);
        for (const serial of serials) cells.push({ ...label, code: unitBarcode(serial) });
      } else {
        for (let i = 0; i < line.qty; i++) cells.push({ ...label, code: line.barcode ?? line.sku });
      }
    }
    for (const u of unitLines) {
      for (let serial = u.from; serial <= u.to; serial++) {
        cells.push({ name: u.name, code: unitBarcode(serial), price: u.sellingPrice, serial });
      }
    }
  }
  const sheets: (Cell | null)[][] = [];
  if (!shortages.size) {
    for (let i = 0; i < cells.length; i += perSheet) sheets.push(cells.slice(i, i + perSheet));
  }
  const usesSku = lines.filter((l) => !usesUnits(l) && !l.barcode);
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
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(500, Math.round(qty) || 1)) } : l)));


  return (
    <div className="grid gap-6 xl:grid-cols-[24rem_1fr]">
      <PrintPortal>
        {/* Set the first page size too. Switching from A4 to a named page at the portal can leave an empty page. */}
        {roll && (
          <style>{`@media print {
            @page { size: ${paper.width}mm ${paper.height}mm !important; margin: 0 }
            html, body, .print-root { margin: 0; padding: 0; height: auto; min-height: 0 !important; }
          }`}</style>
        )}
        <Sheets sheets={sheets} paper={paper} layoutKey={layoutKey} showName={showName} showPrice={showPrice} forPrint />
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
                Search above to add products.
              </p>
            ) : (
              <ul className="grid gap-2">
                {lines.map((l) => (
                  <li key={l.id} className="surface-muted flex items-center gap-2 rounded-lg p-2.5 pl-3.5">
                    <div className="grid min-w-0 flex-1">
                      <span className="truncate text-sm font-semibold">{l.name}</span>
                      <span className="font-mono text-[11px] text-subtle">{usesUnits(l) ? "Unique unit barcodes" : l.barcode ?? `${l.sku} (SKU)`}</span>
                      {shortages.has(l.id) && (
                        <span className="text-xs text-destructive">
                          Only {shortages.get(l.id)} distinct unit codes available. Reduce quantity or{" "}
                          <Link className="underline" href={`/products/${l.id}`}>check restocks and unit barcodes</Link>.
                        </span>
                      )}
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
            </CardContent>
          </Card>
        )}

        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Label settings</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="layout">Paper format</Label>
              <Select id="layout" value={layoutKey} onChange={(e) => {
                const next = e.target.value as LayoutKey;
                if (roll !== (next === "roll")) {
                  setShowName(next !== "roll");
                  setShowPrice(next !== "roll");
                }
                setSkipCells(0);
                setLayoutKey(next);
              }}>
                {Object.entries(LAYOUTS).map(([key, l]) => (
                  <option key={key} value={key}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </div>
            {roll && (
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-xs font-semibold">Roll width (mm)
                  <Input type="number" min={76 + gap} step="0.1" value={rollWidth} onChange={(e) => setRollWidth(Number(e.target.value))} />
                </label>
                <label className="grid gap-1 text-xs font-semibold">Column gap (mm)
                  <Input type="number" min={0} step="0.1" value={gap} onChange={(e) => setGap(Number(e.target.value))} />
                </label>
                {invalidRoll && <p className="col-span-2 text-xs text-destructive">Use a non-negative gap and a roll at least 76 mm plus the gap wide.</p>}
                {printOffsets.map((offset, column) => (
                  <label key={column} className="grid gap-1 text-xs font-semibold">
                    {column === 0 ? "Left" : "Right"} label alignment
                    <input type="range" min="-4" max="4" step="0.25" value={offset} onChange={(e) => {
                      const value = Number(e.target.value);
                      setPrintOffsets((prev) => prev.map((x, i) => i === column ? value : x));
                    }} />
                    <span>{offset === 0 ? "No correction" : `${Math.abs(offset)} mm ${offset < 0 ? "left" : "right"}`}</span>
                  </label>
                ))}
                <p className="col-span-2 text-xs text-subtle">Alignment corrections apply only when printing.</p>
                <label className="grid gap-1 text-xs font-semibold">Vertical (mm)
                  <input type="range" min="-2.5" max="2.5" step="0.25" value={shiftY} onChange={(e) => setShiftY(Number(e.target.value))} />
                  <span>{shiftY === 0 ? "Centered" : `${Math.abs(shiftY)} mm ${shiftY < 0 ? "up" : "down"}`}</span>
                </label>
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="skip">Skip used labels at the start</Label>
              <Input id="skip" type="number" min={0} max={perSheet - 1} value={skipCells} onChange={(e) => setSkipCells(Math.max(0, Math.min(perSheet - 1, Number(e.target.value) || 0)))} />
              <p className="text-xs text-subtle">{roll ? "Set to 1 to start on the right label." : "Reuse a part-used sheet by skipping the labels already peeled off."}</p>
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
            {tooMany && <Alert variant="warning">Print at most {MAX_LABELS_PER_PRINT} labels at a time. Reduce quantities or narrow the serial range.</Alert>}
            <Button size="lg" onClick={() => window.print()} disabled={!sheets.length || invalidRoll}>
              <Printer /> Print {totalLabels} label{totalLabels === 1 ? "" : "s"} ({sheets.length} {roll ? "row" : "sheet"}{sheets.length === 1 ? "" : "s"})
            </Button>
            <p className="flex items-start gap-2 text-xs text-subtle">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {roll
                ? `Each print page is ${paper.width} × 25 mm for two labels. For a PDF, use Chrome’s “Save as PDF”.`
                : "Choose A4 paper."} Set margins to “None” and scale to 100%.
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
          <div className={roll ? "mx-auto grid w-max gap-[3mm] bg-gray-200 py-[3mm]" : "mx-auto grid w-max gap-6"}>
            <Sheets sheets={sheets} paper={paper} layoutKey={layoutKey} showName={showName} showPrice={showPrice} />
          </div>
        )}
      </div>
    </div>
  );
}

function Sheets({
  sheets,
  paper,
  layoutKey,
  showName,
  showPrice,
  forPrint,
}: {
  sheets: (Cell | null)[][];
  paper: { width: number; height: number; gap: number; printOffsets?: number[]; shiftY?: number };
  layoutKey: LayoutKey;
  showName: boolean;
  showPrice: boolean;
  forPrint?: boolean;
}) {
  const layout = LAYOUTS[layoutKey];
  const roll = layoutKey === "roll";
  const compact = roll || layoutKey === "4x10";
  const labelHeight = (paper.height - layout.padY * 2) / layout.rows;
  const verticalOffset = forPrint ? paper.shiftY ?? 0 : 0;
  return (
    <>
      {sheets.map((sheet, s) => (
        <div
          key={s}
          className={roll ? "grid justify-center text-black" : forPrint ? "grid bg-white text-black" : "grid bg-white text-black shadow-lg"}
          style={{
            width: `${paper.width}mm`,
            height: `${paper.height}mm`,
            columnGap: `${paper.gap}mm`,
            breakInside: "avoid",
            padding: `${layout.padY}mm ${layout.padX}mm`,
            gridTemplateColumns: roll ? "repeat(2, 38mm)" : `repeat(${layout.cols}, 1fr)`,
            gridTemplateRows: `repeat(${layout.rows}, ${labelHeight}mm)`,
            breakAfter: s < sheets.length - 1 ? "page" : "auto",
            overflow: "hidden",
          }}
        >
          {(roll && sheet.length === 1 ? [...sheet, null] : sheet).map((cell, i) => (
            <div
              key={i}
              style={roll ? {
                // Shift the content within the label without changing the feed length or column pitch.
                paddingInlineStart: `${4 + (forPrint ? paper.printOffsets?.[i] ?? 0 : 0)}mm`,
                paddingInlineEnd: `${4 - (forPrint ? paper.printOffsets?.[i] ?? 0 : 0)}mm`,
                paddingBlock: `${2.5 + verticalOffset}mm ${2.5 - verticalOffset}mm`,
              } : undefined}
              className={
                roll
                  ? "flex flex-col items-center justify-center gap-[0.3mm] overflow-hidden rounded-[1mm] bg-white text-center"
                  : forPrint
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
                  <BarcodeSvg value={cell.code} compact={compact} roll={roll} />
                  {(showPrice || cell.serial) && (
                    <p className={roll ? "shrink-0 text-[7pt] leading-tight font-bold" : compact ? "text-[8pt] font-bold" : "text-[10pt] font-bold"}>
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
