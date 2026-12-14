import "server-only";
import type { CellFormat, ReportResult, ReportRow } from "../types";
import { zip } from "./zip";

/**
 * Report → Excel workbook (.xlsx). One sheet per table: title, subtitle, a bold header row that
 * stays put when scrolling, real numbers with number formats (so Excel can sum them), real
 * dates, and a bold totals row.
 */

const esc = (s: string) =>
  s
    // Characters XML 1.0 can't hold.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function colName(i: number) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Style ids in styles.xml below. */
const STYLE: Record<CellFormat, number> = { text: 0, money: 2, qty: 3, int: 4, percent: 5, date: 6, datetime: 6, hours: 7 };
const BOLD_STYLE: Partial<Record<CellFormat, number>> = { money: 8, qty: 9, int: 10, percent: 11, hours: 12 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="5"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.###"/><numFmt numFmtId="166" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="167" formatCode="d mmm yyyy"/><numFmt numFmtId="168" formatCode="0.0&quot; h&quot;"/></numFmts>
<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF5"/></patternFill></fill></fills>
<borders count="2"><border/><border><top style="thin"><color rgb="FF999999"/></top></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="16">
<xf/>
<xf fontId="1" fillId="2" applyFont="1" applyFill="1"/>
<xf numFmtId="164" applyNumberFormat="1"/>
<xf numFmtId="165" applyNumberFormat="1"/>
<xf numFmtId="3" applyNumberFormat="1"/>
<xf numFmtId="166" applyNumberFormat="1"/>
<xf numFmtId="167" applyNumberFormat="1"/>
<xf numFmtId="168" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="165" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="166" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="168" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf fontId="2" applyFont="1"/>
<xf fontId="3" applyFont="1"/>
<xf fontId="1" borderId="1" applyFont="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Excel date serial for a YYYY-MM-DD (or ISO timestamp → its Colombo date). */
function excelDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(new Date(value).getTime())) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date(value));
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) ? null : t / 86_400_000 + 25569;
}

function cell(ref: string, value: unknown, format: CellFormat = "text", bold = false): string {
  if (value == null || value === "") return "";
  if (format === "date" || format === "datetime") {
    const serial = excelDate(String(value));
    if (serial != null) return `<c r="${ref}" s="6"><v>${serial}</v></c>`;
  }
  if (format !== "text" && typeof value === "number" && Number.isFinite(value)) {
    const s = bold ? (BOLD_STYLE[format] ?? 15) : STYLE[format];
    return `<c r="${ref}" s="${s}"><v>${value}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"${bold ? ' s="15"' : ""}><is><t xml:space="preserve">${esc(String(value))}</t></is></c>`;
}

function sheetXml(result: ReportResult, tableIndex: number): string {
  const table = result.tables[tableIndex];
  const rows: string[] = [];
  let r = 1;
  rows.push(`<row r="${r}"><c r="A${r}" t="inlineStr" s="13"><is><t>${esc(table.title ? `${result.title} — ${table.title}` : result.title)}</t></is></c></row>`);
  r++;
  rows.push(`<row r="${r}"><c r="A${r}" t="inlineStr" s="14"><is><t>${esc(result.subtitle)}</t></is></c></row>`);
  r += 2;
  const headerRow = r;
  rows.push(`<row r="${r}">${table.columns.map((c, i) => `<c r="${colName(i)}${r}" t="inlineStr" s="1"><is><t>${esc(c.label)}</t></is></c>`).join("")}</row>`);
  const body = (row: ReportRow, bold: boolean) => {
    r++;
    return `<row r="${r}">${table.columns.map((c, i) => cell(`${colName(i)}${r}`, row[c.key], c.format, bold)).join("")}</row>`;
  };
  for (const row of table.rows) rows.push(body(row, false));
  if (table.totals) rows.push(body(table.totals, true));
  if (tableIndex === 0 && result.notes?.length) {
    r++;
    for (const note of result.notes) {
      r++;
      rows.push(`<row r="${r}"><c r="A${r}" t="inlineStr" s="14"><is><t xml:space="preserve">${esc(note)}</t></is></c></row>`);
    }
  }
  const cols = table.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.round(Math.max(10, (c.width ?? 1) * 12, c.label.length + 2))}" customWidth="1"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData>${rows.join("")}</sheetData>
</worksheet>`;
}

export function toXlsx(result: ReportResult): Buffer {
  const used = new Set<string>();
  const names = result.tables.map((t, i) => {
    let base = (t.title ?? (i === 0 ? result.title : `Table ${i + 1}`)).replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || `Sheet${i + 1}`;
    while (used.has(base.toLowerCase())) base = `${base.slice(0, 28)} ${i + 1}`;
    used.add(base.toLowerCase());
    return base;
  });
  const files = [
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "xl/styles.xml", data: STYLES },
    ...names.map((_, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(result, i) })),
  ];
  return zip(files);
}
