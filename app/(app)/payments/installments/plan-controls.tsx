"use client";

import { useMemo, useState, useTransition } from "react";
import { Ban, CalendarClock, LoaderCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { InstallmentFrequency } from "@/lib/db/schema";
import { formatMoney } from "@/lib/format";
import { buildSchedule, INSTALLMENT_FREQUENCIES, INSTALLMENT_FREQUENCY_VALUES, MAX_INSTALLMENTS, MIN_INSTALLMENTS, stepDate } from "@/lib/installment-labels";
import { parseMoney } from "@/lib/products";
import { cn } from "@/lib/utils";
import { cancelInstallmentPlan, createInstallmentPlan } from "./actions";

const round2 = (n: number) => Math.round(n * 100) / 100;
type Row = { dueDate: string; amount: string };

function generate(total: number, count: number, frequency: InstallmentFrequency, firstDue: string): Row[] {
  return buildSchedule(total, count, frequency, firstDue).map((r) => ({ dueDate: r.dueDate, amount: r.amount.toFixed(2) }));
}

/** Office: split what is still due on an invoice / delivered order into dated installments. */
export function SetupPlanButton({ kind, id, number, due, pending, today }: { kind: "sale" | "order"; id: string; number: string; due: number; pending: number; today: string }) {
  const [open, setOpen] = useState(false);
  const firstDefault = stepDate(today, "monthly", 1);
  const [count, setCount] = useState("3");
  const [frequency, setFrequency] = useState<InstallmentFrequency>("monthly");
  const [firstDue, setFirstDue] = useState(firstDefault);
  const [rows, setRows] = useState<Row[]>(() => generate(due, 3, "monthly", firstDefault));
  const [notes, setNotes] = useState("");
  const [pendingSave, start] = useTransition();

  const n = Number(count);
  const countOk = Number.isInteger(n) && n >= MIN_INSTALLMENTS && n <= MAX_INSTALLMENTS;

  function regenerate(next: { count?: string; frequency?: InstallmentFrequency; firstDue?: string }) {
    const c = Number(next.count ?? count);
    const f = next.frequency ?? frequency;
    const d = next.firstDue ?? firstDue;
    if (Number.isInteger(c) && c >= MIN_INSTALLMENTS && c <= MAX_INSTALLMENTS && /^\d{4}-\d{2}-\d{2}$/.test(d)) setRows(generate(due, c, f, d));
  }

  const total = useMemo(() => round2(rows.reduce((s, r) => s + (Number.isNaN(parseMoney(r.amount || "0")) ? 0 : parseMoney(r.amount || "0")), 0)), [rows]);
  const difference = round2(due - total);
  const rowProblem = rows.some((r, i) => {
    const v = parseMoney(r.amount || "0");
    return Number.isNaN(v) || v <= 0 || !r.dueDate || (i === 0 ? r.dueDate < today : r.dueDate <= rows[i - 1].dueDate);
  });

  function submit() {
    start(async () => {
      const result = await createInstallmentPlan({ kind, id, frequency, notes, items: rows });
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarClock /> Pay in installments
      </Button>
      <Dialog
        open={open}
        onClose={() => !pendingSave && setOpen(false)}
        title="Set up installments"
        description={`${formatMoney(due)} is still due on ${number}. Split it into dated installments — each payment the customer makes ticks them off in order.`}
        className="max-w-xl"
      >
        <div className="grid gap-4">
          {pending > 0.005 && <Alert variant="info">{formatMoney(pending)} is awaiting verification and is not part of the plan.</Alert>}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="plan-count" label="Installments" error={countOk ? undefined : `${MIN_INSTALLMENTS}–${MAX_INSTALLMENTS}`}>
              <Input
                id="plan-count"
                value={count}
                inputMode="numeric"
                onChange={(e) => {
                  setCount(e.target.value);
                  regenerate({ count: e.target.value });
                }}
                aria-invalid={!countOk}
              />
            </Field>
            <Field id="plan-frequency" label="How often">
              <Select
                id="plan-frequency"
                value={frequency}
                onChange={(e) => {
                  const f = e.target.value as InstallmentFrequency;
                  setFrequency(f);
                  regenerate({ frequency: f });
                }}
              >
                {INSTALLMENT_FREQUENCY_VALUES.map((f) => (
                  <option key={f} value={f}>
                    {INSTALLMENT_FREQUENCIES[f].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="plan-first" label="First due date">
              <Input
                id="plan-first"
                type="date"
                min={today}
                value={firstDue}
                onChange={(e) => {
                  setFirstDue(e.target.value);
                  regenerate({ firstDue: e.target.value });
                }}
              />
            </Field>
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Schedule</span>
              <Button variant="ghost" size="sm" onClick={() => regenerate({})} disabled={!countOk}>
                <RotateCcw /> Split equally again
              </Button>
            </div>
            <ol className="grid max-h-72 gap-1.5 overflow-y-auto pr-1">
              {rows.map((r, i) => {
                const v = parseMoney(r.amount || "0");
                const badAmount = Number.isNaN(v) || v <= 0;
                const badDate = !r.dueDate || (i === 0 ? r.dueDate < today : r.dueDate <= rows[i - 1].dueDate);
                return (
                  <li key={i} className="grid grid-cols-[2rem_minmax(0,1fr)_8rem] items-center gap-2 text-sm">
                    <span className="text-right font-semibold text-subtle tabular-nums">{i + 1}.</span>
                    <Input
                      type="date"
                      aria-label={`Installment ${i + 1} due date`}
                      value={r.dueDate}
                      min={today}
                      onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))}
                      aria-invalid={badDate}
                      className="h-9"
                    />
                    <Input
                      aria-label={`Installment ${i + 1} amount`}
                      value={r.amount}
                      inputMode="decimal"
                      onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                      aria-invalid={badAmount}
                      className="h-9 text-right tabular-nums"
                    />
                  </li>
                );
              })}
            </ol>
            <p className={cn("text-right text-sm", Math.abs(difference) > 0.005 ? "font-semibold text-destructive" : "text-subtle")}>
              Total {formatMoney(total)}
              {Math.abs(difference) > 0.005 && (difference > 0 ? ` — ${formatMoney(difference)} short of the amount due` : ` — ${formatMoney(-difference)} more than is due`)}
            </p>
            {rowProblem && <p className="text-right text-xs text-destructive">Each installment needs an amount, and dates must run forward from today.</p>}
          </div>

          <Field id="plan-notes" label="Notes">
            <Textarea id="plan-notes" rows={2} className="min-h-14" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="e.g. Agreed with the owner by phone" />
          </Field>

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pendingSave}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pendingSave || !countOk || rowProblem || Math.abs(difference) > 0.005}>
              {pendingSave ? <LoaderCircle className="animate-spin" /> : <CalendarClock />} Set up plan
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Office: stop a plan (e.g. new terms agreed). Payments already made are kept. */
export function CancelPlanButton({ id, number }: { id: string; number: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  function submit() {
    start(async () => {
      const result = await cancelInstallmentPlan(id, reason);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Ban /> Cancel plan
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`Cancel ${number}?`} description="The payments already made stay on the document. Whatever is still due goes back to a normal balance (you can set up a new plan).">
        <div className="grid gap-3">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" maxLength={500} disabled={pending} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep plan
            </Button>
            <Button variant="destructive" onClick={submit} disabled={pending || reason.trim().length < 3}>
              {pending && <LoaderCircle className="animate-spin" />} Cancel plan
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
