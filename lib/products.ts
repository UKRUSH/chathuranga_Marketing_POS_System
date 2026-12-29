/**
 * Product helpers shared by server and browser code (no server-only imports).
 */

export const UNITS = [
  { value: "pcs", label: "Pieces (pcs)" },
  { value: "box", label: "Box" },
  { value: "pack", label: "Pack" },
  { value: "dozen", label: "Dozen" },
  { value: "bottle", label: "Bottle" },
  { value: "bag", label: "Bag" },
  { value: "kg", label: "Kilogram (kg)" },
  { value: "g", label: "Gram (g)" },
  { value: "l", label: "Litre (l)" },
  { value: "ml", label: "Millilitre (ml)" },
] as const;

export const UNIT_VALUES = UNITS.map((u) => u.value) as [string, ...string[]];

export function unitLabel(value: string): string {
  return UNITS.find((u) => u.value === value)?.label ?? value;
}

/** GS1 check digit for EAN-8 / UPC-A / EAN-13 (digits without the check digit). */
export function gs1CheckDigit(digits: string): number {
  let sum = 0;
  // Weights alternate 3,1,3,1… starting from the rightmost data digit.
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export type BarcodeFormat = "EAN13" | "EAN8" | "UPC" | "CODE128";

/** Which symbology a barcode value should be printed with. */
export function barcodeFormat(value: string): BarcodeFormat {
  // 21 + 10 digits is a unit barcode (lib/unit-barcodes.ts), printed as Code 128.
  if (/^21\d{10}$/.test(value)) return "CODE128";
  if (/^\d{13}$/.test(value)) return "EAN13";
  if (/^\d{12}$/.test(value)) return "UPC";
  if (/^\d{8}$/.test(value)) return "EAN8";
  return "CODE128";
}

/**
 * Returns an error message, or null when the barcode is acceptable.
 * Numeric 8/12/13-digit codes must carry a valid GS1 check digit (catches typos and mis-scans);
 * anything else is accepted as Code 128 (printable ASCII).
 */
export function barcodeError(value: string): string | null {
  if (!/^[\x21-\x7E]{4,48}$/.test(value)) return "Use 4–48 letters, digits or symbols without spaces";
  // [CMS] 21 + 10 or 11 digits is the unit-barcode range (lib/unit-barcodes.ts): one of those is a single unit's label.
  if (/^(CMS)?21\d{10,11}$/i.test(value)) return "That is a unit barcode (starts with 21). Scan the product's pack barcode, or generate one";
  if (/^\d{8}$|^\d{12}$|^\d{13}$/.test(value)) {
    const expected = gs1CheckDigit(value.slice(0, -1));
    if (Number(value.at(-1)) !== expected) return `Check digit is wrong (expected ${expected}) — please re-scan`;
  }
  return null;
}

/** In-store EAN-13 in the GS1 "restricted circulation" range 200–299: 200 + 9-digit number + check. */
export function inStoreEan13(sequence: number): string {
  const body = `200${String(sequence).padStart(9, "0")}`;
  return body + gs1CheckDigit(body);
}

export function skuFromSequence(sequence: number): string {
  return `PRD-${String(sequence).padStart(5, "0")}`;
}

/** "1,250.50" / "1250.5" → 1250.5. Returns NaN when not a valid amount. */
export function parseMoney(input: string): number {
  const cleaned = input.replace(/[,\s]/g, "").replace(/^rs\.?/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

/** Units that can be sold in fractions (up to 3 decimals). Everything else is whole units. */
export const FRACTIONAL_UNITS = new Set(["kg", "l"]);

export function allowsFraction(unit: string): boolean {
  return FRACTIONAL_UNITS.has(unit);
}

/** Rounds to the 3 decimals stored in the database (avoids 0.1 + 0.2 style drift). */
/** Column total for a printed table — summed only when every row has the same unit (kg + pcs means nothing), otherwise "". */
export function qtyTotal<T>(rows: T[], qty: (row: T) => number, unit: (row: T) => string): string {
  if (rows.length === 0 || new Set(rows.map(unit)).size > 1) return "";
  return formatQty(roundQty(rows.reduce((sum, row) => sum + qty(row), 0)), unit(rows[0]));
}

export function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Parses a quantity typed by a user. Returns NaN when invalid for the unit
 * (decimals only for kg / l, at most 3 of them). Signed values are allowed when `signed`.
 */
export function parseQuantity(input: string, unit: string, { signed = false } = {}): number {
  const cleaned = input.replace(/[,\s]/g, "");
  const pattern = allowsFraction(unit)
    ? signed
      ? /^[+-]?\d+(\.\d{1,3})?$/
      : /^\d+(\.\d{1,3})?$/
    : signed
      ? /^[+-]?\d+$/
      : /^\d+$/;
  if (!pattern.test(cleaned)) return Number.NaN;
  return roundQty(Number(cleaned));
}

const qtyFmt = new Intl.NumberFormat("en-LK", { maximumFractionDigits: 3 });

export function formatQty(value: number | null | undefined, unit?: string): string {
  if (value == null || Number.isNaN(value)) return "—";
  return unit ? `${qtyFmt.format(value)} ${unit}` : qtyFmt.format(value);
}
