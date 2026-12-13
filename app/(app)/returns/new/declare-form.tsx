"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, Undo2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { allowsFraction, formatQty, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { declareReturn } from "../actions";

export type DeclareLine = { productId: string; name: string; sku: string; unit: string; onHand: number; reserved: number };

/** The team says how much of each product it brings back, and how much of it is damaged. */
export function DeclareForm({ vehicleId, lines }: { vehicleId: string; lines: DeclareLine[] }) {
  const [values, setValues] = useState<Record<string, { good: string; damaged: string }>>(() =>
    Object.fromEntries(lines.map((l) => [l.productId, { good: String(l.onHand), damaged: "0" }])),
  );
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const parsed = lines.map((l) => {
    const v = values[l.productId];
    const good = parseQuantity(v.good.trim() || "0", l.unit);
    const damaged = parseQuantity(v.damaged.trim() || "0", l.unit);
    const total = Number.isNaN(good) || Number.isNaN(damaged) ? null : roundQty(good + damaged);
    return { ...l, good, damaged, total };
  });
  const invalid = parsed.some((p) => p.total == null);

  function submit() {
    setError(null);
    start(async () => {
      const result = await declareReturn(
        vehicleId,
        lines.map((l) => ({ productId: l.productId, good: values[l.productId].good, damaged: values[l.productId].damaged })),
        notes,
      );
      if (result?.status === "error") setError(result.message ?? "Something went wrong.");
    });
  }

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>What are you bringing back?</CardTitle>
        <CardDescription>Count what is left on the vehicle. Put anything broken or spoilt under Damaged — it goes to damaged stock.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {error && <Alert variant="error">{error}</Alert>}
        <ul className="grid gap-2">
          {parsed.map((l) => {
            const differs = l.total != null && l.total !== l.onHand;
            return (
              <li key={l.productId} className={cn("surface-muted grid gap-3 rounded-lg p-3 sm:grid-cols-[1fr_auto] sm:items-center", differs && "ring-1 ring-warning/60")}>
                <div className="grid leading-tight">
                  <span className="font-semibold">{l.name}</span>
                  <span className="text-xs text-subtle">
                    <span className="font-mono">{l.sku}</span> · system says {formatQty(l.onHand, l.unit)} on board
                    {l.reserved > 0 ? ` (${formatQty(l.reserved)} for undelivered orders)` : ""}
                  </span>
                  {differs && <span className="mt-1 text-xs font-semibold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">Differs by {l.total! > l.onHand ? "+" : "−"}{formatQty(Math.abs(roundQty(l.total! - l.onHand)))}</span>}
                </div>
                <div className="flex items-end gap-2">
                  <label className="grid gap-1">
                    <span className="text-[11px] font-semibold text-subtle">Good ({l.unit})</span>
                    <Input
                      aria-label={`Good ${l.name}`}
                      value={values[l.productId].good}
                      onChange={(e) => setValues((x) => ({ ...x, [l.productId]: { ...x[l.productId], good: e.target.value } }))}
                      inputMode={allowsFraction(l.unit) ? "decimal" : "numeric"}
                      aria-invalid={Number.isNaN(l.good)}
                      className="h-11 w-24 text-right text-base font-bold tabular-nums"
                      disabled={pending}
                    />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-[11px] font-semibold text-subtle">Damaged</span>
                    <Input
                      aria-label={`Damaged ${l.name}`}
                      value={values[l.productId].damaged}
                      onChange={(e) => setValues((x) => ({ ...x, [l.productId]: { ...x[l.productId], damaged: e.target.value } }))}
                      inputMode={allowsFraction(l.unit) ? "decimal" : "numeric"}
                      aria-invalid={Number.isNaN(l.damaged)}
                      className="h-11 w-20 text-right tabular-nums"
                      disabled={pending}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
        <Field id="return-notes" label="Notes">
          <Input id="return-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="e.g. 2 Milo tins dented in transit" disabled={pending} />
        </Field>
        <Button size="lg" onClick={submit} disabled={pending || invalid} className="justify-self-end">
          {pending ? <LoaderCircle className="animate-spin" /> : <Undo2 />} Send for checking
        </Button>
      </CardContent>
    </Card>
  );
}
