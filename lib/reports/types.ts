/** Report shapes shared by the report pages (server), the chart and the exporters. */

export type CellFormat = "text" | "money" | "qty" | "int" | "percent" | "date" | "datetime" | "hours";

export type ReportColumn = {
  key: string;
  label: string;
  format?: CellFormat;
  /** Relative width in the PDF (default 1; text columns usually 2–3). */
  width?: number;
};

export type CellValue = string | number | null;
export type ReportRow = Record<string, CellValue>;

export type ReportTable = {
  title?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
  empty?: string;
};

export type ReportChart = {
  /** "bar" = horizontal bars for categories; "column" = vertical columns for periods. */
  kind: "bar" | "column";
  title: string;
  labelKey: string;
  /** One series = one hue and no legend; two series are stacked with a legend. */
  series: { key: string; label: string }[];
  format: CellFormat;
  /** Which table the chart reads (default 0). */
  table?: number;
  /** Most rows shown (the table always has all of them). */
  limit?: number;
};

export type ReportResult = {
  title: string;
  /** e.g. "1 Dec 2026 – 14 Dec 2026 · Malabe Route" */
  subtitle: string;
  tables: ReportTable[];
  chart?: ReportChart;
  /** Small print: how the numbers are worked out. */
  notes?: string[];
  /** Headline figures shown above the chart. */
  figures?: { label: string; value: string }[];
};

export type ReportSection = "Sales" | "Inventory" | "Delivery" | "Financial";

/** A filter control a report offers (rendered as one row of controls). */
export type FilterSpec =
  | { kind: "range" }
  | { kind: "date" }
  | { kind: "select"; name: ParamName; label: string; options: { value: string; label: string }[] };

export type ParamName = "group" | "team" | "category" | "area" | "vehicle" | "stock" | "days" | "status";

export type ReportParams = {
  from: string;
  to: string;
  group: string;
  team: string;
  category: string;
  area: string;
  vehicle: string;
  stock: string;
  days: string;
  status: string;
};
