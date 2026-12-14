"use client";

import { useEffect, useState, useTransition } from "react";
import { Ban, CircleCheck, LoaderCircle, Split, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import type { OpenDocument } from "@/lib/data/payments";
import { formatDate, formatMoney } from "@/lib/format";
import { parseMoney } from "@/lib/products";
import { allocatePayment, loadCustomerAccount, verifyPayment, voidPayment } from "../actions";

/** Office: confirm a bank transfer / cheque against the bank, or reject it. */
export function VerifyPanel({ id }: { id: string }) {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  function decide(decision: "confirm" | "reject") {
    start(async () => {
      const result = await verifyPayment(id, decision, note);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
    });
  }
  return (
    <div className="grid gap-3 rounded-lg border border-warning/50 bg-warning/10 p-4">
      <p className="text-sm font-semibold">Check the bank statement (or that the cheque cleared), then confirm.</p>
      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required to reject)" aria-label="Verification note" maxLength={500} disabled={pending} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="destructive-outline" onClick={() => decide("reject")} disabled={pending || note.trim().length < 3}>
          <XCircle /> Reject
        </Button>
        <Button onClick={() => decide("confirm")} disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Confirm received
        </Button>
      </div>
    </div>
  );
}

/** Put an advance against the customer's open invoices / delivered orders. */
export function AllocateButton({ id, customerId, unallocated }: { id: string; customerId: string; unallocated: number }) {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState<OpenDocument[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadCustomerAccount(customerId).then((a) => {
      if (!live || !a) return;
      setDocs(a.documents);
      let left = unallocated;
      const filled: Record<string, string> = {};
      for (const d of a.documents) {
        const take = Math.round(Math.min(left, d.due) * 100) / 100;
        if (take > 0) filled[d.id] = take.toFixed(2);
        left = Math.round((left - take) * 100) / 100;
      }
      setValues(filled);
    });
    return () => {
      live = false;
    };
  }, [open, customerId, unallocated]);
  function submit() {
    start(async () => {
      const result = await allocatePayment(id, (docs ?? []).map((d) => ({ kind: d.kind, id: d.id, amount: values[d.id] ?? "" })));
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }
  const total = Object.values(values).reduce((s, v) => s + (parseMoney(v || "0") || 0), 0);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Split /> Allocate advance
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title="Allocate the advance" description={`${formatMoney(unallocated)} is not allocated yet.`} className="max-w-lg">
        <div className="grid gap-3">
          {docs === null ? (
            <LoaderCircle className="size-5 animate-spin text-subtle" />
          ) : docs.length === 0 ? (
            <Alert variant="info">Nothing is due on this customer&apos;s account.</Alert>
          ) : (
            <ul className="grid gap-2">
              {docs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="grid leading-tight">
                    <span className="font-mono font-semibold">{d.number}</span>
                    <span className="text-xs text-subtle">
                      {formatDate(d.date)} · due {formatMoney(d.due)}
                    </span>
                  </span>
                  <Input aria-label={`Allocate to ${d.number}`} value={values[d.id] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [d.id]: e.target.value }))} inputMode="decimal" className="h-9 w-28 text-right tabular-nums" />
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-subtle">Allocating {formatMoney(total)}</span>
            <Button onClick={submit} disabled={pending || !docs?.length || total <= 0 || total > unallocated + 0.005}>
              {pending && <LoaderCircle className="animate-spin" />} Allocate
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Admin: cancel a payment entered by mistake. */
export function VoidPaymentButton({ id, number }: { id: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  function submit() {
    start(async () => {
      const result = await voidPayment(id, reason);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }
  return (
    <>
      <Button variant="destructive-outline" size="sm" onClick={() => setOpen(true)}>
        <Ban /> Void
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`Void ${number}?`} description="For a payment entered by mistake. The documents it paid become unpaid again.">
        <div className="grid gap-4">
          <Field id="void-reason" label="Reason" required>
            <Textarea id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="min-h-16" autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep
            </Button>
            <Button variant="destructive" onClick={submit} disabled={pending || reason.trim().length < 3}>
              {pending && <LoaderCircle className="animate-spin" />} Void payment
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
