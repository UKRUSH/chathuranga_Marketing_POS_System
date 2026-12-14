"use client";

import { useState, useTransition } from "react";
import { Banknote, CircleCheck, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { parseMoney } from "@/lib/products";
import { cn } from "@/lib/utils";
import { confirmHandover, createHandover } from "./actions";

/** Collector: hand all field cash to the office. */
export function HandOverForm({ expected }: { expected: number }) {
  const [amount, setAmount] = useState(expected.toFixed(2));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const value = parseMoney(amount.trim() || "0");
  const diff = Number.isNaN(value) ? null : Math.round((value - expected) * 100) / 100;
  function submit() {
    setError(null);
    start(async () => {
      const result = await createHandover(amount, note);
      if (result?.status === "error") setError(result.message ?? "Something went wrong.");
    });
  }
  return (
    <div className="grid gap-3">
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="handover-amount" label="Cash you are handing over">
          <Input id="handover-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="h-11 text-right text-base font-bold tabular-nums" />
        </Field>
        <Field id="handover-note" label="Note">
          <Input id="handover-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={diff ? "Explain the difference" : "Optional"} className="h-11" />
        </Field>
      </div>
      {diff != null && diff !== 0 && (
        <p className={cn("text-sm font-semibold", diff < 0 ? "text-destructive" : "text-success")}>
          {diff < 0 ? "Short" : "Over"} by {formatMoney(Math.abs(diff))} against the payments recorded.
        </p>
      )}
      <Button size="lg" onClick={submit} disabled={pending || diff == null} className="justify-self-end">
        {pending ? <LoaderCircle className="animate-spin" /> : <Banknote />} Hand over to the office
      </Button>
    </div>
  );
}

/** Office: count the cash and confirm. */
export function ConfirmHandoverForm({ id, expected, declared }: { id: string; expected: number; declared: number }) {
  const [counted, setCounted] = useState(declared.toFixed(2));
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const value = parseMoney(counted.trim() || "0");
  const diff = Number.isNaN(value) ? null : Math.round((value - expected) * 100) / 100;
  function submit() {
    start(async () => {
      const result = await confirmHandover(id, counted, note);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
    });
  }
  return (
    <div className="grid gap-3 rounded-lg border border-primary/40 p-4">
      <p className="text-sm font-semibold">Count the cash, then confirm you received it.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="counted" label="Cash counted">
          <Input id="counted" value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="decimal" className="h-11 text-right text-base font-bold tabular-nums" />
        </Field>
        <Field id="confirm-note" label="Note" required={!!diff}>
          <Input id="confirm-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="h-11" placeholder={diff ? "Required when it doesn't match" : "Optional"} />
        </Field>
      </div>
      {diff != null && (
        <p className={cn("text-sm font-semibold", diff === 0 ? "text-success" : "text-destructive")}>
          {diff === 0 ? "Matches the payments recorded." : `${diff < 0 ? "Short" : "Over"} by ${formatMoney(Math.abs(diff))}.`}
        </p>
      )}
      <Button onClick={submit} disabled={pending || diff == null || (diff !== 0 && note.trim().length < 3)} className="justify-self-end">
        {pending ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Confirm received
      </Button>
    </div>
  );
}
