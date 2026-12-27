"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, LoaderCircle, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatMoney } from "@/lib/format";
import { allowsFraction, formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { completeDelivery, failDelivery } from "../actions";

export type OutcomeLine = { id: string; productName: string; sku: string; unit: string; quantity: number; /** Net value per unit (after the order's discounts). */ unitValue: number };
export type OutcomeAccount = { balance: number; creditLimit: number };

type PayMethod = "cash" | "card" | "cheque" | "none";

/** What the team records at the shop: quantities handed over and who received them. */
export function OutcomeForm({ deliveryId, lines, account,installment,followUp,months,packagePrice,paidAhead=0 }: { installment: {due:number;remaining:number;paid:number;pending:number} | null; followUp:boolean;months:number;packagePrice:number;paidAhead?:number; deliveryId: string; lines: OutcomeLine[]; account: OutcomeAccount }) {
  const [delivered, setDelivered] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, String(l.quantity)])));
  const [receiverName, setReceiverName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failOpen, setFailOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<PayMethod>("cash");
  // Keep the receiver and delivery notes when a payment refreshes this page.
  // A manual collection amount only applies to the balance it was entered against.
  const [draft, setDraft] = useState<{ due?: number; remaining?: number; amount: string } | null>(null);
  const amount = draft && draft.due === installment?.due && draft.remaining === installment?.remaining
    ? draft.amount : null;
  const [cheque, setCheque] = useState({ no: "", date: "", bank: "" });
  const [cardRef, setCardRef] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const parsed = lines.map((l) => ({ ...l, value: parseQuantity(delivered[l.id] ?? "", l.unit) }));
  const invalid = parsed.some((l) => Number.isNaN(l.value) || l.value > l.quantity);
  const short = parsed.filter((l) => !Number.isNaN(l.value) && l.value < l.quantity);
  const nothing = parsed.every((l) => l.value === 0);
  const value = installment?.remaining ?? Math.max(0, Math.round((parsed.reduce((s, l) => s + (Number.isNaN(l.value) ? 0 : l.value * l.unitValue), 0) - paidAhead) * 100) / 100);
  const available = Math.max(0, Math.round((account.creditLimit - account.balance) * 100) / 100);
  const dueNow = installment?.due ?? value;
  const minimum = followUp ? 0 : Math.max(0, Math.round((dueNow - available) * 100) / 100);
  const collectedText = payMethod === "none" ? "0" : (amount ?? dueNow.toFixed(2));
  const collected = parseMoney(collectedText.trim() || "0");
  const onAccount = Math.max(0, Math.round((value - (Number.isFinite(collected) ? collected : 0)) * 100) / 100);
  const payInvalid = !collectedText.trim() || !Number.isFinite(collected) || collected > value + 0.005 || collected < minimum - 0.005 || (payMethod === "cheque" && collected > 0 && (!/^\d{4,12}$/.test(cheque.no) || !cheque.date || !cheque.bank.trim()));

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
        payment: { method: payMethod, amount: collectedText, installmentDue: installment?.due, chequeNo: cheque.no, chequeDate: cheque.date, bankName: cheque.bank, reference: cardRef },
      });
      if (result.status === "error") {
        setError(result.message ?? "Something went wrong.");
        return;
      }
      toast.success(result.message);
      // Straight to the bill, ready to print for the customer.
      router.push(`/deliveries/${deliveryId}/bill`);
    });
  }

  return (
    <Card className="animate-in border-primary/40">
      <CardHeader>
        <CardTitle>Record the delivery</CardTitle>
        <CardDescription>{installment ? "Hand over one complete monthly package. Record a failed delivery if it cannot be handed over." : "Change a quantity if the customer took less. Anything not handed over goes back to available stock."}</CardDescription>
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
                {!installment && <div className="flex items-center gap-1.5">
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
                </div>}
              </li>
            );
          })}
        </ul>
        <div className="surface-muted flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-sm">
          <span>Monthly package price <strong>{formatMoney(packagePrice)}</strong></span>
          <span>{months} {months === 1 ? "month" : "months"}</span>
        </div>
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
        <fieldset className="grid gap-3 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Payment collected</legend>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment method">
            {(
              [
                ["cash", "Cash"],
                ["card", "Card"],
                ["cheque", "Cheque"],
                ["none", "Nothing"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={payMethod === m}
                onClick={() => setPayMethod(m)}
                disabled={pending}
                className={cn("rounded-lg border px-2 py-2 text-sm font-semibold", payMethod === m ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-accent")}
              >
                {label}
              </button>
            ))}
          </div>
          {payMethod !== "none" && (
            <Field id="collected" label={installment ? `Amount (due this month ${formatMoney(dueNow)})` : `Amount (available to collect ${formatMoney(value)})`}>
              <Input id="collected" value={collectedText} onChange={(e) => setDraft({ due: installment?.due, remaining: installment?.remaining, amount: e.target.value })} inputMode="decimal" className="h-11 text-right text-base font-bold tabular-nums" disabled={pending} />
            </Field>
          )}
          {payMethod === "card" && <Input aria-label="Card approval code" value={cardRef} onChange={(e) => setCardRef(e.target.value)} placeholder="Approval code (optional)" maxLength={60} disabled={pending} />}
          {payMethod === "cheque" && (
            <div className="grid gap-2 sm:grid-cols-3">
              <Input aria-label="Cheque number" value={cheque.no} onChange={(e) => setCheque((c) => ({ ...c, no: e.target.value }))} inputMode="numeric" placeholder="Cheque no." disabled={pending} />
              <Input aria-label="Cheque date" type="date" value={cheque.date} onChange={(e) => setCheque((c) => ({ ...c, date: e.target.value }))} disabled={pending} />
              <Input aria-label="Cheque bank" value={cheque.bank} onChange={(e) => setCheque((c) => ({ ...c, bank: e.target.value }))} placeholder="Bank" disabled={pending} />
            </div>
          )}
          <p className={cn("text-xs empty:hidden", minimum > 0 && collected < minimum - 0.005 ? "font-semibold text-destructive" : "text-subtle")}>
            {installment ? (
              <>
                {collected > dueNow && collected <= value && " This exceeds this month's installment."}
                {payMethod === "cheque" && collected > 0 && " Cheque subject to verification."}
              </>
            ) : (
              <>
                <span className="mb-1 grid grid-cols-3 gap-2 text-center">
                  {[
                    { label: paidAhead > 0 ? "Before payment" : "Total", amount: dueNow },
                    { label: payMethod === "cheque" ? "Cheque now" : "Paying now", amount: Number.isNaN(collected) ? 0 : collected },
                    { label: "Remaining", amount: onAccount, warn: onAccount > 0.005 },
                  ].map(row => (
                    <span key={row.label} className="surface-muted grid rounded-md px-2 py-1.5">
                      <span className="text-[11px] text-subtle">{row.label}</span>
                      <span className={cn("text-sm font-bold tabular-nums", row.warn ? "text-destructive" : "text-foreground")}>{formatMoney(row.amount)}</span>
                    </span>
                  ))}
                </span>
                {onAccount > 0.005 ? formatMoney(onAccount) + " goes on the customer's account. " : "Paid in full. "}
                {account.creditLimit > 0 ? "Credit available: " + formatMoney(available) + "." : "Cash-only customer (no credit)."}
                {paidAhead > 0.005 && " Already paid in advance: " + formatMoney(paidAhead) + "."}
              </>
            )}
            {collected > value + 0.005 && " Collect at most " + formatMoney(value) + "."}
            {minimum > 0 && collected < minimum - 0.005 && " Collect at least " + formatMoney(minimum) + "."}
          </p>
        </fieldset>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="destructive-outline" size="lg" onClick={() => setFailOpen(true)} disabled={pending}>
            <CircleX /> Not delivered
          </Button>
          <Button size="lg" onClick={submit} disabled={pending || invalid || nothing || payInvalid || receiverName.trim().length < 2}>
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
