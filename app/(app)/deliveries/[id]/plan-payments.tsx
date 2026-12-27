"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import type { DeliveryStatus } from "@/lib/db/schema";
import { formatDate, formatMoney } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/payment-labels";
import { recordMonthPayment } from "../../payments/actions";

export type PlanRow = {
  month: string;
  date: string;
  seq: number | null;
  kind: "skipped" | "sample" | "delivery" | "upcoming";
  sampleNumber: number | null;
  trip: { id: string; number: string; status: DeliveryStatus; date: string } | null;
  expected: number;
  paid: number;
  pending: number;
  payments: { id: string; number: string; status: string; amount: number }[];
};

type Plan = { rootId: string; number: string; total: number; months: number; paid: number; pending: number; remaining: number; rows: PlanRow[] };

const monthName = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** Every month of the plan with its payments; the rep can add the customer's payment for a month. */
export function PlanPayments({ plan, currentMonth, canPay, linkPayments }: { plan: Plan; currentMonth?: string; canPay: boolean; linkPayments: boolean }) {
  const [month, setMonth] = useState<PlanRow | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 px-5 pb-4 sm:grid-cols-4 sm:px-6">
        {[
          { label: "Plan total", value: plan.total },
          { label: "Paid", value: plan.paid },
          { label: "Awaiting verification", value: plan.pending },
          { label: "Remaining", value: plan.remaining, tone: plan.remaining > 0 ? "text-destructive" : "text-success" },
        ].map((x) => (
          <span key={x.label} className="surface-muted grid rounded-lg px-3 py-2">
            <span className="text-[11px] text-subtle">{x.label}</span>
            <span className={`text-base font-extrabold tabular-nums ${x.tone ?? ""}`}>{formatMoney(x.value)}</span>
          </span>
        ))}
      </div>
      <div className="overflow-x-auto border-t border-border">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-subtle">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-semibold sm:px-6">Month</th>
              <th className="px-3 py-2 font-semibold">Package</th>
              <th className="px-3 py-2 text-right font-semibold">Monthly amount</th>
              <th className="px-3 py-2 text-right font-semibold">Paid</th>
              <th className="px-4 py-2 text-right font-semibold sm:px-6"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {plan.rows.map((r) => {
              const current = r.month === currentMonth;
              const short = Math.max(0, Math.round((r.expected - r.paid - r.pending) * 100) / 100);
              return (
                <tr key={r.month} className={current ? "bg-primary/5" : undefined}>
                  <td className="px-4 py-2.5 whitespace-nowrap sm:px-6">
                    <strong>{monthName(r.month)}</strong>
                    <div className="text-xs text-subtle">{r.seq ? `Month ${r.seq} / ${plan.months}` : "Skipped"}{current ? " · this delivery" : ""}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    {r.kind === "skipped" ? <Badge variant="muted">Skipped</Badge>
                      : r.kind === "sample" ? <Badge variant="success">Sample SMP-{r.sampleNumber}</Badge>
                      : r.trip ? (
                        <Link href={`/deliveries/${r.trip.id}`} className="grid text-primary">
                          <Badge variant={DELIVERY_STATUS[r.trip.status].variant}>{DELIVERY_STATUS[r.trip.status].label}</Badge>
                          <span className="mt-0.5 text-xs">{r.trip.number} · {formatDate(r.trip.date)}</span>
                        </Link>
                      ) : <span className="text-subtle">Not scheduled</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.kind === "skipped" ? "—" : formatMoney(r.expected)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <strong className={r.kind !== "skipped" && r.paid + r.pending + 0.005 >= r.expected ? "text-success" : undefined}>{formatMoney(r.paid)}</strong>
                    {r.pending > 0 && <div className="text-xs text-subtle">+ {formatMoney(r.pending)} to verify</div>}
                    {r.payments.map((x) =>
                      linkPayments ? (
                        <Link key={x.id} href={`/payments/${x.id}`} className="block text-xs text-primary">{x.number}</Link>
                      ) : (
                        <span key={x.id} className="block text-xs text-subtle">{x.number}</span>
                      ),
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right sm:px-6">
                    {canPay && r.kind !== "skipped" && plan.remaining > 0 && (
                      <Button size="sm" variant={current || short > 0 ? "primary" : "outline"} onClick={() => setMonth(r)}>
                        <Plus /> Add payment
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {month && <PaymentDialog plan={plan} row={month} onClose={() => setMonth(null)} />}
    </>
  );
}

function PaymentDialog({ plan, row, onClose }: { plan: Plan; row: PlanRow; onClose: () => void }) {
  const router = useRouter();
  const suggested = Math.min(plan.remaining, Math.max(0, Math.round((row.expected - row.paid - row.pending) * 100) / 100));
  const [method, setMethod] = useState("cash");
  const [amount, setAmount] = useState(suggested > 0 ? suggested.toFixed(2) : "");
  const [chequeNo, setChequeNo] = useState("");
  const [chequeDate, setChequeDate] = useState("");
  const [bankName, setBankName] = useState("");
  const [reference, setReference] = useState("");
  const [busy, start] = useTransition();
  function save() {
    start(async () => {
      const result = await recordMonthPayment(plan.rootId, row.month, { method, amount, chequeNo, chequeDate, bankName, reference });
      if (result.status === "error") return void toast.error(result.message);
      router.refresh();
      toast.success(result.message);
      onClose();
    });
  }
  return (
    <Dialog open onClose={() => !busy && onClose()} title={`Payment for ${monthName(row.month)}`} description={`${plan.number} · month ${row.seq} of ${plan.months} · ${formatMoney(plan.remaining)} left on the plan`}>
      <form
        className="grid gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <span className="surface-muted grid rounded-lg px-3 py-2"><span className="text-[11px] text-subtle">Monthly amount</span><strong className="tabular-nums">{formatMoney(row.expected)}</strong></span>
          <span className="surface-muted grid rounded-lg px-3 py-2"><span className="text-[11px] text-subtle">Already paid this month</span><strong className="tabular-nums">{formatMoney(row.paid + row.pending)}</strong></span>
        </div>
        <label className="grid gap-1">
          How they paid
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            {(["cash", "card", "cheque", "bank_transfer"] as const).map((m) => (
              <option key={m} value={m}>{PAYMENT_METHODS[m].label}</option>
            ))}
          </Select>
          <span className="text-xs text-subtle">{PAYMENT_METHODS[method as keyof typeof PAYMENT_METHODS].hint}</span>
        </label>
        <label className="grid gap-1">
          Amount received
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus required />
        </label>
        {method === "cheque" && (
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1">Cheque no<Input inputMode="numeric" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} required /></label>
            <label className="grid gap-1">Cheque date<Input type="date" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} required /></label>
            <label className="grid gap-1">Bank<Input value={bankName} onChange={(e) => setBankName(e.target.value)} required /></label>
          </div>
        )}
        {method === "bank_transfer" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">Bank<Input value={bankName} onChange={(e) => setBankName(e.target.value)} required /></label>
            <label className="grid gap-1">Reference<Input value={reference} onChange={(e) => setReference(e.target.value)} required /></label>
          </div>
        )}
        {method === "card" && <label className="grid gap-1">Approval code (optional)<Input value={reference} onChange={(e) => setReference(e.target.value)} /></label>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !amount}>{busy ? <LoaderCircle className="animate-spin" /> : null} Save payment</Button>
        </div>
      </form>
    </Dialog>
  );
}
