/**
 * Unit barcodes — one unique code per stock unit, shared by server and browser code.
 *
 * Every time countable stock enters the warehouse (a posted goods receipt, opening stock on a new
 * product, or labelling stock that was already on the shelf) the next free block of serial numbers
 * is reserved for it: 100 units → serials 000101–000200, say. Serials come from one counter for the
 * whole business, so two blocks never overlap, whatever the product.
 *
 * Each serial is printed as an EAN-13 in the GS1 "restricted circulation" range (20–29 is reserved
 * for in-store use and never appears on manufacturers' packs): 21 + 10-digit serial + check digit.
 * In-store *product* barcodes use 200…, so the two can't collide.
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

/** Serial → the 13-digit code that is printed and scanned. */
export function unitBarcode(serial: number): string {
  const body = UNIT_BARCODE_PREFIX + String(serial).padStart(SERIAL_DIGITS, "0");
  return body + gs1CheckDigit(body);
}

/** The scanned / typed code → its serial, or null when it isn't a valid unit barcode. */
export function parseUnitBarcode(code: string): number | null {
  const c = code.trim();
  if (!/^21\d{11}$/.test(c)) return null;
  if (Number(c[12]) !== gs1CheckDigit(c.slice(0, 12))) return null;
  const serial = Number(c.slice(2, 12));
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
