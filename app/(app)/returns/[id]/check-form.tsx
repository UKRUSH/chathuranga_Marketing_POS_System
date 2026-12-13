"use client";

import { useState, useTransition } from "react";
import { ClipboardCheck, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import type { TeamMemberRole } from "@/lib/db/schema";
import { allowsFraction, formatQty, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { postReturn } from "../actions";

export type CheckLine = { itemId: string; name: string; sku: string; unit: string; expected: number; declaredGood: number; declaredDamaged: number };

/** Inventory counts the goods that came back; differences are shown live before posting. */
export function CheckForm({ id, lines, people }: { id: string; lines: CheckLine[]; people: { id: string; fullName: string; role: TeamMemberRole }[] }) {
  const [counts, setCounts] = useState<Record<string, { good: string; damaged: string }>>(() =>
    Object.fromEntries(lines.map((l) => [l.itemId, { good: String(l.declaredGood), damaged: String(l.declaredDamaged) }])),
  );
  const [responsible, setResponsible] = useState(people.find((p) => p.role === "leader")?.id ?? people[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const rows = lines.map((l) => {
    const c = counts[l.itemId];
    const good = c.good.trim() === "" ? Number.NaN : parseQuantity(c.good, l.unit);
    const damaged = parseQuantity(c.damaged.trim() || "0", l.unit);
    const diff = Number.isNaN(good) || Number.isNaN(damaged) ? null : roundQty(good + damaged - l.expected);
    return { ...l, good, damaged, diff };
  });
  const invalid = rows.some((r) => r.diff == null);
  const mismatches = rows.filter((r) => r.diff != null && r.diff !== 0);

  function submit() {
    setError(null);
    start(async () => {
      const result = await postReturn(
        id,
        lines.map((l) => ({ itemId: l.itemId, good: counts[l.itemId].good, damaged: counts[l.itemId].damaged })),
        mismatches.length ? responsible : "",
        note,
      );
      if (result.status === "error") return setError(result.message ?? "Something went wrong.");
      toast.success(result.message);
    });
  }

  return (
    <Card className="animate-in overflow-hidden border-primary/40">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Count and check</CardTitle>
        <CardDescription>Expected = what the system says is on the vehicle (loaded − delivered − sold). Enter what you physically counted.</CardDescription>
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
            <TH className="text-right">Expected</TH>
            <TH className="text-right">Team says</TH>
            <TH className="text-right">Counted good</TH>
            <TH className="text-right">Counted damaged</TH>
            <TH className="text-right">Difference</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.itemId} className={r.diff ? "bg-destructive/5" : undefined}>
              <TD>
                <div className="grid leading-tight">
                  <span className="font-semibold">{r.name}</span>
                  <span className="font-mono text-xs text-subtle">{r.sku}</span>
                </div>
              </TD>
              <TD className="text-right font-semibold tabular-nums">{formatQty(r.expected, r.unit)}</TD>
              <TD className="text-right text-subtle tabular-nums">
                {formatQty(r.declaredGood)}
                {r.declaredDamaged > 0 && ` + ${formatQty(r.declaredDamaged)} dmg`}
              </TD>
              <TD className="text-right">
                <Input
                  aria-label={`Counted good ${r.name}`}
                  value={counts[r.itemId].good}
                  onChange={(e) => setCounts((x) => ({ ...x, [r.itemId]: { ...x[r.itemId], good: e.target.value } }))}
                  inputMode={allowsFraction(r.unit) ? "decimal" : "numeric"}
                  aria-invalid={Number.isNaN(r.good)}
                  className="ml-auto h-9 w-24 text-right tabular-nums"
                  disabled={pending}
                />
              </TD>
              <TD className="text-right">
                <Input
                  aria-label={`Counted damaged ${r.name}`}
                  value={counts[r.itemId].damaged}
                  onChange={(e) => setCounts((x) => ({ ...x, [r.itemId]: { ...x[r.itemId], damaged: e.target.value } }))}
                  inputMode={allowsFraction(r.unit) ? "decimal" : "numeric"}
                  aria-invalid={Number.isNaN(r.damaged)}
                  className="ml-auto h-9 w-20 text-right tabular-nums"
                  disabled={pending}
                />
              </TD>
              <TD className={cn("text-right font-bold tabular-nums", r.diff ? (r.diff < 0 ? "text-destructive" : "text-success") : "text-subtle")}>
                {r.diff == null ? "—" : r.diff === 0 ? "OK" : `${r.diff > 0 ? "+" : "−"}${formatQty(Math.abs(r.diff))}`}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <CardContent className="grid gap-4 border-t border-border">
        {mismatches.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Alert variant="warning" title={`${mismatches.length} difference${mismatches.length === 1 ? "" : "s"}`}>
              Each one is recorded as a discrepancy to resolve later (write off, charge, or found).
            </Alert>
            <Field id="responsible" label="Responsible person" required>
              <Select id="responsible" value={responsible} onChange={(e) => setResponsible(e.target.value)} disabled={pending}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} — {TEAM_ROLES[p.role]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <Field id="check-note" label="Note">
          <Input id="check-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} disabled={pending} />
        </Field>
        <Button onClick={submit} disabled={pending || invalid || (mismatches.length > 0 && !responsible)} className="justify-self-end">
          {pending ? <LoaderCircle className="animate-spin" /> : <ClipboardCheck />} Post return — stock back to warehouse
        </Button>
      </CardContent>
    </Card>
  );
}
