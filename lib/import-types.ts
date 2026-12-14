/** Shapes shared by the spreadsheet import screens (customers, employees). Client-safe. */

export type ImportPreviewRow = { line: number; cells: string[]; errors: string[] };

export type ImportPreview =
  | { ok: true; rows: ImportPreviewRow[]; validCount: number; truncated: boolean; notes: string[] }
  | { ok: false; error: string };

export type ImportCommit = { ok: true; imported: number; skipped: number; message: string } | { ok: false; error: string };

/** Excel drops the leading zero of phone numbers stored as numbers (771234567 → 0771234567). */
export function fixSpreadsheetPhone(value: string | undefined): string {
  const v = (value ?? "").trim();
  return /^[1-9]\d{8}$/.test(v.replace(/[\s-]/g, "")) ? `0${v.replace(/[\s-]/g, "")}` : v;
}
