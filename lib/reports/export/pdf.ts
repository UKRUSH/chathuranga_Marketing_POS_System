import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { BUSINESS } from "@/lib/business";
import { formatDateTime } from "@/lib/format";
import { compact, formatCell, isNumeric } from "../format";
import type { ReportResult, ReportTable } from "../types";

/**
 * Report → PDF (A4 landscape): title and filters, headline figures, a bar chart of the chart
 * data, every table (header repeated on each page, totals in bold), notes and page numbers.
 * Uses the built-in Helvetica, so text is limited to Latin characters (others print as "?").
 */

const INK = "#111827";
const MUTED = "#6b7280";
const RULE = "#d1d5db";
const HEAD_FILL = "#eef2f7";
const STRIPE = "#f8fafc";
const SERIES = ["#1e9df1", "#00b87a"]; // validated chart pair (app tokens chart-1, chart-2)
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/** Keep only what the standard PDF fonts can draw. */
const clean = (s: string) =>
  s.replace(/−/g, "-").replace(/[ ]/g, " ").replace(/[^\u0000-ÿ]/g, (ch) => (WIN_ANSI_EXTRA.includes(ch) ? ch : "?"));

/** The letterhead's header band (logo, names, address, phones), read once; null if the file is missing (the PDF prints without it). */
let letterheadCache: Buffer | null | undefined;
function letterhead(): Buffer | null {
  if (letterheadCache === undefined) {
    try {
      letterheadCache = readFileSync(path.join(process.cwd(), "public", BUSINESS.letterheadHeader));
    } catch {
      letterheadCache = null;
    }
  }
  return letterheadCache;
}

/** Letterhead navy — the rule under the heading and the band along the foot of each page. */
const NAVY = "#20286f";
/** letterhead-header.png is 2067 × 470 px. */
const LETTERHEAD_RATIO = 2067 / 470;

export function toPdf(result: ReportResult): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true, info: { Title: result.title, Author: "Chathuranga Marketing Service" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 14;

  // ---- heading: the letterhead band in the top-right corner (its navy corner on the page edge),
  // report title and subtitle on the left, then a navy rule across the page ----
  const band = letterhead();
  const bandH = 100;
  const bandW = bandH * LETTERHEAD_RATIO;
  const titleW = band ? doc.page.width - bandW - left - 12 : width;
  if (band) doc.image(band, doc.page.width - bandW, 0, { width: bandW, height: bandH });
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(17).text(clean(result.title), left, 44, { width: titleW });
  doc.fillColor(MUTED).font("Helvetica").fontSize(9).text(clean(`${result.subtitle} · printed ${formatDateTime(new Date())}`), { width: titleW });
  const ruleY = Math.max(doc.y + 6, band ? bandH + 4 : 0);
  doc.rect(left, ruleY, width, 1.5).fill(NAVY);
  doc.x = left;
  doc.y = ruleY + 12;

  // ---- headline figures ----
  if (result.figures?.length) {
    const y = doc.y;
    const w = Math.min(170, width / result.figures.length);
    result.figures.forEach((f, i) => {
      const x = left + i * w;
      doc.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(clean(f.label.toUpperCase()), x, y, { width: w - 10 });
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(12).text(clean(f.value), x, y + 11, { width: w - 10, lineBreak: false, ellipsis: true });
    });
    doc.y = y + 34;
  }

  // ---- chart: horizontal bars (top rows), stacked when there are two series ----
  if (result.chart) {
    const chart = result.chart;
    const source = result.tables[chart.table ?? 0];
    const data = source.rows.slice(0, Math.min(chart.limit ?? 12, 12));
    const totals = data.map((r) => chart.series.reduce((s, x) => s + Math.max(0, Number(r[x.key]) || 0), 0));
    const max = Math.max(...totals, 0);
    if (data.length && max > 0) {
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(10).text(clean(chart.title), left, doc.y);
      if (chart.series.length > 1) {
        let lx = left;
        const ly = doc.y + 2;
        chart.series.forEach((s, i) => {
          doc.rect(lx, ly + 1, 8, 8).fill(SERIES[i]);
          doc.fillColor(MUTED).font("Helvetica").fontSize(8).text(clean(s.label), lx + 11, ly, { lineBreak: false });
          lx += 16 + doc.widthOfString(clean(s.label)) + 14;
        });
        doc.y = ly + 14;
      }
      doc.moveDown(0.3);
      const labelW = 170;
      const valueW = 90;
      const barMax = width - labelW - valueW - 10;
      const rowH = 13;
      if (doc.y + data.length * rowH > bottom()) doc.addPage();
      let y = doc.y;
      data.forEach((r, i) => {
        doc.fillColor(INK).font("Helvetica").fontSize(8).text(clean(String(r[chart.labelKey] ?? "")), left, y + 2, { width: labelW - 8, lineBreak: false, ellipsis: true });
        let x = left + labelW;
        chart.series.forEach((s, si) => {
          const v = Math.max(0, Number(r[s.key]) || 0);
          const w = (v / max) * barMax;
          if (w > 0.5) doc.rect(x, y + 2, Math.max(1, w - (si < chart.series.length - 1 ? 1 : 0)), 9).fill(SERIES[si]);
          x += w;
        });
        doc.fillColor(MUTED).font("Helvetica").fontSize(8).text(clean(chart.format === "money" ? `Rs ${compact(totals[i])}` : compact(totals[i])), x + 6, y + 2, { lineBreak: false });
        y += rowH;
      });
      doc.y = y + 10;
    }
  }

  // ---- tables ----
  result.tables.forEach((table) => drawTable(doc, table, left, width, bottom));

  // ---- notes ----
  if (result.notes?.length) {
    if (doc.y > bottom() - 30) doc.addPage();
    doc.moveDown(0.6);
    doc.fillColor(MUTED).font("Helvetica").fontSize(7.5);
    for (const n of result.notes) doc.text(clean(`* ${n}`), left, doc.y, { width });
  }

  // ---- page numbers ----
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would make pdfkit start a new page; lift the margin briefly.
    const margin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.rect(0, doc.page.height - 8, doc.page.width, 8).fill(NAVY);
    doc.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(clean(`${BUSINESS.name} · Reg No: ${BUSINESS.regNo} · ${BUSINESS.email}`), left, doc.page.height - margin + 10, { width, lineBreak: false });
    doc.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(clean(`${result.title} · page ${i + 1} of ${range.count}`), left, doc.page.height - margin + 10, { width, align: "right", lineBreak: false });
    doc.page.margins.bottom = margin;
  }
  doc.end();
  return done;
}

