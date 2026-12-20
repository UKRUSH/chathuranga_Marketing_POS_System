"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { ClipboardList, Search, Send } from "lucide-react";
import { toast } from "sonner";
import { DocFacts, DocFooter, DocHeader, DocSignatures } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatQty, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { initialFormState } from "@/lib/validation";
import { submitStockTake } from "../adjustments/actions";

export type SheetRow = { id: string; name: string; sku: string; barcode: string | null; unit: string; categoryName: string; onHand: number };

export function StockTakeForm({ rows, scope, printedAt }: { rows: SheetRow[]; scope: string; printedAt: string }) {
  // Every input here is controlled, so React's post-submit form reset doesn't lose the counts.
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<"count_correction" | "opening_stock">("count_correction");
  const [notes, setNotes] = useState("");
  const [filter, setFilter] = useState("");
  const [state, formAction, pending] = useActionState(submitStockTake, initialFormState);

  useEffect(() => {
    if (state.status === "success" && state.message) toast.success(state.message);
  }, [state]);

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? rows.filter((r) => r.name.toLowerCase().includes(f) || r.sku.toLowerCase().includes(f) || r.barcode?.includes(f)) : rows;
  }, [rows, filter]);

  const entered = Object.entries(counts).filter(([, v]) => v.trim() !== "");
  const differences = entered.filter(([id, v]) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return false;
    const n = parseQuantity(v, row.unit);
    return !Number.isNaN(n) && n !== row.onHand;
  }).length;

  return (
    <form action={formAction} className="grid gap-6">
      <input type="hidden" name="counts" value={JSON.stringify(entered.map(([productId, counted]) => ({ productId, counted })))} />
      {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}

      <Card className="animate-in">
        <CardHeader>
          <CardTitle>Count</CardTitle>
          <CardDescription>
            Print the sheet, count the shelves, then type what you counted. Leave a product empty if you didn&apos;t count it. Only differences become an adjustment, which a second person approves.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field id="st-reason" label="This count is">
            <Select id="st-reason" name="reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
              <option value="count_correction">A regular stock count</option>
              <option value="opening_stock">The opening stock (first count when starting the system)</option>
            </Select>
          </Field>
          <Field id="st-notes" label="Notes">
            <Textarea id="st-notes" name="notes" rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-11" placeholder="e.g. Month-end count, aisles 1–4" />
          </Field>
        </CardContent>
      </Card>

      <Card className="animate-in overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4 sm:p-5">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a product on this sheet" aria-label="Find a product" className="pl-11" />
          </div>
          <Badge variant="muted">
            {entered.length} of {rows.length} counted
          </Badge>
          <Badge variant={differences ? "warning" : "success"}>{differences} difference{differences === 1 ? "" : "s"}</Badge>
          <PrintButton label="Print count sheet" />
        </div>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">System</TH>
              <TH className="w-40 text-right">Counted</TH>
              <TH className="text-right">Difference</TH>
            </TR>
          </THead>
          <TBody>
            {visible.map((r) => {
              const value = counts[r.id] ?? "";
              const n = value.trim() === "" ? null : parseQuantity(value, r.unit);
              const invalid = n != null && Number.isNaN(n);
              const diff = n != null && !Number.isNaN(n) ? roundQty(n - r.onHand) : null;
              return (
                <TR key={r.id}>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-semibold">{r.name}</span>
                      <span className="text-xs text-subtle">
                        <span className="font-mono">{r.sku}</span> · {r.categoryName}
                      </span>
                    </div>
                  </TD>
                  <TD className="text-right tabular-nums">{formatQty(r.onHand, r.unit)}</TD>
                  <TD className="text-right">
                    <Input
                      value={value}
                      onChange={(e) => setCounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      inputMode={r.unit === "kg" || r.unit === "l" ? "decimal" : "numeric"}
                      aria-label={`Counted ${r.name}`}
                      aria-invalid={invalid}
                      className="ml-auto h-10 w-28 text-right tabular-nums"
                    />
                  </TD>
                  <TD className={cn("text-right font-semibold tabular-nums", diff == null || diff === 0 ? "text-subtle" : diff > 0 ? "text-success" : "text-destructive")}>
                    {invalid ? <span className="text-xs text-destructive">Invalid</span> : diff == null ? "—" : diff === 0 ? "✓" : `${diff > 0 ? "+" : "−"}${formatQty(Math.abs(diff))}`}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="text-sm text-subtle">
          {differences === 0 ? "No differences yet." : `${differences} product${differences === 1 ? "" : "s"} will be sent for approval.`}
        </p>
        <SubmitButton pending={pending} pendingText="Sending…" disabled={entered.length === 0}>
          <Send /> Submit count
        </SubmitButton>
      </div>

      <PrintPortal>
        <PrintPage>
          <DocHeader title="Stock count sheet" lines={[scope, `Prepared ${printedAt}`]} />
          <DocFacts
            columns={4}
            facts={[
              ["Products to count", `${rows.length}`],
              ["Count date", "____ / ____ / ________"],
              ["Counted by", " "],
              ["Checked by", " "],
            ]}
          />
          <table className="doc-table tall">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th>Category</th>
                <th>Unit</th>
                <th className="w-32 text-center">Counted qty</th>
                <th className="w-40">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="idx">{i + 1}</td>
                  <td>
                    <span className="font-semibold">{r.name}</span>
                    <span className="sub font-mono">{r.sku}</span>
                  </td>
                  <td>{r.categoryName}</td>
                  <td>{r.unit}</td>
                  <td className="box" />
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
          <DocSignatures items={["Counted by (name & signature)", "Checked by (name & signature)"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </form>
  );
}

export function StockTakeEmpty() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 py-14 text-center text-sm text-subtle">
        <ClipboardList className="size-7 text-primary" aria-hidden />
        No active products in this category.
      </CardContent>
    </Card>
  );
}
