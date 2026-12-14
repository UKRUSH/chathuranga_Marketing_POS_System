"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, Download, FileSpreadsheet, Info, LoaderCircle, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { mapCsv, MAX_IMPORT_ROWS, parseCsv, toCsv, type ImportColumn } from "@/lib/csv";
import type { ImportCommit, ImportPreview } from "@/lib/import-types";
import { cn } from "@/lib/utils";

type Row = Record<string, string>;
type Ready = Extract<ImportPreview, { ok: true }>;

/**
 * Spreadsheet import in three steps — template, choose file, check and import. The server
 * checks every row (preview) and checks them again before saving (commit), so nothing invalid
 * is ever saved; rows with problems are skipped.
 */
export function SpreadsheetImport({
  noun,
  columns,
  example,
  tips,
  headers,
  preview,
  commit,
  doneHref,
}: {
  /** Singular, lower case: "customer". */
  noun: string;
  columns: readonly ImportColumn[];
  example: string[][];
  tips: ReactNode[];
  /** Preview table headers (match the `cells` the server returns). */
  headers: string[];
  preview: (rows: Row[]) => Promise<ImportPreview>;
  commit: (rows: Row[]) => Promise<ImportCommit>;
  doneHref: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<Ready | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [checking, startChecking] = useTransition();
  const [importing, startImporting] = useTransition();
  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;

  function downloadTemplate() {
    const csv = toCsv([columns.map((c) => c.header), ...example]);
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: `${noun}-import-template.csv` }).click();
    URL.revokeObjectURL(url);
  }

  function reset() {
    setFileName("");
    setRows([]);
    setResult(null);
    setProblem(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    reset();
    setFileName(file.name);
    if (file.size > 5 * 1024 * 1024) return setProblem("This file is larger than 5 MB. Split it into smaller files.");
    const { rows: mapped, missing, ignored } = mapCsv(parseCsv(await file.text()), columns);
    if (missing.length) return setProblem(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template to see the expected headers.`);
    if (!mapped.length) return setProblem(`The file has a header row but no ${noun}s.`);
    if (ignored.length) toast.info(`Ignored unknown column${ignored.length > 1 ? "s" : ""}: ${ignored.join(", ")}`);
    const clean = mapped as Row[];
    setRows(clean);
    startChecking(async () => {
      const r = await preview(clean);
      if (!r.ok) return setProblem(r.error);
      setResult(r);
      setOnlyErrors(r.validCount < r.rows.length);
    });
  }

  function onImport() {
    startImporting(async () => {
      const r = await commit(rows);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message);
      router.push(doneHref);
    });
  }

  const errorCount = result ? result.rows.length - result.validCount : 0;
  const visible = result ? (onlyErrors ? result.rows.filter((r) => r.errors.length) : result.rows) : [];

  return (
    <div className="grid grid-cols-1 gap-6">
      <Card className="animate-in">
        <CardHeader>
          <CardTitle>1. Prepare the spreadsheet</CardTitle>
          <CardDescription>
            Use Excel or Google Sheets, then “Save as / Download → CSV”. Up to {MAX_IMPORT_ROWS.toLocaleString("en")} {noun}s per file.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {columns.map((c) => (
              <Badge key={c.key} variant={c.required ? "default" : "muted"}>
                {c.header}
                {c.required ? " *" : ""}
              </Badge>
            ))}
          </div>
          <ul className="grid gap-1 text-sm text-subtle">
            <li>• Columns marked * are required; the others can be left empty or left out.</li>
            {tips.map((t, i) => (
              <li key={i}>• {t}</li>
            ))}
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
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label="Choose a CSV file" data-testid="import-file" onChange={(e) => onFile(e.target.files?.[0])} />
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
            <span className="font-semibold break-all">{fileName || "Choose a CSV file or drop it here"}</span>
            <span className="text-xs text-subtle">{checking ? "Checking every row…" : "CSV (comma-separated), UTF-8"}</span>
          </button>
          {problem && <Alert variant="error">{problem}</Alert>}
        </CardContent>
      </Card>

      {result && (
        <Card className="animate-in min-w-0 overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>3. Check and import</CardTitle>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Badge variant="success">
                <CircleCheck /> {result.validCount} ready
              </Badge>
              {errorCount > 0 && (
                <Badge variant="destructive">
                  <CircleX /> {errorCount} with problems (will be skipped)
                </Badge>
              )}
            </div>
            {result.notes.map((n) => (
              <p key={n} className="flex items-start gap-2 pt-1 text-sm text-subtle">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {n}
              </p>
            ))}
            {result.truncated && <Alert variant="warning">Only the first {MAX_IMPORT_ROWS} rows are imported. Put the rest in another file.</Alert>}
          </CardHeader>

          {errorCount > 0 && (
            <div className="flex gap-2 px-5 pb-3 sm:px-6">
              <Button size="sm" variant={onlyErrors ? "secondary" : "ghost"} onClick={() => setOnlyErrors(true)}>
                Problems only
              </Button>
              <Button size="sm" variant={!onlyErrors ? "secondary" : "ghost"} onClick={() => setOnlyErrors(false)}>
                All rows
              </Button>
            </div>
          )}

          <div className="max-h-[28rem] overflow-auto border-y border-border">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH className="w-16">Line</TH>
                  {headers.map((h) => (
                    <TH key={h}>{h}</TH>
                  ))}
                  <TH>Result</TH>
                </TR>
              </THead>
              <TBody>
                {visible.map((r) => (
                  <TR key={r.line} className={cn(r.errors.length > 0 && "bg-destructive/5")}>
                    <TD className="font-mono text-xs text-subtle">{r.line}</TD>
                    {r.cells.map((cell, i) => (
                      <TD key={i} className={cn("text-sm", i === 0 && "font-medium")}>
                        {cell || <span className="text-subtle">—</span>}
                      </TD>
                    ))}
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
            <Button onClick={onImport} disabled={importing || result.validCount === 0}>
              {importing ? <LoaderCircle className="animate-spin" /> : <Upload />}
              Import {plural(result.validCount)}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
