"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import JsBarcode from "jsbarcode";
import { Barcode, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { formatSerial, formatSerialRange, UNIT_BARCODE_FORMAT, unitBarcode } from "@/lib/unit-barcodes";
import { cn } from "@/lib/utils";

/** One block of unit barcodes (the units of one goods receipt line). */
export type BarcodeBlock = { id: string; firstSerial: number; lastSerial: number };
/** What each label shows besides its barcode. */
export type BarcodeProduct = { name: string; sellingPrice: number };

const PAGE_SIZE = 30;

const labelsHref = (blockId: string, from?: number, to?: number) =>
  `/products/labels?batch=${blockId}${from != null ? `&from=${from}` : ""}${to != null ? `&to=${to}` : ""}`;

function UnitBarcodeImage({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const options = { width: 1.4, height: 34, fontSize: 11, margin: 0, textMargin: 1, background: "transparent", lineColor: "#000" };
    JsBarcode(ref.current, code, { ...options, format: UNIT_BARCODE_FORMAT });
  }, [code]);
  return <svg ref={ref} className="mx-auto block h-auto max-w-full" aria-label={`Barcode ${code}`} />;
}

/** "Barcodes" button on a goods-received movement: shows that delivery's unit barcodes and prints them. */
export function MovementBarcodes({
  block,
  product,
  reference,
  canPrint,
}: {
  block: BarcodeBlock;
  product: BarcodeProduct;
  reference: string;
  canPrint: boolean;
}) {
  const [open, setOpen] = useState(false);
  const count = block.lastSerial - block.firstSerial + 1;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} className="h-7 px-2 text-xs">
        <Barcode /> Barcodes ({count})
      </Button>
      {open && <BarcodeDialog block={block} product={product} reference={reference} canPrint={canPrint} onClose={() => setOpen(false)} />}
    </>
  );
}

function BarcodeDialog({
  block,
  product,
  reference,
  canPrint,
  onClose,
}: {
  block: BarcodeBlock;
  product: BarcodeProduct;
  reference: string;
  canPrint: boolean;
  onClose: () => void;
}) {
  const count = block.lastSerial - block.firstSerial + 1;
  const pages = Math.ceil(count / PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const start = block.firstSerial + (page - 1) * PAGE_SIZE;
  const serials = Array.from({ length: Math.min(PAGE_SIZE, block.lastSerial - start + 1) }, (_, i) => start + i);

  const a = Number(from);
  const b = to.trim() === "" ? a : Number(to);
  const rangeValid =
    from.trim() !== "" && Number.isInteger(a) && Number.isInteger(b) && a >= block.firstSerial && b >= a && b <= block.lastSerial;

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Unit barcodes · ${reference}`}
      description={`${count.toLocaleString("en-US")} unit${count === 1 ? "" : "s"}: serials ${formatSerialRange(block.firstSerial, block.lastSerial)}.`}
      className="max-w-2xl"
    >
      {canPrint && (
        <div className="grid gap-3">
          <Link href={labelsHref(block.id)} className={buttonVariants({ className: "justify-self-start" })}>
            <Printer /> Print all {count.toLocaleString("en-US")} labels
          </Link>
          <div className="surface-muted flex flex-wrap items-end gap-2 rounded-lg p-3">
            <label className="grid gap-1">
              <span className="text-[11px] font-semibold text-subtle">From serial</span>
              <Input value={from} onChange={(e) => setFrom(e.target.value)} inputMode="numeric" placeholder={String(block.firstSerial)} className="h-9 w-28 tabular-nums" />
            </label>
            <label className="grid gap-1">
              <span className="text-[11px] font-semibold text-subtle">To serial</span>
              <Input value={to} onChange={(e) => setTo(e.target.value)} inputMode="numeric" placeholder={String(block.lastSerial)} className="h-9 w-28 tabular-nums" />
            </label>
            {rangeValid ? (
              <Link href={labelsHref(block.id, a, b)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Printer /> Print {b - a + 1}
              </Link>
            ) : (
              <span className={cn("mb-2 text-xs", from.trim() ? "text-destructive" : "text-subtle")}>
                {from.trim() ? `Use serials ${block.firstSerial}–${block.lastSerial}.` : "Or print only some of them."}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Each card looks like the printed label: name, barcode, price. */}
      <ul className="grid max-h-[50vh] grid-cols-2 gap-3 overflow-y-auto p-0.5 sm:grid-cols-3">
        {serials.map((serial) => (
          <li key={serial} className="group relative">
            <div className="flex aspect-[70/42] flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md bg-white px-3 py-2 text-center text-black shadow-sm ring-1 ring-black/10">
              <p className="line-clamp-1 w-full text-[11px] leading-tight font-semibold">{product.name}</p>
              <UnitBarcodeImage code={unitBarcode(serial)} />
              <p className="text-[13px] leading-tight font-bold">
                {formatMoney(product.sellingPrice)}
              </p>
            </div>
            {canPrint && (
              <Link
                href={labelsHref(block.id, serial, serial)}
                className={buttonVariants({
                  variant: "outline",
                  size: "icon-sm",
                  className: "absolute top-1 right-1 bg-background opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100",
                })}
                aria-label={`Print label ${formatSerial(serial)}`}
                title="Print this label"
              >
                <Printer />
              </Link>
            )}
          </li>
        ))}
      </ul>

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-subtle tabular-nums">
            {formatSerial(start)} – {formatSerial(serials[serials.length - 1])} · page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
