/** Cell formatting for screen, CSV, Excel and PDF (shared by server and browser code). */
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import type { CellFormat, CellValue } from "./types";

const intFmt = new Intl.NumberFormat("en-LK", { maximumFractionDigits: 0 });

/** Human text for a cell (screen and PDF). */
export function formatCell(value: CellValue, format: CellFormat = "text"): string {
  if (value == null || value === "") return "—";
  switch (format) {
    case "money":
      return formatMoney(Number(value));
    case "qty":
      return formatQty(Number(value));
    case "int":
      return intFmt.format(Number(value));
    case "percent":
      return `${(Math.round(Number(value) * 10) / 10).toFixed(1)}%`;
    case "date":
    case "datetime": {
      const d = new Date(String(value));
      if (Number.isNaN(d.getTime())) return String(value);
      return format === "date" ? formatDate(d) : formatDateTime(d);
    }
    case "hours":
      return `${(Math.round(Number(value) * 10) / 10).toFixed(1)} h`;
    default:
      return String(value);
  }
}

/** Plain value for CSV (numbers stay numbers so Excel can add them up). */
export function rawCell(value: CellValue, format: CellFormat = "text"): string {
  if (value == null) return "";
  if (format === "money") return Number(value).toFixed(2);
  if (format === "percent" || format === "hours") return (Math.round(Number(value) * 10) / 10).toFixed(1);
  if (format === "qty" || format === "int") return String(Math.round(Number(value) * 1000) / 1000);
  if (format === "date") return String(value).slice(0, 10);
  return String(value);
}

export const isNumeric = (format: CellFormat = "text") => format === "money" || format === "qty" || format === "int" || format === "percent" || format === "hours";

/** Compact axis label: 950 / 12K / 1.2M. */
export function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 10_000) return `${Math.round(n / 1000)}K`;
  return intFmt.format(n);
}
