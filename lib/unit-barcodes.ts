/**
 * Unit barcodes — one unique code per stock unit, shared by server and browser code.
 *
 * Every time countable stock enters the warehouse (a posted goods receipt, opening stock on a new
 * product, or labelling stock that was already on the shelf) the next free block of serial numbers
 * is reserved for it: 100 units → serials 000101–000200, say. Serials come from one counter for the
 * whole business, so two blocks never overlap, whatever the product.
 *
 * Each serial is printed as a Code 128 barcode: CMS21 + the 10-digit serial, so the code ends with
 * the unit's serial and consecutive units have consecutive codes (CMS210000000101, CMS210000000102, …).
 * Older labels carry 21 + serial (12 digits) or an EAN-13 (21 + serial + check digit); those still scan.
 * Product barcodes may not use either shape (lib/products.ts barcodeError), so the two can't collide.
 */
import { gs1CheckDigit } from "./products";

export const UNIT_BARCODE_PREFIX = "21";
const SERIAL_DIGITS = 10;
export const MAX_UNIT_SERIAL = 10 ** SERIAL_DIGITS - 1;
/** Most labels the browser renders in one print run (each label is an SVG barcode). */
export const MAX_LABELS_PER_PRINT = 1000;

/** Measured units (kg, g, l, ml) aren't counted in pieces, so they get no per-unit codes. */
const MEASURED_UNITS = new Set(["kg", "g", "l", "ml"]);

export function tracksUnitBarcodes(unit: string): boolean {
  return !MEASURED_UNITS.has(unit);
}

/** Printed in front of every unit barcode. */
export const UNIT_BARCODE_BRAND = "CMS";

/** Serial → the code that is printed (Code 128) and scanned, e.g. CMS210000000101; it ends with the serial. */
export function unitBarcode(serial: number): string {
  return UNIT_BARCODE_BRAND + UNIT_BARCODE_PREFIX + String(serial).padStart(SERIAL_DIGITS, "0");
}

/** Unit barcodes are always drawn as Code 128 (it carries the letters). */
export const UNIT_BARCODE_FORMAT = "CODE128";

/**
 * The scanned / typed code → its serial, or null when it isn't a unit barcode.
 * Accepts the current CMS code and the older ones: 12 digits, or the 13-digit EAN-13 (with its check digit).
 */
export function parseUnitBarcode(code: string): number | null {
  const c = code.trim().replace(/^CMS/i, "");
  let serial: number;
  if (/^21\d{10}$/.test(c)) serial = Number(c.slice(2));
  else if (/^21\d{11}$/.test(c) && Number(c[12]) === gs1CheckDigit(c.slice(0, 12))) serial = Number(c.slice(2, 12));
  else return null;
  return serial >= 1 ? serial : null;
}

export function isUnitBarcode(code: string): boolean {
  return parseUnitBarcode(code) !== null;
}

/** Short form for people: 000042 (at least 6 digits, more once the counter passes 999,999). */
export function formatSerial(serial: number): string {
  return String(serial).padStart(6, "0");
}

/** "000001 – 000100", or a single serial for a one-unit batch. */
export function formatSerialRange(first: number, last: number): string {
  return first === last ? formatSerial(first) : `${formatSerial(first)} – ${formatSerial(last)}`;
}

/** Blocks of serials as [first, last] pairs (compact, for shipping to the POS). */
export type SerialRanges = [number, number][];

/** Reprint newest batches first, skipping units already selected for explicit reprints. */
export function labelSerials(ranges: SerialRanges, quantity: number, selected: Set<number>): number[] {
  const serials: number[] = [];
  for (let i = ranges.length - 1; i >= 0 && serials.length < quantity; i--) {
    const [first, last] = ranges[i];
    for (let serial = first; serial <= last && serials.length < quantity; serial++) {
      if (!selected.has(serial)) serials.push(serial);
    }
  }
  return serials;
}

export function rangesContain(ranges: SerialRanges, serial: number): boolean {
  return ranges.some(([first, last]) => serial >= first && serial <= last);
}
