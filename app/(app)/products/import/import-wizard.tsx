"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, Download, FileSpreadsheet, FolderPlus, LoaderCircle, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { mapProductCsv, MAX_IMPORT_ROWS, parseCsv, PRODUCT_IMPORT_COLUMNS, toCsv, type ProductImportRow } from "@/lib/csv";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { commitImport, previewImport, type CheckedRow } from "./actions";

type Preview = { rows: CheckedRow[]; newCategories: string[]; validCount: number; truncated: boolean };

function downloadTemplate() {
  const csv = toCsv([
    PRODUCT_IMPORT_COLUMNS.map((c) => c.header),
    ["Milo 400g Tin", "Beverages", "1450.00", "1210.00", "1400.00", "", "4792064000014", "pcs", "24", "yes", "48", "Chocolate malt drink"],
    ["Munchee Lemon Puff 200g", "Biscuits", "260", "215", "", "MLP-200", "", "pack", "36", "no", "72", ""],
  ]);
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: "product-import-template.csv" });
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportWizard() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ProductImportRow[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [showOnlyErrors, setShowOnlyErrors] = useState(false);
  const [checking, startChecking] = useTransition();
  const [importing, startImporting] = useTransition();

  function reset() {
    setFileName("");
    setRows([]);
    setPreview(null);
    setProblem(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    reset();
    setFileName(file.name);
    if (file.size > 5 * 1024 * 1024) return setProblem("This file is larger than 5 MB. Split it into smaller files.");
    const text = await file.text();
    const { rows: mapped, missing, ignored } = mapProductCsv(parseCsv(text));
    if (missing.length) return setProblem(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template to see the expected headers.`);
    if (mapped.length === 0) return setProblem("The file has a header row but no products.");
    if (ignored.length) toast.info(`Ignored unknown column${ignored.length > 1 ? "s" : ""}: ${ignored.join(", ")}`);
    setRows(mapped);
    startChecking(async () => {
      const result = await previewImport(mapped);
      if (!result.ok) return setProblem(result.error);
      setPreview(result);
      setShowOnlyErrors(result.validCount < result.rows.length);
    });
  }

  function onImport() {
    startImporting(async () => {
      const result = await commitImport(rows);
      if (!result.ok) return void toast.error(result.error);
      toast.success(
        `Imported ${result.imported} product${result.imported === 1 ? "" : "s"}` +
          (result.categoriesCreated ? `, created ${result.categoriesCreated} categor${result.categoriesCreated === 1 ? "y" : "ies"}` : "") +
          (result.skipped ? `. ${result.skipped} row${result.skipped === 1 ? " was" : "s were"} skipped.` : "."),
      );
      router.push("/products?view=table");
    });
  }

  const errorCount = preview ? preview.rows.length - preview.validCount : 0;
  const visible = preview ? (showOnlyErrors ? preview.rows.filter((r) => r.errors.length) : preview.rows) : [];

  return (
    <div className="grid gap-6">
      <Card className="animate-in">
        <CardHeader>
          <CardTitle>1. Prepare the spreadsheet</CardTitle>
          <CardDescription>
            Use Excel or Google Sheets, then “Save as / Download → CSV”. Up to {MAX_IMPORT_ROWS.toLocaleString("en")} products per file.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {PRODUCT_IMPORT_COLUMNS.map((c) => (
              <Badge key={c.key} variant={c.required ? "default" : "muted"}>
                {c.header}
                {c.required ? " *" : ""}
              </Badge>
            ))}
          </div>
          <ul className="grid gap-1 text-sm text-subtle">
            <li>• Columns marked * are required. A new category name creates that category.</li>
            <li>• Leave <span className="font-mono">sku</span> empty to auto-generate; barcodes are checked for typos.</li>
            <li>• <span className="font-mono">vat</span> is yes/no; <span className="font-mono">unit</span> is pcs, box, pack, dozen, bottle, bag, kg, g, l or ml.</li>
          </ul>
          <Button variant="outline" onClick={downloadTemplate} className="justify-self-start">
            <Download /> Download template
          </Button>
        </CardContent>
      </Card>

      <Card className="animate-in">
        <CardHeader>
          <CardTitle>2. Choose the file</CardTitle>
          <CardDescription>Nothing is saved yet — you&apos;ll see every row checked first.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label="Choose a CSV file" onChange={(e) => onFile(e.target.files?.[0])} />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void onFile(e.dataTransfer.files?.[0]);
            }}
            className="surface-muted flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            {checking ? <LoaderCircle className="size-8 animate-spin text-primary" /> : <FileSpreadsheet className="size-8 text-primary" />}
            <span className="font-semibold">{fileName || "Choose a CSV file or drop it here"}</span>
            <span className="text-xs text-subtle">{checking ? "Checking every row…" : "CSV (comma-separated), UTF-8"}</span>
          </button>
          {problem && <Alert variant="error">{problem}</Alert>}
        </CardContent>
      </Card>

      {preview && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>3. Check and import</CardTitle>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Badge variant="success">
                <CircleCheck /> {preview.validCount} ready
              </Badge>
              {errorCount > 0 && (
                <Badge variant="destructive">
                  <CircleX /> {errorCount} with problems (will be skipped)
                </Badge>
              )}
              {preview.newCategories.length > 0 && (
                <Badge variant="warning">
                  <FolderPlus /> New categories: {preview.newCategories.join(", ")}
                </Badge>
              )}
            </div>
            {preview.truncated && <Alert variant="warning">Only the first {MAX_IMPORT_ROWS} rows are imported. Put the rest in another file.</Alert>}
          </CardHeader>

          {errorCount > 0 && (
            <div className="flex gap-2 px-5 pb-3 sm:px-6">
              <Button size="sm" variant={showOnlyErrors ? "secondary" : "ghost"} onClick={() => setShowOnlyErrors(true)}>
                Problems only
              </Button>
              <Button size="sm" variant={!showOnlyErrors ? "secondary" : "ghost"} onClick={() => setShowOnlyErrors(false)}>
                All rows
              </Button>
            </div>
          )}

          <div className="max-h-[28rem] overflow-y-auto border-y border-border">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH className="w-16">Line</TH>
                  <TH>Product</TH>
                  <TH>Category</TH>
                  <TH>SKU / barcode</TH>
                  <TH className="text-right">Price</TH>
                  <TH>Result</TH>
                </TR>
              </THead>
              <TBody>
                {visible.map((r) => (
                  <TR key={r.line} className={cn(r.errors.length > 0 && "bg-destructive/5")}>
                    <TD className="font-mono text-xs text-subtle">{r.line}</TD>
                    <TD className="font-medium">{r.name || <span className="text-subtle">—</span>}</TD>
                    <TD className="text-sm">
                      {r.category}
                      {r.newCategory && r.category && (
                        <Badge variant="warning" className="ml-1.5">
                          new
                        </Badge>
                      )}
                    </TD>
                    <TD className="font-mono text-xs">
                      {r.sku ?? <span className="text-subtle">auto</span>}
                      {r.barcode && <div className="text-subtle">{r.barcode}</div>}
                    </TD>
                    <TD className="text-right tabular-nums">{r.sellingPrice != null ? formatMoney(r.sellingPrice) : "—"}</TD>
                    <TD>
                      {r.errors.length === 0 ? (
                        <Badge variant="success">Ready</Badge>
                      ) : (
                        <ul className="grid gap-0.5 text-xs font-medium text-destructive">
                          {r.errors.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 p-5 sm:px-6">
            <Button variant="ghost" onClick={reset} disabled={importing}>
              <RotateCcw /> Choose another file
            </Button>
            <Button onClick={onImport} disabled={importing || preview.validCount === 0}>
              {importing ? <LoaderCircle className="animate-spin" /> : <Upload />}
              Import {preview.validCount} product{preview.validCount === 1 ? "" : "s"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
