import "server-only";
import PDFDocument from "pdfkit";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BUSINESS } from "@/lib/business";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { sampleLabels } from "@/lib/sample-labels";
import type { listSamples } from "@/lib/samples";

type Rows = Awaited<ReturnType<typeof listSamples>>;
/** One line inside a table cell. */
type Piece = { t: string; bold?: boolean; muted?: boolean };

const INK = "#111827";
const MUTED = "#6b7280";
const RULE = "#d1d5db";
const HEAD_FILL = "#eef2f7";
const STRIPE = "#f8fafc";
const NAVY = "#20286f";
/** letterhead-header.png is 2067 × 470 px. */
const LETTERHEAD_RATIO = 2067 / 470;

/**
 * Sample report (A4 landscape): the letterhead band, filters and status counts, then one table
 * row per sample with every detail — the sample, the customer and how to reach them, address and
 * route, the products, the order / plan, and whether it was delivered or returned.
 */
export function samplePdf(rows: Rows, filters: Parameters<typeof listSamples>[0]) {
  const pdf = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true, info: { Title: "Sample report", Author: BUSINESS.name } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });

  // Sinhala / Tamil names need a Unicode font from the host (Helvetica draws Latin only).
  const font = process.env.SAMPLE_REPORT_FONT || "C:/Windows/Fonts/iskpota.ttf";
  // This is a host-installed font outside the application bundle.
  const unicode = existsSync(/* turbopackIgnore: true */ font);
  if (unicode) pdf.registerFont("local", font);
  const pickFont = (value: string, bold = false) => pdf.font(unicode && /[^\x00-\xff]/.test(value) ? "local" : bold ? "Helvetica-Bold" : "Helvetica");

  const left = pdf.page.margins.left;
  const width = pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;
  const bottom = () => pdf.page.height - pdf.page.margins.bottom - 14;

  // ---- heading: letterhead band top-right, title and filters on the left, navy rule ----
  const bandPath = path.join(process.cwd(), "public", BUSINESS.letterheadHeader);
  const band = existsSync(bandPath) ? readFileSync(bandPath) : null;
  const bandH = 100;
  const bandW = bandH * LETTERHEAD_RATIO;
  const titleW = band ? pdf.page.width - bandW - left - 12 : width;
  if (band) pdf.image(band, pdf.page.width - bandW, 0, { width: bandW, height: bandH });
  pdf.fillColor(INK).font("Helvetica-Bold").fontSize(17).text("Sample report", left, 44, { width: titleW });
  const filterText = [
    `${filters.from ? formatDate(filters.from) : "Beginning"} – ${filters.to ? formatDate(filters.to) : "Latest"}`,
    filters.status ? sampleLabels[filters.status as keyof typeof sampleLabels] : "All statuses",
    filters.delivered === "yes" ? "Delivered" : filters.delivered === "no" ? "Not delivered" : "",
    filters.q ? `Search: ${filters.q}` : "",
  ].filter(Boolean).join(" · ");
  pickFont(filterText).fillColor(MUTED).fontSize(9).text(`${filterText} · printed ${formatDateTime(new Date())}`, { width: titleW });
  const ruleY = Math.max(pdf.y + 6, band ? bandH + 4 : 0);
  pdf.rect(left, ruleY, width, 1.5).fill(NAVY);
  pdf.x = left;
  pdf.y = ruleY + 10;

  // ---- counts per status ----
  const counts = [["Samples", rows.length], ...Object.entries(sampleLabels).map(([key, label]) => [label, rows.filter((r) => r.sample.status === key).length]), ["Delivered", rows.filter((r) => r.sample.deliveredAt).length]] as const;
  {
    const y = pdf.y;
    const w = width / counts.length;
    counts.forEach(([label, n], i) => {
      pdf.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(String(label).toUpperCase(), left + i * w, y, { width: w - 8 });
      pdf.fillColor(INK).font("Helvetica-Bold").fontSize(12).text(String(n), left + i * w, y + 11, { width: w - 8 });
    });
    pdf.y = y + 32;
  }

  // ---- the table ----
  const columns: { label: string; w: number; cell: (r: Rows[number], i: number) => Piece[] }[] = [
    { label: "#", w: 20, cell: (_, i) => [{ t: String(i + 1), muted: true }] },
    {
      label: "Sample", w: 112, cell: ({ sample: s }) => [
        { t: `SMP-${s.number}`, bold: true },
        { t: s.packageName },
        { t: `Issued ${formatDateTime(s.issuedAt)}`, muted: true },
        { t: `by ${s.issuer}`, muted: true },
      ],
    },
    {
      label: "Customer", w: 118, cell: ({ sample: { customer: c } }) => [
        { t: c.shop || c.name, bold: true },
        ...(c.shop ? [{ t: c.name }] : []),
        { t: [c.code, c.type === "wholesale" ? "Wholesale" : c.type === "retail" ? "Retail" : c.type].filter(Boolean).join(" · "), muted: true },
      ],
    },
    {
      label: "Contact", w: 88, cell: ({ sample: { customer: c } }) => [
        { t: formatPhone(c.phone) },
        ...(c.phone2 ? [{ t: formatPhone(c.phone2) }] : []),
        { t: c.nic ? `NIC ${c.nic}` : "No NIC", muted: true },
      ],
    },
    {
      label: "Address & route", w: 130, cell: ({ sample: { customer: c } }) => [
        { t: c.address || "No address" },
        ...(c.area ? [{ t: `Area: ${c.area}`, muted: true }] : []),
        { t: c.route ? `${c.routeCode ? c.routeCode + " · " : ""}${c.route}${c.stop ? ` · stop ${c.stop}` : ""}` : "Route unassigned", muted: true },
      ],
    },
    { label: "Products", w: 124, cell: ({ sample: s }) => s.lines.map((l) => ({ t: `${l.name} × ${formatQty(l.quantity, l.unit)}` })) },
    {
      label: "Order / plan", w: 82, cell: ({ bill, plan }) => (bill || plan ? [...(bill ? [{ t: bill }] : []), ...(plan ? [{ t: plan, muted: true }] : [])] : [{ t: "None", muted: true }]),
    },
    {
      label: "Status & delivery", w: 96, cell: ({ sample: s }) => [
        { t: sampleLabels[s.status], bold: true },
        ...(s.deliveredAt
          ? [{ t: `Delivered ${formatDateTime(s.deliveredAt)}` }, { t: `to ${s.receiverName ?? "—"}`, muted: true }, ...(s.deliveredBy ? [{ t: `by ${s.deliveredBy}`, muted: true }] : [])]
          : [{ t: "Not delivered", muted: true }]),
        ...(s.completedAt ? [{ t: `${sampleLabels[s.status]} ${formatDateTime(s.completedAt)}`, muted: true }, ...(s.handler ? [{ t: `by ${s.handler}`, muted: true }] : [])] : []),
      ],
    },
  ];
  // Scale the column widths to the page.
  const scale = width / columns.reduce((t, c) => t + c.w, 0);
  const widths = columns.map((c) => c.w * scale);
  const pad = 4;
  const size = 7.6;
  const lineGap = 1;

  const header = () => {
    const y = pdf.y;
    pdf.rect(left, y, width, 17).fill(HEAD_FILL);
    let x = left;
    columns.forEach((c, i) => {
      pdf.fillColor(INK).font("Helvetica-Bold").fontSize(7.5).text(c.label, x + pad, y + 5, { width: widths[i] - pad * 2, lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    pdf.y = y + 17;
  };
  const measure = (pieces: Piece[], w: number) =>
    pieces.reduce((h, p) => h + pickFont(p.t, p.bold).fontSize(size).heightOfString(p.t || " ", { width: w, lineGap }), 0);

  header();
  if (!rows.length) {
    pdf.fillColor(MUTED).font("Helvetica").fontSize(9).text("No samples match the selected filters.", left + pad, pdf.y + 6);
  }
  rows.forEach((row, index) => {
    const cells = columns.map((c) => c.cell(row, index));
    const h = Math.max(...cells.map((p, i) => measure(p, widths[i] - pad * 2))) + pad * 2;
    if (pdf.y + h > bottom()) {
      pdf.addPage();
      header();
    }
    const y = pdf.y;
    if (index % 2 === 1) pdf.rect(left, y, width, h).fill(STRIPE);
    let x = left;
    cells.forEach((pieces, i) => {
      let cy = y + pad;
      for (const p of pieces) {
        pickFont(p.t, p.bold).fontSize(size).fillColor(p.muted ? MUTED : INK).text(p.t, x + pad, cy, { width: widths[i] - pad * 2, lineGap });
        cy = pdf.y;
      }
      x += widths[i];
    });
    pdf.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.5).strokeColor(RULE).stroke();
    pdf.x = left;
    pdf.y = y + h;
  });

  // ---- foot of each page: company line, page numbers ----
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    // Writing inside the bottom margin would make pdfkit start a new page; lift the margin briefly.
    const margin = pdf.page.margins.bottom;
    pdf.page.margins.bottom = 0;
    pdf.rect(0, pdf.page.height - 8, pdf.page.width, 8).fill(NAVY);
    pdf.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(`${BUSINESS.name} · Reg No: ${BUSINESS.regNo} · ${BUSINESS.email}`, left, pdf.page.height - margin + 10, { width, lineBreak: false });
    pdf.fillColor(MUTED).font("Helvetica").fontSize(7.5).text(`Sample report · page ${i + 1} of ${range.count}`, left, pdf.page.height - margin + 10, { width, align: "right", lineBreak: false });
    pdf.page.margins.bottom = margin;
  }
  pdf.end();
  return done;
}
