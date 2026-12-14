"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { LoaderCircle, Undo2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import type { ReturnableLine } from "@/lib/data/payments";
import { formatMoney } from "@/lib/format";
import { allowsFraction, formatQty, parseMoney, parseQuantity } from "@/lib/products";
import { cn } from "@/lib/utils";
import { createRefund } from "../actions";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Returns from an invoice / delivered order, or an advance refund (no lines).
 * `money` describes the document so the most that can be paid back is shown live.
 */
export function RefundForm({
  kind,
  id,
  lines,
  money,
  backHref,
}: {
  kind: "sale" | "order" | "payment";
  id: string;
  lines: ReturnableLine[];
  money: { amount: number; returned: number; paid: number; unallocated?: number };
  backHref: string;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [refund, setRefund] = useState<string | null>(null);
  const [method, setMethod] = useState<"cash" | "bank_transfer">("cash");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const rows = lines.map((l) => {
    const text = qty[l.productId] ?? "";
    const q = text.trim() === "" ? 0 : parseQuantity(text, l.unit);
    return { ...l, q, bad: Number.isNaN(q) || q < 0 || q > l.returnable };
  });
  const returnedValue = round2(rows.reduce((s, r) => s + (r.bad ? 0 : r.q * r.unitValue), 0));
  const maxRefund =
    kind === "payment" ? (money.unallocated ?? 0) : Math.max(0, round2(money.paid - (money.amount - money.returned - returnedValue)));
  const refundText = refund ?? maxRefund.toFixed(2);
  const refundValue = parseMoney(refundText.trim() || "0");
  const invalid = rows.some((r) => r.bad) || Number.isNaN(refundValue) || refundValue < 0 || refundValue > maxRefund + 0.005 || (kind !== "payment" && returnedValue <= 0 && refundValue <= 0) || (kind === "payment" && refundValue <= 0);

  function submit() {
    setError(null);
    start(async () => {
      const result = await createRefund({
        kind,
        id,
        lines: rows.map((r) => ({ productId: r.productId, quantity: qty[r.productId] ?? "", damaged: !!damaged[r.productId] })),
        refundAmount: refundText,
        refundMethod: method,
        reason,
      });
      if (result?.status === "error") setError(result.message ?? "Something went wrong.");
    });
  }

  return (
    <Card className="animate-in">
      {kind !== "payment" && (
        <CardHeader>
          <CardTitle>Goods coming back</CardTitle>
          <CardDescription>Valued at the price the customer actually paid. Tick “damaged” for anything that can&apos;t be sold again.</CardDescription>
        </CardHeader>
      )}
      <CardContent className="grid gap-5">
        {error && <Alert variant="error">{error}</Alert>}
        {kind !== "payment" && (
          <ul className="grid gap-2">
            {rows.map((r) => (
              <li key={r.productId} className={cn("surface-muted grid gap-2 rounded-lg p-3 sm:grid-cols-[1fr_auto] sm:items-center", r.bad && "ring-1 ring-destructive/50")}>
                <div className="grid leading-tight">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-xs text-subtle">
                    Bought {formatQty(r.sold, r.unit)}
                    {r.returned > 0 ? ` · ${formatQty(r.returned)} already returned` : ""} · {formatMoney(r.unitValue)} each
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <Input
                    aria-label={`Returned ${r.name}`}
                    value={qty[r.productId] ?? ""}
                    onChange={(e) => setQty((x) => ({ ...x, [r.productId]: e.target.value }))}
                    inputMode={allowsFraction(r.unit) ? "decimal" : "numeric"}
                    placeholder="0"
                    disabled={r.returnable <= 0 || pending}
                    className="h-10 w-20 text-right tabular-nums"
                  />
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={!!damaged[r.productId]} onChange={(e) => setDamaged((x) => ({ ...x, [r.productId]: e.target.checked }))} className="size-4 accent-[var(--primary)]" />
                    Damaged
                  </label>
                  <span className="w-24 text-right text-sm font-semibold tabular-nums">{r.q > 0 && !r.bad ? formatMoney(r.q * r.unitValue) : ""}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-1 rounded-lg bg-foreground/5 p-3 text-sm">
          {kind !== "payment" && (
            <>
              <p className="flex justify-between">
                <span>Value of goods returned</span>
                <strong className="tabular-nums">{formatMoney(returnedValue)}</strong>
              </p>
              <p className="flex justify-between text-subtle">
                <span>Paid on this document</span>
                <span className="tabular-nums">{formatMoney(money.paid)}</span>
              </p>
            </>
          )}
          <p className="flex justify-between">
            <span>Most that can be paid back</span>
            <strong className="tabular-nums">{formatMoney(maxRefund)}</strong>
          </p>
          {kind !== "payment" && returnedValue > maxRefund + 0.005 && (
            <p className="text-xs text-subtle">The rest ({formatMoney(returnedValue - maxRefund)}) comes off what the customer still owes.</p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="refund-amount" label="Money paid back">
            <Input id="refund-amount" value={refundText} onChange={(e) => setRefund(e.target.value)} inputMode="decimal" className="h-11 text-right text-base font-bold tabular-nums" />
          </Field>
          <div className="grid gap-2">
            <span className="text-[13px] font-semibold">Paid back by</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Refund method">
              {(
                [
                  ["cash", "Cash"],
                  ["bank_transfer", "Bank transfer"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn("h-11 rounded-lg border text-sm font-semibold", method === m ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-accent")}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Field id="refund-reason" label="Reason" required>
          <Textarea id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="min-h-16" placeholder="e.g. Expired stock returned by the shop" />
        </Field>
        <div className="flex justify-end gap-2">
          <Link href={backHref} className={buttonVariants({ variant: "ghost" })}>
            Cancel
          </Link>
          <Button onClick={submit} disabled={pending || invalid || reason.trim().length < 3}>
            {pending ? <LoaderCircle className="animate-spin" /> : <Undo2 />} Record {kind === "payment" ? "refund" : "return"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
