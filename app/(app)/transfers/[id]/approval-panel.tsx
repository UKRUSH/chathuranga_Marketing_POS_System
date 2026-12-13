"use client";

import { useState, useTransition } from "react";
import { CircleCheck, LoaderCircle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { allowsFraction, formatQty, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { approveLoading, rejectLoading } from "../actions";

export type ApprovalLine = {
  productId: string;
  name: string;
  sku: string;
  unit: string;
  orderQuantity: number;
  requestedExtra: number;
  /** Warehouse stock not reserved for other orders (the orders' own reservation is added back). */
  free: number;
};

/** Inventory checks the quantities against the shelf, adjusts the extra stock, and loads. */
export function ApprovalPanel({ id, number, lines }: { id: string; number: string; lines: ApprovalLine[] }) {
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.productId, String(l.requestedExtra)])));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  const rows = lines.map((l) => {
    const text = extra[l.productId] ?? "";
    const value = text.trim() === "" ? 0 : parseQuantity(text, l.unit);
    const total = Number.isNaN(value) ? null : roundQty(l.orderQuantity + value);
    return { ...l, text, value, total, short: total != null && total > l.free };
  });
  const invalid = rows.some((r) => Number.isNaN(r.value));

  function approve() {
    setError(null);
    start(async () => {
      const result = await approveLoading(
        id,
        rows.map((r) => ({ productId: r.productId, quantity: r.text })),
        note,
      );
      if (result.status === "error") return setError(result.message ?? "Something went wrong.");
      toast.success(result.message);
    });
  }
  function reject() {
    start(async () => {
      const result = await rejectLoading(id, reason);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setRejectOpen(false);
    });
  }

  return (
    <Card className="animate-in overflow-hidden border-primary/40">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Check and load</CardTitle>
        <CardDescription>Order quantities are fixed. Change the extra stock if the shelf can&apos;t spare it, then approve to move the stock onto the vehicle.</CardDescription>
      </CardHeader>
      {error && (
        <div className="px-5 pb-4 sm:px-6">
          <Alert variant="error">{error}</Alert>
        </div>
      )}
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            <TH>Product</TH>
            <TH className="text-right">For orders</TH>
            <TH className="text-right">Extra asked</TH>
            <TH className="text-right">Extra to load</TH>
            <TH className="text-right">Total</TH>
            <TH className="text-right">Free in warehouse</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.productId} className={r.short ? "bg-destructive/5" : undefined}>
              <TD>
                <div className="grid leading-tight">
                  <span className="font-semibold">{r.name}</span>
                  <span className="font-mono text-xs text-subtle">{r.sku}</span>
                </div>
              </TD>
              <TD className="text-right tabular-nums">{r.orderQuantity ? formatQty(r.orderQuantity, r.unit) : "—"}</TD>
              <TD className="text-right text-subtle tabular-nums">{r.requestedExtra ? formatQty(r.requestedExtra, r.unit) : "—"}</TD>
              <TD className="text-right">
                <Input
                  aria-label={`Extra to load ${r.name}`}
                  value={r.text}
                  onChange={(e) => setExtra((x) => ({ ...x, [r.productId]: e.target.value }))}
                  inputMode={allowsFraction(r.unit) ? "decimal" : "numeric"}
                  aria-invalid={Number.isNaN(r.value)}
                  className="ml-auto h-9 w-24 text-right tabular-nums"
                  disabled={pending}
                />
              </TD>
              <TD className="text-right font-semibold tabular-nums">{r.total == null ? "—" : formatQty(r.total, r.unit)}</TD>
              <TD className={cn("text-right tabular-nums", r.short ? "font-semibold text-destructive" : "text-subtle")}>{formatQty(r.free, r.unit)}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <CardContent className="grid gap-4 border-t border-border">
        <Field id="approve-note" label="Note">
          <Input id="approve-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Only 10 Milo spare today" disabled={pending} />
        </Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="destructive-outline" onClick={() => setRejectOpen(true)} disabled={pending}>
            <XCircle /> Reject
          </Button>
          <Button onClick={approve} disabled={pending || invalid}>
            {pending ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Approve &amp; load
          </Button>
        </div>
      </CardContent>
      <Dialog open={rejectOpen} onClose={() => !pending && setRejectOpen(false)} title={`Reject ${number}?`} description="Nothing moves. The team can send a new request.">
        <div className="grid gap-4">
          <Field id="reject-reason" label="Reason" required>
            <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="min-h-16" autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejectOpen(false)} disabled={pending}>
              Back
            </Button>
            <Button variant="destructive" onClick={reject} disabled={pending || reason.trim().length < 3}>
              {pending && <LoaderCircle className="animate-spin" />} Reject
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}
