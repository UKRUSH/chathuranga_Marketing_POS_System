/**
 * Minimal RFC 4180 CSV reader/writer (quoted fields, embedded commas/quotes/newlines, CRLF,
 * Excel's UTF-8 BOM). Shared by browser and server code.
 */

export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === "") inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop completely empty lines (e.g. trailing newline, blank rows from Excel).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function escapeCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map((v) => escapeCell(v == null ? "" : String(v))).join(",")).join("\r\n");
}

export const MAX_IMPORT_ROWS = 1000;

/** Product import columns, in template order, with accepted header spellings. */
export const PRODUCT_IMPORT_COLUMNS = [
  { key: "name", header: "name", aliases: ["product", "product name", "item"], required: true },
  { key: "category", header: "category", aliases: ["category name"], required: true },
  { key: "sellingPrice", header: "selling_price", aliases: ["price", "selling price", "sale price"], required: true },
  { key: "costPrice", header: "cost_price", aliases: ["cost", "cost price", "buying price"], required: false },
  { key: "minSellingPrice", header: "min_selling_price", aliases: ["min price", "minimum price", "lowest price"], required: false },
  { key: "sku", header: "sku", aliases: ["code", "item code", "product code"], required: false },
  { key: "barcode", header: "barcode", aliases: ["ean", "upc"], required: false },
  { key: "unit", header: "unit", aliases: ["uom"], required: false },
  { key: "packSize", header: "pack_size", aliases: ["pack size", "per pack", "case qty"], required: false },
  { key: "vat", header: "vat", aliases: ["tax", "taxable", "vat applicable"], required: false },
  { key: "reorderLevel", header: "reorder_level", aliases: ["reorder level", "min stock", "low stock level"], required: false },
  { key: "description", header: "description", aliases: ["notes", "details"], required: false },
] as const;

export type ProductImportKey = (typeof PRODUCT_IMPORT_COLUMNS)[number]["key"];
export type ProductImportRow = Partial<Record<ProductImportKey, string>>;

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\s]+/g, " ");

export type ImportColumn = { key: string; header: string; aliases: readonly string[]; required: boolean };

/** Maps a parsed CSV (first row = headers) to row objects. Returns unknown/missing headers too. */
export function mapCsv<K extends string>(
  table: string[][],
  columns: readonly { key: K; header: string; aliases: readonly string[]; required: boolean }[],
): { rows: Partial<Record<K, string>>[]; missing: string[]; ignored: string[] } {
  const [header = [], ...body] = table;
  const indexOf = new Map<K, number>();
  const ignored: string[] = [];
  header.forEach((h, i) => {
    const col = columns.find((c) => norm(c.header) === norm(h) || c.aliases.some((a) => norm(a) === norm(h)));
    if (col && !indexOf.has(col.key)) indexOf.set(col.key, i);
    else if (h.trim()) ignored.push(h.trim());
  });
  const missing = columns.filter((c) => c.required && !indexOf.has(c.key)).map((c) => c.header);
  const rows = body.map((cells) => {
    const row: Partial<Record<K, string>> = {};
    for (const [key, i] of indexOf) row[key] = (cells[i] ?? "").trim();
    return row;
  });
  return { rows, missing, ignored };
}

export function mapProductCsv(table: string[][]) {
  return mapCsv(table, PRODUCT_IMPORT_COLUMNS) as { rows: ProductImportRow[]; missing: string[]; ignored: string[] };
}

/** Customer import columns (Part 10 — data import at launch). */
export const CUSTOMER_IMPORT_COLUMNS = [
  { key: "name", header: "name", aliases: ["contact", "contact name", "customer", "customer name"], required: true },
  { key: "businessName", header: "business_name", aliases: ["business", "shop", "shop name", "company"], required: false },
  { key: "phone", header: "phone", aliases: ["mobile", "phone number", "telephone", "tel"], required: true },
  { key: "phone2", header: "phone2", aliases: ["phone 2", "second phone", "other phone"], required: false },
  { key: "address", header: "address", aliases: ["delivery address"], required: false },
  { key: "area", header: "area", aliases: ["route", "area name", "town"], required: false },
  { key: "type", header: "type", aliases: ["customer type"], required: false },
  { key: "creditLimit", header: "credit_limit", aliases: ["credit", "credit limit", "limit"], required: false },
  { key: "notes", header: "notes", aliases: ["note", "remarks"], required: false },
] as const;
export type CustomerImportRow = Partial<Record<(typeof CUSTOMER_IMPORT_COLUMNS)[number]["key"], string>>;

/** Employee import columns. Logins are not imported — they are created one by one with a temporary password. */
export const EMPLOYEE_IMPORT_COLUMNS = [
  { key: "fullName", header: "full_name", aliases: ["name", "employee", "employee name", "full name"], required: true },
  { key: "designation", header: "designation", aliases: ["position", "job", "job title", "title"], required: true },
  { key: "phone", header: "phone", aliases: ["mobile", "phone number", "telephone"], required: true },
  { key: "nic", header: "nic", aliases: ["nic number", "id", "id number", "national id"], required: false },
  { key: "email", header: "email", aliases: ["e-mail", "email address"], required: false },
  { key: "address", header: "address", aliases: [], required: false },
  { key: "joinedOn", header: "joined_on", aliases: ["joined", "join date", "date joined", "start date"], required: false },
  { key: "notes", header: "notes", aliases: ["note", "remarks"], required: false },
] as const;
export type EmployeeImportRow = Partial<Record<(typeof EMPLOYEE_IMPORT_COLUMNS)[number]["key"], string>>;

/** Accepts 2026-12-14, 14/12/2026 or 14-12-2026 (day first, as written in Sri Lanka). */
export function normaliseDate(value: string): string {
  const v = value.trim();
  const dmy = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return v;
}
