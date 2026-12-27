"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Gift, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { formatDate, formatMoney } from "@/lib/format";
import { formatMonth, monthOf } from "@/lib/route-labels";
import { giveFreePackage } from "../actions";

type Pack = { id: string; version: string; name: string; total: number; difference: number };

/**
 * Free package after 6 months: keep the sample, or send a package worth at least the base package
 * (the sample, or else the order's own monthly package) in a chosen month.
 */
export function FreePackageForm({ orderId, sample, baseValue, baseName, packages, dates, locked = false }: { orderId: string; sample: { id: string; number: number; status: string; packageName: string } | null; baseValue: number; baseName: string; packages: Pack[]; dates: string[]; locked?: boolean }) {
  const holding = sample?.status === "issued";
  const baseLabel = sample ? "the sample" : "the order's package";
  const [mode, setMode] = useState<"keep" | "send">(holding ? "keep" : "send");
  const [key, setKey] = useState("");
  const [date, setDate] = useState(dates[0] ?? "");
  const [pending, start] = useTransition();
  const chosen = packages.find((p) => p.id + ":" + p.version === key);
  const allowed = (p: Pack) => p.total + 0.005 >= baseValue;

  function submit() {
    if (locked) return void toast.error("The free package is available after 6 months, once the order is fully paid.");
    if (mode === "send" && !chosen) return void toast.error("Select the package to send.");
    if (mode === "send" && !date) return void toast.error("Choose the month to send it.");
    const text =
      mode === "keep"
        ? `Give SMP-${sample?.number} to the customer as the free package?`
        : `${holding ? `Return SMP-${sample?.number} to stock and send` : "Send"} ${chosen!.name} in ${formatMonth(monthOf(date))} (${formatDate(date)})?${chosen!.difference > 0 ? ` The customer pays ${formatMoney(chosen!.difference)}.` : " No charge."}`;
    if (!window.confirm(text)) return;
    start(async () => {
      const result = await giveFreePackage(orderId, mode === "keep" ? { mode } : { mode, packageId: chosen!.id, version: chosen!.version, difference: chosen!.difference, date });
      if (result.status === "error") toast.error(result.message);
      else toast.success(result.message);
    });
  }

  return (
    <div className="grid gap-4 text-sm">
      <div className="grid gap-2">
        {holding && sample && (
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input type="radio" name="free-mode" className="mt-1" checked={mode === "keep"} onChange={() => setMode("keep")} />
            <span className="grid">
              <strong>Keep the sample as the free package</strong>
              <span className="text-subtle">The customer keeps SMP-{sample.number} ({sample.packageName}). Nothing is delivered.</span>
            </span>
          </label>
        )}
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input type="radio" name="free-mode" className="mt-1" checked={mode === "send"} onChange={() => setMode("send")} />
          <span className="grid">
            <strong>{holding ? "Return the sample and send a new package" : "Send a new package"}</strong>
            <span className="text-subtle">
              {holding ? "The sample comes back to stock. " : ""}Send it in this month or any later month. Free up to the value of {baseLabel} ({baseName}, {formatMoney(baseValue)}). The same package or a higher-priced package is allowed; the customer pays the difference. Lower-priced packages can&apos;t be chosen.
            </span>
          </span>
        </label>
      </div>

      {mode === "send" && (
        <div className="grid gap-3">
          <Select value={key} onChange={(e) => setKey(e.target.value)} aria-label="Package to send">
            <option value="">Select package</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id + ":" + p.version} disabled={!allowed(p)}>
                {p.name} · {formatMoney(p.total)}
                {!allowed(p) ? " — lower than " + baseLabel : p.difference > 0 ? ` — pay ${formatMoney(p.difference)}` : " — free"}
              </option>
            ))}
          </Select>
          <Select value={date} onChange={(e) => setDate(e.target.value)} aria-label="Month to send">
            {dates.length === 0 && <option value="">No upcoming route dates</option>}
            {dates.map((d) => (
              <option key={d} value={d}>
                Send in {formatMonth(monthOf(d))} · {formatDate(d)}
              </option>
            ))}
          </Select>
          {packages.length === 0 && <p className="text-subtle">No packages yet. Create one in <Link className="text-primary" href="/inventory/packege">Inventory → Packages</Link>.</p>}
          <dl className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--surface-muted-bg)] p-3 text-center">
            <div><dt className="text-xs text-subtle">{sample ? "Sample value" : "Order package value"}</dt><dd className="font-semibold tabular-nums">{formatMoney(baseValue)}</dd></div>
            <div><dt className="text-xs text-subtle">Package price</dt><dd className="font-semibold tabular-nums">{chosen ? formatMoney(chosen.total) : "—"}</dd></div>
            <div><dt className="text-xs text-subtle">Customer pays</dt><dd className="font-bold tabular-nums text-primary">{chosen ? formatMoney(chosen.difference) : "—"}</dd></div>
          </dl>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {locked && <span className="text-xs text-subtle">Unlocks when both conditions above are met.</span>}
        <Button onClick={submit} disabled={locked || pending || (mode === "send" && (!chosen || !date))}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Gift />} {mode === "keep" ? "Give sample free" : "Create free package order"}
        </Button>
      </div>
    </div>
  );
}
