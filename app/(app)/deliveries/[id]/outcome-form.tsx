"use client";

import { useState, useTransition } from "react";
import { CircleCheck, CircleX, LoaderCircle, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { FAILURE_REASONS } from "@/lib/delivery-labels";
import { allowsFraction, formatQty, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { completeDelivery, failDelivery } from "../actions";

export type OutcomeLine = { id: string; productName: string; sku: string; unit: string; quantity: number };

/** What the team records at the shop: quantities handed over and who received them. */
export function OutcomeForm({ deliveryId, lines }: { deliveryId: string; lines: OutcomeLine[] }) {
  const [delivered, setDelivered] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, String(l.quantity)])));
  const [receiverName, setReceiverName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failOpen, setFailOpen] = useState(false);
  const [pending, start] = useTransition();

  const parsed = lines.map((l) => ({ ...l, value: parseQuantity(delivered[l.id] ?? "", l.unit) }));
  const invalid = parsed.some((l) => Number.isNaN(l.value) || l.value > l.quantity);
  const short = parsed.filter((l) => !Number.isNaN(l.value) && l.value < l.quantity);
  const nothing = parsed.every((l) => l.value === 0);

  const step = (l: OutcomeLine, by: number) => {
    const current = parseQuantity(delivered[l.id] ?? "", l.unit);
    const next = Math.min(l.quantity, Math.max(0, roundQty((Number.isNaN(current) ? 0 : current) + by)));
    setDelivered((d) => ({ ...d, [l.id]: String(next) }));
  };

  function submit() {
    setError(null);
    start(async () => {
      const result = await completeDelivery(deliveryId, {
        lines: lines.map((l) => ({ itemId: l.id, delivered: delivered[l.id] ?? "" })),
        receiverName,
        note,
      });
      if (result.status === "error") {
        setError(result.message ?? "Something went wrong.");
        return;
      }
      toast.success(result.message);
    });
  }

  return (
    <Card className="animate-in border-primary/40">
      <CardHeader>
        <CardTitle>Record the delivery</CardTitle>
        <CardDescription>Change a quantity if the customer took less. Anything not handed over goes back to available stock.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {error && <Alert variant="error">{error}</Alert>}
        <ul className="grid gap-2">
          {parsed.map((l) => {
            const bad = Number.isNaN(l.value) || l.value > l.quantity;
            return (
              <li key={l.id} className={cn("surface-muted grid gap-2 rounded-lg p-3 sm:grid-cols-[1fr_auto] sm:items-center", !bad && l.value < l.quantity && "ring-1 ring-warning/60")}>
                <div className="grid leading-tight">
                  <span className="font-semibold">{l.productName}</span>
                  <span className="text-xs text-subtle">
                    <span className="font-mono">{l.sku}</span> · sent {formatQty(l.quantity, l.unit)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="icon" className="size-11" onClick={() => step(l, -1)} aria-label={`One less ${l.productName}`} disabled={pending}>
                    <Minus />
                  </Button>
                  <Input
                    aria-label={`Delivered ${l.productName}`}
                    inputMode={allowsFraction(l.unit) ? "decimal" : "numeric"}
                    value={delivered[l.id] ?? ""}
                    onChange={(e) => setDelivered((d) => ({ ...d, [l.id]: e.target.value }))}
                    aria-invalid={bad}
                    className="h-11 w-20 text-center text-base font-bold tabular-nums"
                    disabled={pending}
                  />
                  <Button variant="outline" size="icon" className="size-11" onClick={() => step(l, 1)} aria-label={`One more ${l.productName}`} disabled={pending}>
                    <Plus />
                  </Button>
                  <span className="w-10 text-xs text-subtle">{l.unit}</span>
                </div>
              </li>
            );
          })}
        </ul>
        {short.length > 0 && !nothing && (
          <Alert variant="warning" title="Partly delivered">
            {short.map((l) => `${l.productName}: ${formatQty(l.value)} of ${formatQty(l.quantity, l.unit)}`).join(" · ")}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="receiverName" label="Received by" required hint="Name of the person who took the goods">
            <Input id="receiverName" value={receiverName} onChange={(e) => setReceiverName(e.target.value)} maxLength={80} autoComplete="off" className="h-11" disabled={pending} />
          </Field>
          <Field id="outcomeNote" label="Note">
            <Input id="outcomeNote" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. 2 packs damaged, customer refused" className="h-11" disabled={pending} />
          </Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="destructive-outline" size="lg" onClick={() => setFailOpen(true)} disabled={pending}>
            <CircleX /> Not delivered
          </Button>
          <Button size="lg" onClick={submit} disabled={pending || invalid || nothing || receiverName.trim().length < 2}>
            {pending ? <LoaderCircle className="animate-spin" /> : <CircleCheck />}
            {short.length > 0 && !nothing ? "Confirm partial delivery" : "Confirm delivered"}
          </Button>
        </div>
        {nothing && <p className="text-right text-xs text-subtle">Nothing handed over? Use “Not delivered”.</p>}
      </CardContent>
      <FailDialog deliveryId={deliveryId} open={failOpen} onClose={() => setFailOpen(false)} />
    </Card>
  );
}

function FailDialog({ deliveryId, open, onClose }: { deliveryId: string; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  function submit() {
    start(async () => {
      const result = await failDelivery(deliveryId, reason, note);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      onClose();
    });
  }
  return (
    <Dialog open={open} onClose={() => !pending && onClose()} title="Not delivered" description="Nothing was handed over. The stock stays reserved so the office can send the order again.">
      <div className="grid gap-4">
        <Field id="fail-reason" label="Why?" required>
          <Select id="fail-reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus>
            <option value="">— Choose a reason —</option>
            {Object.entries(FAILURE_REASONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="fail-note" label="Details" required={reason === "other"}>
          <Textarea id="fail-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="min-h-16" placeholder="e.g. Shop closed until Monday" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button variant="destructive" onClick={submit} disabled={pending || !reason || (reason === "other" && note.trim().length < 3)}>
            {pending && <LoaderCircle className="animate-spin" />} Mark not delivered
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
