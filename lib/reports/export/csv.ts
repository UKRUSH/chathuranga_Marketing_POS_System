import "server-only";
import { toCsv } from "@/lib/csv";
import { rawCell } from "../format";
import type { ReportResult } from "../types";

/** Report → CSV (UTF-8 with BOM so Excel shows "Rs" and names correctly). Numbers stay plain. */
export function toCsvText(result: ReportResult): string {
  const lines: (string | number | null)[][] = [[result.title], [result.subtitle], []];
  result.tables.forEach((table, i) => {
    if (i > 0) lines.push([], [table.title ?? `Table ${i + 1}`]);
    lines.push(table.columns.map((c) => c.label));
    for (const row of table.rows) lines.push(table.columns.map((c) => rawCell(row[c.key] ?? null, c.format)));
    if (table.totals) lines.push(table.columns.map((c) => rawCell(table.totals![c.key] ?? null, c.format)));
  });
  return `\uFEFF${toCsv(lines)}\r\n`;
}