function drawTable(doc: PDFKit.PDFDocument, table: ReportTable, left: number, width: number, bottom: () => number) {
  const totalWeight = table.columns.reduce((s, c) => s + (c.width ?? 1), 0);
  const widths = table.columns.map((c) => ((c.width ?? 1) / totalWeight) * width);
  const pad = 4;
  const rowH = 15;

  const header = () => {
    const y = doc.y;
    doc.rect(left, y, width, rowH + 2).fill(HEAD_FILL);
    let x = left;
    table.columns.forEach((c, i) => {
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(7.5).text(clean(c.label), x + pad, y + 4.5, { width: widths[i] - pad * 2, align: isNumeric(c.format) ? "right" : "left", lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.y = y + rowH + 2;
  };

  if (doc.y > bottom() - rowH * 4) doc.addPage();
  doc.moveDown(0.4);
  if (table.title) {
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(10).text(clean(table.title), left, doc.y);
    doc.moveDown(0.2);
  }
  header();
  if (!table.rows.length) {
    doc.fillColor(MUTED).font("Helvetica").fontSize(8.5).text(clean(table.empty ?? "No data."), left + pad, doc.y + 4);
    doc.moveDown(0.6);
    return;
  }

  const drawRow = (row: Record<string, unknown>, index: number, bold: boolean) => {
    if (doc.y + rowH > bottom()) {
      doc.addPage();
      header();
    }
    const y = doc.y;
    if (bold) doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.8).strokeColor(RULE).stroke();
    else if (index % 2 === 1) doc.rect(left, y, width, rowH).fill(STRIPE);
    let x = left;
    table.columns.forEach((c, i) => {
      const value = row[c.key] as string | number | null | undefined;
      const text = value == null || value === "" ? (bold ? "" : "—") : formatCell(value, c.format);
      doc.fillColor(INK).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(7.8).text(clean(text), x + pad, y + 4, { width: widths[i] - pad * 2, align: isNumeric(c.format) ? "right" : "left", lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.y = y + rowH;
  };
  table.rows.forEach((r, i) => drawRow(r, i, false));
  if (table.totals) drawRow(table.totals, 0, true);
  doc.moveDown(0.8);
}
